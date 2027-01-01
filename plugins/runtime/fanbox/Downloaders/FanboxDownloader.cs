using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Integrations.Creator;
using System.Text.RegularExpressions;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fanbox;

internal sealed class FanboxCreatorDownloader(IServiceProvider services) : AbstractFanboxDownloader(services)
{
    public override FanboxDownloadTaskType EnumTaskType => FanboxDownloadTaskType.Creator;
}

internal sealed class FanboxFollowingDownloader(IServiceProvider services) : AbstractFanboxDownloader(services)
{
    public override FanboxDownloadTaskType EnumTaskType => FanboxDownloadTaskType.Following;
}

internal sealed class FanboxSinglePostDownloader(IServiceProvider services) : AbstractFanboxDownloader(services)
{
    public override FanboxDownloadTaskType EnumTaskType => FanboxDownloadTaskType.SinglePost;
}

internal abstract class AbstractFanboxDownloader(IServiceProvider services)
    : CreatorDownloads<FanboxDownloadTaskType, FanboxNamingFields>(services)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.Fanbox;
    protected override Uri Origin { get; } = new("https://api.fanbox.cc/");
    protected override Uri Referrer { get; } = new("https://www.fanbox.cc/");
    protected override bool IsMediaHost(string host) => host == "downloads.fanbox.cc";

    protected override Uri Entry(string key)
    {
        if (Uri.TryCreate(key, UriKind.Absolute, out var url) && url.Scheme == "https" &&
            url.IsDefaultPort && url.UserInfo.Length == 0 && url.Host.EndsWith(".fanbox.cc", StringComparison.Ordinal))
        {
            key = EnumTaskType == FanboxDownloadTaskType.SinglePost
                ? Regex.Match(url.AbsolutePath, @"/posts/([0-9]+)/?$").Groups[1].Value
                : url.Host == "www.fanbox.cc" ? url.AbsolutePath.Trim('/').TrimStart('@').Split('/')[0] : url.Host.Split('.')[0];
        }
        return EnumTaskType switch
        {
            FanboxDownloadTaskType.Creator => new Uri(Origin, $"post.listCreator?creatorId={Id(key)}&limit=10"),
            FanboxDownloadTaskType.Following => new Uri(Origin, "post.listHome?limit=10"),
            _ => new Uri(Origin, $"post.info?postId={Id(key)}")
        };
    }

    protected override string? PostId(Uri url) =>
        Regex.Match(url.Query, @"[?&]postId=([0-9]+)") is { Success: true } match ? match.Groups[1].Value : null;

    protected override (IReadOnlyList<Uri> Posts, Uri? Next) ReadFeed(Uri page, string content)
    {
        using var doc = JsonDocument.Parse(content);
        var body = doc.RootElement.GetProperty("body");
        var items = body.ValueKind == JsonValueKind.Array ? body : body.GetProperty("items");
        var posts = items.EnumerateArray().Select(item => new Uri(Origin,
            "post.info?postId=" + Id(item.GetProperty("id").ToString()))).ToArray();
        Uri? next = null;
        if (body.ValueKind == JsonValueKind.Object &&
            body.TryGetProperty("nextUrl", out var nextUrl) && nextUrl.GetString() is { Length: > 0 } nextLink)
            next = new Uri(page, nextLink);
        return (posts, next);
    }

    protected override AttachmentPost ReadPost(Uri url, string content)
    {
        using var doc = JsonDocument.Parse(content);
        var post = doc.RootElement.GetProperty("body");
        var id = Id(post.GetProperty("id").ToString());
        if (id != PostId(url)) throw new DownloadPolicyException("The response does not match the requested post.");
        var files = new List<Uri>();
        if (post.TryGetProperty("body", out var body) && body.ValueKind == JsonValueKind.Object)
        {
            foreach (var key in new[] { "images", "imageMap", "files", "fileMap" })
            {
                if (!body.TryGetProperty(key, out var group)) continue;
                var entries = group.ValueKind switch
                {
                    JsonValueKind.Array => group.EnumerateArray().ToArray(),
                    JsonValueKind.Object => group.EnumerateObject().Select(p => p.Value).ToArray(),
                    _ => []
                };
                foreach (var entry in entries)
                {
                    var field = key.StartsWith("image", StringComparison.Ordinal) ? "originalUrl" : "url";
                    if (entry.TryGetProperty(field, out var value) &&
                        Uri.TryCreate(value.GetString(), UriKind.Absolute, out var asset) &&
                        Allowed(asset, true) && !files.Contains(asset))
                        files.Add(asset);
                }
            }
        }
        return new AttachmentPost(id, post.GetProperty("title").GetString() ?? id,
            post.GetProperty("creatorId").ToString(), files);
    }
}
