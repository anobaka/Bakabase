using System.Net;
using System.Text.RegularExpressions;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Integrations.Creator;

// Linked only into creator adapters. No ambient cookies, automatic cross-host redirects or
// signed request URLs in framework logs. A provider can only read published attachments.
internal static class AttachmentClient
{
    internal static void Register(IServiceCollection services, string pluginId) =>
        services.AddHttpClient(pluginId + ".attachments")
            .ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
            {
                AllowAutoRedirect = false,
                UseCookies = false,
                AutomaticDecompression = DecompressionMethods.All
            })
            .RemoveAllLoggers();
}

internal sealed record AttachmentPost(string Id, string Title, string Creator, IReadOnlyList<Uri> Files);

internal abstract class CreatorDownloads<TTask, TField>(IServiceProvider services)
    : AbstractDownloader<TTask>(services) where TTask : struct, Enum where TField : struct, Enum
{
    protected abstract Uri Origin { get; }
    protected abstract Uri Entry(string key);
    protected abstract string? PostId(Uri url);
    protected virtual Uri Referrer => Origin;
    protected virtual bool IsMediaHost(string host) => false;
    private DateTime _nextRequest;
    private const int MaxPageBytes = 8 * 1024 * 1024;

    protected sealed override Task StartCore(DownloadTask task, CancellationToken ct)
    {
        // Do not re-resolve a queued task against the user's *current* default folder.
        EnsureUserPathAllowed(task.DownloadPath);
        return Transfer(task, task.DownloadPath, ct);
    }

    protected virtual async Task Transfer(DownloadTask task, string directory, CancellationToken ct)
    {
        var options = await GetDownloaderOptionsAsync();
        using var client = GetRequiredService<IHttpClientFactory>()
            .CreateClient($"bakabase.{ThirdPartyId.ToString().ToLowerInvariant()}.attachments");
        client.Timeout = TimeSpan.FromSeconds(Math.Clamp(options.RequestTimeout, 5, 600));
        var first = Entry(task.Key.Trim());
        var start = Math.Max(1, task.StartPage ?? 1);
        var last = task.EndPage ?? int.MaxValue;
        var seenPages = new HashSet<Uri>();
        var seenPosts = new HashSet<Uri>();
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var count = 0;
        var page = 0;
        for (Uri? current = first; current != null && page < last;)
        {
            if (!seenPages.Add(current) || ++page > 1000)
                throw new DownloadPolicyException("The list did not end. Choose a smaller page range.");
            var content = await ReadContent(client, options, current, ct);
            IReadOnlyList<Uri> posts;
            if (TaskType == 3)
            {
                posts = [current];
                current = null;
            }
            else
            {
                (posts, current) = ReadFeed(current, content);
                if (current != null && (current.Host != first.Host || current.AbsolutePath != first.AbsolutePath))
                    throw new DownloadPolicyException("The next page does not belong to this list.");
                if (page < start) continue;
            }
            foreach (var url in posts)
            {
                ct.ThrowIfCancellationRequested();
                if (!seenPosts.Add(url)) continue;
                var data = TaskType == 3 ? content : await ReadContent(client, options, url, ct);
                var post = ReadPost(url, data);
                if (post.Files.Count == 0)
                {
                    AddNotice($"Post {post.Id} has no accessible file attachments.");
                    continue;
                }
                for (var i = 0; i < post.Files.Count; i++)
                {
                    var file = post.Files[i];
                    var ext = Path.GetExtension(file.AbsolutePath);
                    if (!Regex.IsMatch(ext, @"^\.[A-Za-z0-9]{1,12}$")) ext = ".bin";
                    var fields = new Dictionary<TField, object?>();
                    foreach (var field in Enum.GetValues<TField>())
                        fields[field] = field.ToString() switch
                        {
                            "PostId" or "ArticleId" => post.Id,
                            "PostTitle" or "ArticleTitle" => post.Title,
                            "CreatorId" or "AuthorId" or "FanclubId" or "CreatorName" or "AuthorName" or "FanclubName" => post.Creator,
                            "FileNo" => i + 1,
                            "Extension" => ext,
                            _ => null
                        };
                    var path = SafeOutput(directory, await BuildDownloadFilename(fields));
                    if (!paths.Add(path))
                        throw new DownloadPolicyException("Two attachments resolve to the same file. Include the post ID and file number in the naming template.");
                    Current = $"{post.Id} · {i + 1}/{post.Files.Count}";
                    await OnCurrentChangedInternal();
                    if (!options.SkipExisting || !File.Exists(path))
                        await Download(client, options, file, path, ct);
                    else if (new FileInfo(path).Length == 0)
                        throw new DownloadPolicyException("The existing file is empty. Check it before retrying.");
                    await OnFileDownloadedInternal(path);
                    count++;
                }
                await OnCheckpointChangedInternal(post.Id);
            }
        }
        if (count == 0)
            throw new DownloadPolicyException("No downloadable attachments were found. Check the post URL, your session and your access to the post.");
        await OnProgressInternal(100);
    }

    private string SafeOutput(string root, string relative)
    {
        root = Path.GetFullPath(root);
        var path = Path.GetFullPath(relative, root);
        if (new DirectoryInfo(root).LinkTarget != null)
            throw new DownloadPolicyException("The attachment folder is a symbolic link.");
        var normalized = Path.GetRelativePath(root, path);
        if (Path.IsPathRooted(normalized) || normalized is "." or ".." ||
            normalized.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            throw new DownloadPolicyException("The attachment path must be inside the selected folder.");
        EnsureUserPathAllowed(path);
        var next = root;
        foreach (var segment in normalized.Split(Path.DirectorySeparatorChar))
        {
            next = Path.Combine(next, segment);
            if (new FileInfo(next).LinkTarget != null)
                throw new DownloadPolicyException("An attachment path includes a symbolic link.");
        }
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        return path;
    }

    private async Task<HttpResponseMessage> Read(HttpClient client, DownloaderOptions options, Uri url, bool media, CancellationToken ct)
    {
        for (var redirects = 0; redirects <= 5; redirects++)
        {
            if (!Allowed(url, media))
                throw new DownloadPolicyException("The plugin refused a link outside its allowed hosts.");
            var wait = _nextRequest - DateTime.UtcNow;
            if (wait > TimeSpan.Zero) await Task.Delay(wait, ct);
            _nextRequest = DateTime.UtcNow.AddMilliseconds(Math.Max(options.RequestInterval, 0));
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.Referrer = Referrer;
            if (url.Host == Origin.Host)
            {
                if (!string.IsNullOrWhiteSpace(options.Cookie)) request.Headers.Add("Cookie", options.Cookie);
                request.Headers.Add("Origin", Referrer.GetLeftPart(UriPartial.Authority));
            }
            var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
            if (response.StatusCode == HttpStatusCode.OK) return response;
            using (response)
            {
                if ((int)response.StatusCode is >= 300 and <= 399 && response.Headers.Location is { } location)
                {
                    url = new Uri(url, location);
                    continue;
                }
                throw new HttpRequestException($"The site returned HTTP {(int)response.StatusCode}.", null, response.StatusCode);
            }
        }
        throw new DownloadPolicyException("The site returned too many redirects.");
    }

    private async Task<string> ReadContent(HttpClient client, DownloaderOptions options, Uri url, CancellationToken ct)
    {
        using var response = await Read(client, options, url, false, ct);
        await response.Content.LoadIntoBufferAsync(MaxPageBytes, ct);
        return await response.Content.ReadAsStringAsync(ct);
    }

    private async Task Download(HttpClient client, DownloaderOptions options, Uri url, string path, CancellationToken ct)
    {
        using var response = await Read(client, options, url, true, ct);
        if (response.Content.Headers.ContentType?.MediaType is "text/html" or "application/json" or "application/xhtml+xml")
            throw new DownloadPolicyException("The site returned a page instead of an attachment. Check your login.");
        var temp = Path.Combine(Path.GetDirectoryName(path)!, "." + Guid.NewGuid().ToString("N") + ".part");
        await using var input = await response.Content.ReadAsStreamAsync(ct);
        var expected = response.Content.Headers.ContentLength;
        var progress = CreateMediaTransferSpeedReporter();
        try
        {
            await using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = await input.ReadAsync(buffer, ct)) > 0)
                {
                    await output.WriteAsync(buffer.AsMemory(0, read), ct);
                    progress(output.Length, expected);
                    Touch();
                }
                if (output.Length == 0 || expected.HasValue && output.Length != expected.Value)
                    throw new IOException("The attachment transfer was incomplete.");
            }
            ct.ThrowIfCancellationRequested();
            File.Move(temp, path, overwrite: !options.SkipExisting);
        }
        finally
        {
            ClearMediaDownloadSpeed();
            File.Delete(temp);
        }
    }

    protected bool Allowed(Uri url, bool media = false) =>
        url.Scheme == Uri.UriSchemeHttps && url.IsDefaultPort && string.IsNullOrEmpty(url.UserInfo) &&
        (url.Host == Origin.Host || media && IsMediaHost(url.Host));

    protected static string Id(string key)
    {
        if (!Regex.IsMatch(key, @"^[0-9a-zA-Z_-]{1,120}$"))
            throw new DownloadPolicyException("Use a creator ID or a valid post link.");
        return key;
    }

    protected Uri SinglePost(string key, string? pathPrefix = "/posts/")
    {
        if (pathPrefix != null && long.TryParse(key, out var numeric) && numeric > 0)
            return new Uri(Origin, pathPrefix + numeric);
        if (Uri.TryCreate(key, UriKind.Absolute, out var uri) && Allowed(uri) && PostId(uri) != null)
            return new Uri(uri.GetLeftPart(UriPartial.Path));
        throw new DownloadPolicyException("Provide a complete HTTPS link to a post on this site.");
    }

    // Accept only links published by the page, not embedded previews, script URLs or paid actions.
    private static IEnumerable<(Uri Url, string Attributes)> Anchors(Uri page, string html)
    {
        foreach (Match tag in Regex.Matches(html, @"<a\s+([^>]{1,8192})>", RegexOptions.IgnoreCase, TimeSpan.FromSeconds(2)))
        {
            var attributes = tag.Groups[1].Value;
            var link = Regex.Match(attributes, """(?:^|\s)href\s*=\s*["']([^"']+)["']""", RegexOptions.IgnoreCase);
            if (link.Success && Uri.TryCreate(page, WebUtility.HtmlDecode(link.Groups[1].Value), out var uri))
                yield return (uri, attributes);
        }
    }

    protected virtual (IReadOnlyList<Uri> Posts, Uri? Next) ReadFeed(Uri page, string content)
    {
        var links = Anchors(page, content).Where(a => Allowed(a.Url)).ToList();
        var posts = links.Where(a => PostId(a.Url) != null)
            .Select(a => new Uri(a.Url.GetLeftPart(UriPartial.Path))).Distinct().ToList();
        var next = links.FirstOrDefault(a => Regex.IsMatch(a.Attributes, """\brel\s*=\s*["']next["']""", RegexOptions.IgnoreCase));
        return (posts, next.Url);
    }

    protected virtual AttachmentPost ReadPost(Uri url, string content)
    {
        var id = PostId(url) ?? throw new DownloadPolicyException("The post identifier is unavailable.");
        var title = Regex.Match(content, @"<title[^>]*>([^<]+)</title>", RegexOptions.IgnoreCase);
        var files = Anchors(url, content).Where(a => Allowed(a.Url, true) &&
                (Regex.IsMatch(a.Attributes, @"(?:^|\s)download(?:\s|=|$)", RegexOptions.IgnoreCase) ||
                 Regex.IsMatch(a.Url.AbsolutePath, @"^/(?:file|downloads?|posts/\d+/download)(?:/|$)", RegexOptions.IgnoreCase)))
            .Select(a => a.Url).Distinct().ToList();
        return new AttachmentPost(id, title.Success ? WebUtility.HtmlDecode(title.Groups[1].Value.Trim()) : id,
            url.Host, files);
    }
}
