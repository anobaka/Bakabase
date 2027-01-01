using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class PixivPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginDownloaderContributor,
    IPluginSubscriptionContributor
{
    private static readonly Regex ArtworkRegex =
        new(@"pixiv\.net/(?:[a-z]{2}/)?artworks/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.pixiv",
        Name = "Pixiv",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "Pixiv" },
        Description = "Pixiv illustration/ugoira downloader, following feed subscription, and artwork identity lookup.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "Pixiv 插画/动图下载、关注画师新作订阅与作品身份解析插件。" },
        Version = "2.5.1",
        EntryFile = typeof(PixivPlugin).Assembly.GetName().Name + ".dll",
        EntryType = typeof(PixivPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ResourceSource = 7,
            ThirdPartyId = 3,
            LegacyOptionsJsonKey = "Pixiv"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddDownloader(this)
            .AddSubscription(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://accounts.pixiv.net/login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema("Pixiv Settings", "https://accounts.pixiv.net/login");

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://www.pixiv.net/");
            using var rsp = await client.GetAsync("https://www.pixiv.net/ajax/illust/discovery?mode=all&max=1", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var hasError = doc.RootElement.TryGetProperty("error", out var errEl) && errEl.ValueKind == JsonValueKind.True;
            if (!hasError)
            {
                return new PluginCookieValidationResult(true);
            }

            var message = doc.RootElement.TryGetProperty("message", out var msgEl) ? msgEl.GetString() : "Pixiv session rejected.";
            return new PluginCookieValidationResult(false, ErrorMessage: message);
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return null;
        }

        try
        {
            using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
                _context, SupportsProxy, "https://www.pixiv.net/", ct: ct);
            using var rsp = await client.GetAsync($"https://www.pixiv.net/ajax/illust/{Uri.EscapeDataString(sourceKey)}", ct);
            if (rsp.IsSuccessStatusCode)
            {
                await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                if (doc.RootElement.TryGetProperty("body", out var bodyEl) && bodyEl.ValueKind == JsonValueKind.Object)
                {
                    var title = bodyEl.TryGetProperty("illustTitle", out var tEl) ? tEl.GetString() : null;
                    string? cover = null;
                    if (bodyEl.TryGetProperty("urls", out var urlsEl) && urlsEl.ValueKind == JsonValueKind.Object &&
                        urlsEl.TryGetProperty("regular", out var regEl))
                    {
                        cover = regEl.GetString();
                    }

                    return new PluginExternalIdentityDetail(
                        sourceKey,
                        !string.IsNullOrWhiteSpace(title) ? title! : $"Pixiv #{sourceKey}",
                        string.IsNullOrWhiteSpace(cover) ? null : [cover]);
                }
            }
        }
        catch
        {
            // Fallback to deterministic synthetic title when offline or unauthenticated.
        }

        return new PluginExternalIdentityDetail(sourceKey, $"Pixiv #{sourceKey}");
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        var m = ArtworkRegex.Match(url.AbsoluteUri);
        if (m.Success)
        {
            sourceKey = m.Groups["id"].Value;
            return true;
        }

        sourceKey = string.Empty;
        return false;
    }

    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
    [
        new("search", "Keyword / Tag Search") { TaskType = 1 },
        new("ranking", "Daily / Weekly Ranking") { TaskType = 2 },
        new("following", "Followed Artists") { TaskType = 3 }
    ];

    public string Kind => "pixiv.followLatest";
    public string Label => "Pixiv Following Latest";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<(bool, string?)>((true, null));

    public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://www.pixiv.net/", ct: ct);
        using var rsp = await client.GetAsync("https://www.pixiv.net/ajax/follow_latest/illust?p=1&mode=all", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("body", out var bodyEl) ||
            bodyEl.ValueKind != JsonValueKind.Object ||
            !bodyEl.TryGetProperty("thumbnails", out var thumbEl) ||
            thumbEl.ValueKind != JsonValueKind.Object ||
            !thumbEl.TryGetProperty("illust", out var illustArr) ||
            illustArr.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var items = new List<PluginSubscriptionItem>();
        foreach (var illust in illustArr.EnumerateArray())
        {
            var id = illust.TryGetProperty("id", out var idEl) ? idEl.ToString() : null;
            if (string.IsNullOrWhiteSpace(id)) continue;
            var title = illust.TryGetProperty("title", out var tEl) ? tEl.GetString() : null;
            var url = illust.TryGetProperty("url", out var uEl) ? uEl.GetString() : null;
            items.Add(new PluginSubscriptionItem(
                id,
                !string.IsNullOrWhiteSpace(title) ? title! : $"Pixiv #{id}",
                $"https://www.pixiv.net/artworks/{id}",
                string.IsNullOrWhiteSpace(url) ? null : [url]));
        }

        return items;
    }
}
