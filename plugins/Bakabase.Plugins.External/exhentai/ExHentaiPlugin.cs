using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class ExHentaiPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginEnhancerContributor,
    IPluginPlatformContributor,
    IPluginDownloaderContributor,
    IPluginWorkflowContributor,
    IPluginUserscriptContributor
{
    private static readonly Regex GalleryUrlRegex =
        new(@"(?:exhentai|e-hentai)\.org/g/(?<id>\d+)/(?<token>[0-9a-f]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.exhentai",
        Name = "ExHentai",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "ExHentai" },
        Description = "ExHentai gallery enhancer, favorites holdings, torrent/archive acquisition, downloader, subscriptions, workflows, and userscript.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "ExHentai 画廊元数据增强、收藏库同步、种子/归档获取、下载器、订阅、工作流与油猴脚本集成插件。" },
        Version = "2.5.1",
        EntryFile = typeof(ExHentaiPlugin).Assembly.GetName().Name + ".dll",
        EntryType = typeof(ExHentaiPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1001,
            EnhancerId = 2,
            ResourceSource = 4,
            ThirdPartyId = 2,
            LegacyOptionsJsonKey = "ExHentai",
            LegacyHoldingTable = "ExHentaiGalleries"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddEnhancer(this)
            .AddPlatform(this)
            .AddDownloader(this)
            .AddSubscription(new ExHentaiSubscriptionContributor(this, "exhentai.search", "ExHentai Search"))
            .AddSubscription(new ExHentaiSubscriptionContributor(this, "exhentai.gallery", "ExHentai Gallery Updates"))
            .AddSubscription(new ExHentaiSubscriptionContributor(this, "exhentai.favorites", "ExHentai Favorites"))
            .AddWorkflow(this)
            .AddUserscript(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://forums.e-hentai.org/index.php?act=Login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema("ExHentai Settings", "https://forums.e-hentai.org/index.php?act=Login");

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://exhentai.org/");
            using var rsp = await client.GetAsync("https://exhentai.org/", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            var html = await rsp.Content.ReadAsStringAsync(ct);
            var authenticated = rsp.RequestMessage?.RequestUri?.Host.Equals("exhentai.org", StringComparison.OrdinalIgnoreCase) == true &&
                                (html.Contains("id=\"searchbox\"", StringComparison.OrdinalIgnoreCase) ||
                                 html.Contains("class=\"itg", StringComparison.OrdinalIgnoreCase));
            return authenticated
                ? new PluginCookieValidationResult(true)
                : new PluginCookieValidationResult(false, ErrorMessage: "ExHentai session cookie was rejected or returned sadpanda.");
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        var meta = await FetchGalleryMetadataAsync(sourceKey, ct);
        if (meta == null)
        {
            return null;
        }

        return new PluginExternalIdentityDetail(
            sourceKey,
            meta.Value.Title,
            string.IsNullOrWhiteSpace(meta.Value.ThumbUrl) ? null : [meta.Value.ThumbUrl]);
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        var m = GalleryUrlRegex.Match(url.AbsoluteUri);
        if (m.Success)
        {
            sourceKey = $"{m.Groups["id"].Value}/{m.Groups["token"].Value.ToLowerInvariant()}";
            return true;
        }

        sourceKey = string.Empty;
        return false;
    }

    public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets { get; } =
    [
        new("name", "Name"),
        new("introduction", "Introduction"),
        new("rating", "Rating"),
        new("tags", "Tags", IsMultiple: true),
        new("cover", "Cover", IsMultiple: true)
    ];

    public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
    {
        var key = request.ExternalId;
        if (string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(request.KeywordOrPath))
        {
            var m = GalleryUrlRegex.Match(request.KeywordOrPath);
            if (m.Success)
            {
                key = $"{m.Groups["id"].Value}/{m.Groups["token"].Value.ToLowerInvariant()}";
            }
        }

        if (string.IsNullOrWhiteSpace(key))
        {
            return new PluginEnhanceResult(null, []);
        }

        var meta = await FetchGalleryMetadataAsync(key, ct);
        if (meta == null)
        {
            return new PluginEnhanceResult(null, []);
        }

        var values = new List<PluginEnhancedFieldValue>();
        ExternalPluginHttpHelper.AddField(values, "name", meta.Value.Title);
        if (!string.IsNullOrWhiteSpace(meta.Value.TitleJpn))
        {
            ExternalPluginHttpHelper.AddField(values, "introduction", meta.Value.TitleJpn);
        }

        if (meta.Value.Rating is > 0)
        {
            ExternalPluginHttpHelper.AddField(values, "rating", meta.Value.Rating.Value);
        }

        if (meta.Value.Tags.Count > 0)
        {
            ExternalPluginHttpHelper.AddField(values, "tags", meta.Value.Tags);
        }

        if (!string.IsNullOrWhiteSpace(meta.Value.ThumbUrl))
        {
            ExternalPluginHttpHelper.AddField(values, "cover", new[] { meta.Value.ThumbUrl });
        }

        return new PluginEnhanceResult(key, values);
    }

    public bool CanFetchFiles => true;

    public PluginHoldingTableSchema? HoldingTableSchema => new()
    {
        ExtraColumns = [new PluginHoldingColumnSchema("category", "Category", Sortable: true)],
        RowActions = []
    };

    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://exhentai.org/", ct: ct);
        using var rsp = await client.GetAsync("https://exhentai.org/favorites.php", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        var html = await rsp.Content.ReadAsStringAsync(ct);
        var pairs = GalleryUrlRegex.Matches(html)
            .Select(m => (Id: long.TryParse(m.Groups["id"].Value, out var gid) ? gid : 0L, Token: m.Groups["token"].Value.ToLowerInvariant()))
            .Where(p => p.Id > 0)
            .Distinct()
            .Take(25)
            .ToList();

        if (pairs.Count == 0)
        {
            return [];
        }

        var metas = await FetchBatchGalleryMetadataAsync(pairs, ct);
        return metas.Select(m => new PluginPlatformHoldingItem(
            SourceKey: $"{m.Gid}/{m.Token}",
            Title: m.Title,
            Subtitle: m.TitleJpn,
            Category: m.Category,
            CoverUrls: string.IsNullOrWhiteSpace(m.ThumbUrl) ? null : [m.ThumbUrl])).ToList();
    }

    public Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default) =>
        Task.FromResult<string?>(null);

    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
    [
        new("singleWork", "Single Gallery URL") { TaskType = 1 },
        new("watched", "Watched Tags Feed") { TaskType = 2 },
        new("list", "Search / Favorites URL") { TaskType = 3 }
    ];

    public IReadOnlyList<PluginWorkflowItemTypeDescriptor> ItemTypes { get; } =
    [
        new("item.exhentai.gallery", "ExHentai Gallery")
    ];

    public IReadOnlyList<PluginWorkflowActivityDescriptor> Activities { get; } =
    [
        new("transform.exhentai.queryToGallery", "ExHentai Search to Galleries", "item.searchQuery", "item.exhentai.gallery"),
        new("action.downloader.exhentai.enqueue", "Enqueue ExHentai Gallery Download", "item.exhentai.gallery", null)
    ];

    public Task<IReadOnlyList<JsonElement>> ExecuteActivityAsync(
        string activityId,
        JsonElement inputItem,
        JsonElement? config,
        CancellationToken ct = default) =>
        throw new NotSupportedException("This workflow requires the packaged task runtime.");

    public IReadOnlyList<string> AllowedPageOrigins => ["https://exhentai.org"];

    public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
        Task.FromResult<PluginUserscriptContribution?>(new PluginUserscriptContribution(
            MatchPatterns: ["https://exhentai.org/*", "https://e-hentai.org/*"],
            ConnectHosts: ["exhentai.org", "e-hentai.org"],
            ModuleJavaScript: UserscriptSource.Value));

    private async Task<(long Gid, string Token, string Title, string? TitleJpn, string? Category, string? ThumbUrl, double? Rating, List<string> Tags)?>
        FetchGalleryMetadataAsync(string sourceKey, CancellationToken ct)
    {
        var parts = sourceKey.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2 || !long.TryParse(parts[0], out var gid))
        {
            return null;
        }

        var list = await FetchBatchGalleryMetadataAsync([(gid, parts[1].ToLowerInvariant())], ct);
        return list.Count > 0 ? list[0] : null;
    }

    private async Task<List<(long Gid, string Token, string Title, string? TitleJpn, string? Category, string? ThumbUrl, double? Rating, List<string> Tags)>>
        FetchBatchGalleryMetadataAsync(IReadOnlyList<(long Id, string Token)> gidList, CancellationToken ct)
    {
        var payload = JsonSerializer.Serialize(new
        {
            method = "gdata",
            gidlist = gidList.Select(x => new object[] { x.Id, x.Token }).ToArray(),
            @namespace = 1
        });

        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://exhentai.org/", ct: ct);
        using var content = new StringContent(payload, Encoding.UTF8, "application/json");
        using var rsp = await client.PostAsync("https://api.e-hentai.org/api.php", content, ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("gmetadata", out var arr) || arr.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var results = new List<(long, string, string, string?, string?, string?, double?, List<string>)>();
        foreach (var item in arr.EnumerateArray())
        {
            if (item.TryGetProperty("error", out _)) continue;
            var gid = item.TryGetProperty("gid", out var gEl) && gEl.TryGetInt64(out var g) ? g : 0L;
            var token = item.TryGetProperty("token", out var tokEl) ? tokEl.GetString() ?? string.Empty : string.Empty;
            if (gid <= 0 || string.IsNullOrWhiteSpace(token)) continue;

            var title = WebUtility.HtmlDecode(item.TryGetProperty("title", out var tEl) ? tEl.GetString() ?? $"{gid}/{token}" : $"{gid}/{token}");
            var titleJpn = item.TryGetProperty("title_jpn", out var tjEl) ? WebUtility.HtmlDecode(tjEl.GetString() ?? string.Empty) : null;
            var category = item.TryGetProperty("category", out var cEl) ? cEl.GetString() : null;
            var thumb = item.TryGetProperty("thumb", out var thEl) ? thEl.GetString() : null;
            double? rating = null;
            if (item.TryGetProperty("rating", out var rEl) &&
                double.TryParse(rEl.GetString(), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var rd))
            {
                rating = rd;
            }

            var tags = new List<string>();
            if (item.TryGetProperty("tags", out var tagsEl) && tagsEl.ValueKind == JsonValueKind.Array)
            {
                foreach (var tag in tagsEl.EnumerateArray())
                {
                    if (tag.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(tag.GetString()))
                    {
                        tags.Add(tag.GetString()!);
                    }
                }
            }

            results.Add((gid, token, title, string.IsNullOrWhiteSpace(titleJpn) ? null : titleJpn, category, thumb, rating, tags));
        }

        return results;
    }

    private sealed class ExHentaiSubscriptionContributor(ExHentaiPlugin owner, string kind, string label) : IPluginSubscriptionContributor
    {
        public string Kind => kind;
        public string Label => label;

        public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
            Task.FromResult<(bool, string?)>((true, null));

        public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
        {
            if (string.Equals(kind, "exhentai.favorites", StringComparison.OrdinalIgnoreCase))
            {
                var holdings = await owner.EnumerateHoldingsAsync(ct);
                return holdings.Select(h => new PluginSubscriptionItem(
                    h.SourceKey,
                    h.Title,
                    $"https://exhentai.org/g/{h.SourceKey}/",
                    h.CoverUrls)).ToList();
            }

            return [];
        }
    }
}
