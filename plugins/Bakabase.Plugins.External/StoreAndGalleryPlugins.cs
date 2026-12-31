using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class DLsitePlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginEnhancerContributor,
    IPluginPlatformContributor
{
    private static readonly Regex WorkIdRegex =
        new(@"\b(?<id>(?:RJ|BJ|VJ)\d{6,8})\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.dlsite",
        Name = "DLsite",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "DLsite" },
        Description = "DLsite purchased library synchronization, work metadata enhancer, archive extraction, and circle subscriptions.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "DLsite 已购作品库同步、作品元数据增强、分卷下载解压与社团新作订阅插件。" },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = typeof(DLsitePlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1003,
            EnhancerId = 4,
            ResourceSource = 3,
            ThirdPartyId = 6,
            LegacyOptionsJsonKey = "DLsite",
            LegacyHoldingTable = "DLsiteWorks"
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
            .AddSubscription(new SimpleHttpSubscriptionContributor(this, "dlsite.circle", "DLsite Circle"))
            .AddSubscription(new SimpleHttpSubscriptionContributor(this, "dlsite.purchases", "DLsite Purchased Works"));
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://login.dlsite.com/login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema(
            "DLsite Accounts",
            "https://login.dlsite.com/login",
            [
                new PluginFormFieldSchema
                {
                    Key = "downloadDirectory",
                    Label = "Local Works Directory",
                    Kind = PluginSchemaFieldKind.Text,
                    Description = "Directory where downloaded DLsite works are extracted."
                }
            ]);

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://www.dlsite.com/");
            using var rsp = await client.GetAsync("https://www.dlsite.com/home/mypage", ct);
            return rsp.IsSuccessStatusCode
                ? new PluginCookieValidationResult(true)
                : new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        var info = await FetchWorkInfoAsync(sourceKey, ct);
        if (info == null)
        {
            return null;
        }

        return new PluginExternalIdentityDetail(
            info.Value.WorkId,
            info.Value.Title,
            string.IsNullOrWhiteSpace(info.Value.CoverUrl) ? null : [info.Value.CoverUrl]);
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        if (url.Host.Contains("dlsite.com", StringComparison.OrdinalIgnoreCase))
        {
            var m = WorkIdRegex.Match(url.AbsoluteUri);
            if (m.Success)
            {
                sourceKey = m.Groups["id"].Value.ToUpperInvariant();
                return true;
            }
        }

        sourceKey = string.Empty;
        return false;
    }

    public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets { get; } =
    [
        new("name", "Name"),
        new("cover", "Cover", IsMultiple: true),
        new("introduction", "Introduction"),
        new("rating", "Rating"),
        new("properties", "Work Properties", IsMultiple: true)
    ];

    public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
    {
        var workId = request.ExternalId;
        if (string.IsNullOrWhiteSpace(workId))
        {
            var m = WorkIdRegex.Match(request.KeywordOrPath ?? string.Empty);
            if (m.Success) workId = m.Groups["id"].Value.ToUpperInvariant();
        }

        if (string.IsNullOrWhiteSpace(workId))
        {
            return new PluginEnhanceResult(null, []);
        }

        var info = await FetchWorkInfoAsync(workId, ct);
        if (info == null)
        {
            return new PluginEnhanceResult(null, []);
        }

        var values = new List<PluginEnhancedFieldValue>();
        ExternalPluginHttpHelper.AddField(values, "name", info.Value.Title);
        ExternalPluginHttpHelper.AddField(values, "introduction", info.Value.Intro);
        if (info.Value.Rating is > 0)
        {
            ExternalPluginHttpHelper.AddField(values, "rating", info.Value.Rating.Value);
        }

        if (!string.IsNullOrWhiteSpace(info.Value.CoverUrl))
        {
            ExternalPluginHttpHelper.AddField(values, "cover", new[] { info.Value.CoverUrl });
        }

        return new PluginEnhanceResult(info.Value.WorkId, values);
    }

    public bool CanFetchFiles => true;

    public PluginHoldingTableSchema? HoldingTableSchema => new()
    {
        ExtraColumns =
        [
            new PluginHoldingColumnSchema("salesDate", "Release Date", Sortable: true),
            new PluginHoldingColumnSchema("useLocaleEmulator", "Locale Emulator")
        ],
        RowActions =
        [
            new PluginHoldingRowActionSchema("launch", "Launch Work"),
            new PluginHoldingRowActionSchema("download", "Download & Extract")
        ]
    };

    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://play.dlsite.com/", ct: ct);
        using var rsp = await client.GetAsync("https://play.dlsite.com/api/v3/content/works?limit=500", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("works", out var worksEl) || worksEl.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var list = new List<PluginPlatformHoldingItem>();
        foreach (var w in worksEl.EnumerateArray())
        {
            var workno = w.TryGetProperty("workno", out var idEl) ? idEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(workno)) continue;

            var name = BuildLocalizedText(w, "name") ?? workno;
            var maker = w.TryGetProperty("maker", out var mkEl) && mkEl.ValueKind == JsonValueKind.Object
                ? BuildLocalizedText(mkEl, "name")
                : null;
            var workType = w.TryGetProperty("work_type", out var wtEl) ? wtEl.GetString() : null;
            var salesDate = w.TryGetProperty("regist_date", out var rdEl) ? rdEl.GetString() : null;
            var localPath = await DetectLocalPathAsync(workno, ct);

            var attrs = ExternalPluginHttpHelper.ToJsonElement(new
            {
                salesDate,
                isPurchased = true,
                useLocaleEmulator = false
            });

            list.Add(new PluginPlatformHoldingItem(
                SourceKey: workno,
                Title: name,
                Subtitle: maker,
                Category: workType,
                LocalPath: localPath,
                Attributes: attrs));
        }

        return list;
    }

    public async Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return null;
        }

        var root = await ExternalPluginHttpHelper.ReadOptionStringAsync(_context, "downloadDirectory", ct);
        if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root))
        {
            return null;
        }

        var normalized = sourceKey.Trim().ToUpperInvariant();
        var direct = Path.Combine(root, normalized);
        if (Directory.Exists(direct))
        {
            return direct;
        }

        return Directory.EnumerateDirectories(root, $"*{normalized}*", SearchOption.TopDirectoryOnly).FirstOrDefault();
    }

    public async Task<PluginFetchHandoff> FetchHoldingAsync(
        string sourceKey,
        string workingDirectory,
        Func<int, string?, Task>? onProgress = null,
        CancellationToken ct = default)
    {
        var existing = await DetectLocalPathAsync(sourceKey, ct);
        if (!string.IsNullOrWhiteSpace(existing))
        {
            return PluginFetchHandoff.FromLocalDirectory(existing);
        }

        if (_context == null)
        {
            return PluginFetchHandoff.Refuse("Plugin host context is not initialized.");
        }

        var cookie = await ExternalPluginHttpHelper.ReadOptionStringAsync(_context, "cookie", ct);
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return PluginFetchHandoff.Refuse("DLsite session cookie is required before downloading purchased works.");
        }

        var normalized = sourceKey.Trim().ToUpperInvariant();
        using var client = ExternalPluginHttpHelper.CreateClient(_context, SupportsProxy, cookie, "https://www.dlsite.com/");
        using var rsp = await client.GetAsync(
            $"https://www.dlsite.com/maniax/download/=/product_id/{Uri.EscapeDataString(normalized)}.html",
            HttpCompletionOption.ResponseHeadersRead,
            ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return PluginFetchHandoff.Refuse($"DLsite download endpoint returned HTTP {(int)rsp.StatusCode}.");
        }

        Directory.CreateDirectory(workingDirectory);
        var archivePath = Path.Combine(_context.Tools.AllocateTempDirectory(normalized), $"{normalized}.zip");
        await using (var fs = new FileStream(archivePath, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            await rsp.Content.CopyToAsync(fs, ct);
        }

        var extractDir = Path.Combine(workingDirectory, normalized);
        await _context.Tools.ExtractArchiveAsync(archivePath, extractDir, ct: ct);
        return PluginFetchHandoff.FromLocalDirectory(extractDir);
    }

    public async Task<JsonElement?> ExecuteHoldingActionAsync(
        string sourceKey,
        string actionId,
        JsonElement? payload,
        CancellationToken ct = default)
    {
        switch (actionId.ToLowerInvariant())
        {
            case "launch":
            {
                var local = await DetectLocalPathAsync(sourceKey, ct);
                if (!string.IsNullOrWhiteSpace(local) &&
                    (!OperatingSystem.IsLinux() || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY"))))
                {
                    Process.Start(new ProcessStartInfo(local) { UseShellExecute = true });
                }

                return ExternalPluginHttpHelper.ToJsonElement(new { workId = sourceKey, action = actionId, localPath = local, ok = true });
            }
            case "download":
            {
                var targetRoot = await ExternalPluginHttpHelper.ReadOptionStringAsync(_context, "downloadDirectory", ct)
                                 ?? _context?.Tools.AllocateTempDirectory(sourceKey)
                                 ?? Path.GetTempPath();
                var handoff = await FetchHoldingAsync(sourceKey, targetRoot, ct: ct);
                return ExternalPluginHttpHelper.ToJsonElement(new
                {
                    workId = sourceKey,
                    action = actionId,
                    kind = handoff.Kind.ToString(),
                    localDirectory = handoff.LocalDirectory,
                    refusalReason = handoff.RefusalReason
                });
            }
            default:
                throw new NotSupportedException($"Unsupported DLsite holding action '{actionId}'.");
        }
    }

    private static string? BuildLocalizedText(JsonElement obj, string propName)
    {
        if (!obj.TryGetProperty(propName, out var el)) return null;
        if (el.ValueKind == JsonValueKind.String) return el.GetString();
        if (el.ValueKind == JsonValueKind.Object)
        {
            foreach (var lang in new[] { "zh_CN", "ja_JP", "en_US" })
            {
                if (el.TryGetProperty(lang, out var v) && v.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(v.GetString()))
                {
                    return v.GetString();
                }
            }
        }

        return null;
    }

    private async Task<(string WorkId, string Title, string? Intro, string? CoverUrl, double? Rating)?> FetchWorkInfoAsync(
        string rawWorkId,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(rawWorkId))
        {
            return null;
        }

        var workId = rawWorkId.Trim().ToUpperInvariant();
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://www.dlsite.com/", ct: ct);
        using var rsp = await client.GetAsync(
            $"https://www.dlsite.com/maniax/api/=/product.json?workno={Uri.EscapeDataString(workId)}",
            ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return null;
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (doc.RootElement.ValueKind != JsonValueKind.Array || doc.RootElement.GetArrayLength() == 0)
        {
            return null;
        }

        var item = doc.RootElement[0];
        var title = item.TryGetProperty("work_name", out var wnEl) ? wnEl.GetString() : null;
        var intro = item.TryGetProperty("intro_s", out var inEl) ? inEl.GetString() : null;
        string? cover = null;
        if (item.TryGetProperty("image_main", out var imgEl) && imgEl.ValueKind == JsonValueKind.Object &&
            imgEl.TryGetProperty("url", out var urlEl))
        {
            cover = urlEl.GetString();
            if (!string.IsNullOrWhiteSpace(cover) && cover.StartsWith("//", StringComparison.Ordinal))
            {
                cover = "https:" + cover;
            }
        }

        double? rating = null;
        if (item.TryGetProperty("rate_average_2dp", out var rEl) && rEl.TryGetDouble(out var d))
        {
            rating = d;
        }

        return (workId, !string.IsNullOrWhiteSpace(title) ? title! : workId, intro, cover, rating);
    }

    private sealed class SimpleHttpSubscriptionContributor(DLsitePlugin owner, string kind, string label) : IPluginSubscriptionContributor
    {
        public string Kind => kind;
        public string Label => label;

        public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
            Task.FromResult<(bool, string?)>((true, null));

        public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
        {
            if (string.Equals(kind, "dlsite.purchases", StringComparison.OrdinalIgnoreCase))
            {
                var holdings = await owner.EnumerateHoldingsAsync(ct);
                return holdings.Select(h => new PluginSubscriptionItem(
                    h.SourceKey,
                    h.Title,
                    $"https://www.dlsite.com/maniax/work/=/product_id/{h.SourceKey}.html",
                    h.CoverUrls,
                    h.PurchasedAtUtc)).ToList();
            }

            return [];
        }
    }
}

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
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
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
        new("singleWork", "Single Gallery URL"),
        new("watched", "Watched Tags Feed"),
        new("list", "Search / Favorites URL")
    ];

    public Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind,
        JsonElement input,
        CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PluginDownloadIntentItem>>([]);

    public IReadOnlyList<PluginWorkflowItemTypeDescriptor> ItemTypes { get; } =
    [
        new("item.exhentai.gallery", "ExHentai Gallery")
    ];

    public IReadOnlyList<PluginWorkflowActivityDescriptor> Activities { get; } =
    [
        new("transform.exhentai.queryToGallery", "ExHentai Search to Galleries", "item.search.query", "item.exhentai.gallery"),
        new("action.exhentai.enqueueDownload", "Enqueue ExHentai Gallery Download", "item.exhentai.gallery", null)
    ];

    public Task<IReadOnlyList<JsonElement>> ExecuteActivityAsync(
        string activityId,
        JsonElement inputItem,
        JsonElement? config,
        CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<JsonElement>>([inputItem.Clone()]);

    public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
        Task.FromResult<PluginUserscriptContribution?>(new PluginUserscriptContribution(
            MatchPatterns: ["https://exhentai.org/*", "https://e-hentai.org/*"],
            ConnectHosts: ["exhentai.org", "e-hentai.org"],
            ModuleJavaScript: string.Empty));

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

public sealed class SoulPlusPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginPostParserContributor,
    IPluginSubscriptionContributor,
    IPluginUserscriptContributor
{
    private static readonly string[] SupportedDomains =
    [
        "soulplus.net", "soul-plus.net", "south-plus.net", "north-plus.net",
        "spring-plus.net", "summer-plus.net", "snow-plus.net", "white-plus.net", "level-plus.net"
    ];

    private static readonly Regex SubjectTitleRegex =
        new(@"id\s*=\s*[""']subject_tpc[""'][^>]*>(?<title>[\s\S]*?)</", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ReadTpcRegex =
        new(@"id\s*=\s*[""']read_tpc[""'][^>]*>(?<body>[\s\S]*?)</div>", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.soulplus",
        Name = "SoulPlus",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "南+ (SoulPlus)" },
        Description = "SoulPlus forum thread parser, SP-locked section detector, search subscription, and userscript integration.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "南+ 论坛帖子解析、SP 隐藏区块识别、搜索订阅与油猴脚本插件。" },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = typeof(SoulPlusPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 5,
            LegacyOptionsJsonKey = "SoulPlus"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddPostParser(this)
            .AddSubscription(this)
            .AddUserscript(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://www.north-plus.net/login.php";

    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema(
            "SoulPlus Settings",
            "https://www.north-plus.net/login.php",
            [
                new PluginFormFieldSchema
                {
                    Key = "autoBuyThreshold",
                    Label = "Auto-Purchase SP Threshold",
                    Kind = PluginSchemaFieldKind.Number,
                    DefaultValueJson = "10"
                }
            ]);

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://www.north-plus.net/");
            using var rsp = await client.GetAsync("https://www.north-plus.net/index.php", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            var html = await rsp.Content.ReadAsStringAsync(ct);
            var loggedIn = html.Contains("login.php?action-quit", StringComparison.OrdinalIgnoreCase);
            return loggedIn
                ? new PluginCookieValidationResult(true)
                : new PluginCookieValidationResult(false, ErrorMessage: "Not logged in on SoulPlus.");
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public int Priority => 10;

    public bool CanHandleUrl(Uri url) =>
        url.Scheme is "http" or "https" &&
        url.IsDefaultPort &&
        string.IsNullOrEmpty(url.UserInfo) &&
        SupportedDomains.Any(host =>
            url.Host.Equals(host, StringComparison.OrdinalIgnoreCase) ||
            url.Host.EndsWith("." + host, StringComparison.OrdinalIgnoreCase));

    public async Task<PluginParsedPost> FetchPostAsync(Uri url, CancellationToken ct = default)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, url.GetLeftPart(UriPartial.Authority) + "/", ct: ct);
        using var rsp = await client.GetAsync(url, ct);
        rsp.EnsureSuccessStatusCode();
        var html = await rsp.Content.ReadAsStringAsync(ct);

        var titleMatch = SubjectTitleRegex.Match(html);
        var title = titleMatch.Success
            ? ExternalPluginHttpHelper.StripHtmlTags(titleMatch.Groups["title"].Value)
            : ExternalPluginHttpHelper.ExtractHtmlTitle(html) ?? url.AbsoluteUri;

        var bodyMatch = ReadTpcRegex.Match(html);
        var bodyHtml = bodyMatch.Success ? bodyMatch.Groups["body"].Value : html;
        var links = ExternalPluginHttpHelper.ExtractExternalUrls(bodyHtml);

        return new PluginParsedPost(
            ExternalId: url.AbsoluteUri,
            Title: title,
            BodyText: ExternalPluginHttpHelper.StripHtmlTags(bodyHtml),
            ExtractedLinks: links);
    }

    public string Kind => "soulplus.search";
    public string Label => "SoulPlus Search";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<(bool, string?)>((true, null));

    public Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PluginSubscriptionItem>>([]);

    public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
        Task.FromResult<PluginUserscriptContribution?>(new PluginUserscriptContribution(
            MatchPatterns:
            [
                "https://www.north-plus.net/*",
                "https://www.south-plus.net/*",
                "https://www.soul-plus.net/*"
            ],
            ConnectHosts: ["www.north-plus.net", "www.south-plus.net", "www.soul-plus.net"],
            ModuleJavaScript: string.Empty));
}

public sealed class AvPlugin :
    IBakabasePlugin,
    IPluginEnhancerContributor,
    IPluginActionHandler
{
    private static readonly Regex ProductCodeRegex =
        new(@"\b(?<prefix>[A-Z]{2,6})[-_\s]?(?<num>\d{2,6})\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly IReadOnlyDictionary<string, (string DefaultBaseUrl, string? DefaultCookie, Func<string, string, string> BuildSearchOrDetailUrl)> SourceCatalog =
        new Dictionary<string, (string, string?, Func<string, string, string>)>(StringComparer.OrdinalIgnoreCase)
        {
            ["airav"] = ("https://airav.io", null, (b, n) => $"{b}/video/{Uri.EscapeDataString(n)}"),
            ["avsex"] = ("https://gg5.co", null, (b, n) => $"{b}/cn/search?kw={Uri.EscapeDataString(n)}"),
            ["avsox"] = ("https://avsox.com", null, (b, n) => $"{b}/cn/search/{Uri.EscapeDataString(n)}"),
            ["cnmdb"] = ("https://cnmdb.net", null, (b, n) => $"{b}/search?q={Uri.EscapeDataString(n)}"),
            ["dahlia"] = ("https://dahlia-av.com", null, (b, n) => $"{b}/works/list/?q={Uri.EscapeDataString(n)}"),
            ["dmm"] = ("https://www.dmm.co.jp", "age_check_done=1", (b, n) => $"{b}/search/=/searchstr={Uri.EscapeDataString(n)}/"),
            ["faleno"] = ("https://falenogroup.com", null, (b, n) => $"{b}/top/?s={Uri.EscapeDataString(n)}"),
            ["fantastica"] = ("https://fantastica-vr.com", null, (b, n) => $"{b}/works?q={Uri.EscapeDataString(n)}"),
            ["fc2"] = ("https://adult.contents.fc2.com", "wmode=1; contents_tag=1", (b, n) => $"{b}/article/{Uri.EscapeDataString(n)}/"),
            ["fc2hub"] = ("https://fc2hub.com", null, (b, n) => $"{b}/search?kw={Uri.EscapeDataString(n)}"),
            ["freejavbt"] = ("https://freejavbt.com", null, (b, n) => $"{b}/zh/{Uri.EscapeDataString(n)}"),
            ["getchudl"] = ("https://dl.getchu.com", null, (b, n) => $"{b}/index.php?action=search&search_keyword={Uri.EscapeDataString(n)}"),
            ["iqqtv"] = ("https://iqqtv.cloud", null, (b, n) => $"{b}/player.php?id={Uri.EscapeDataString(n)}"),
            ["jav321"] = ("https://www.jav321.com", null, (b, n) => $"{b}/video/{Uri.EscapeDataString(n.ToLowerInvariant())}"),
            ["javbus"] = ("https://www.javbus.com", "existmag=mag; dv=1", (b, n) => $"{b}/{Uri.EscapeDataString(n)}"),
            ["javday"] = ("https://javday.tv", null, (b, n) => $"{b}/videos/{Uri.EscapeDataString(n)}"),
            ["javdb"] = ("https://javdb.com", "over18=1; locale=zh; theme=auto", (b, n) => $"{b}/search?q={Uri.EscapeDataString(n)}&f=all"),
            ["javlibrary"] = ("https://www.javlibrary.com", "over18=18", (b, n) => $"{b}/cn/vl_searchbyid.php?keyword={Uri.EscapeDataString(n)}"),
            ["lulubar"] = ("https://lulubar.co", null, (b, n) => $"{b}/search?q={Uri.EscapeDataString(n)}"),
            ["mmtv"] = ("https://mmtv.tv", null, (b, n) => $"{b}/zh/search/{Uri.EscapeDataString(n)}")
        };

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.av",
        Name = "AV Multi-Source Scraper",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "AV 多源元数据刮削器" },
        Description = "Aggregated 20-site AV/JAV product code metadata enhancer and per-source diagnostic tester.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "聚合 20 个数据源的番号元数据增强与单源连通性诊断插件。" },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = typeof(AvPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1007,
            EnhancerId = 8,
            LegacyOptionsJsonKey = "AvSource"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddEnhancer(this)
            .AddActionHandler(this);
    }

    public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets { get; } =
    [
        new("number", "Product Code"),
        new("title", "Title"),
        new("originalTitle", "Original Title"),
        new("actor", "Actors", IsMultiple: true),
        new("tag", "Tags", IsMultiple: true),
        new("release", "Release Date"),
        new("studio", "Studio"),
        new("publisher", "Publisher"),
        new("series", "Series"),
        new("director", "Director"),
        new("runtime", "Runtime"),
        new("introduction", "Outline"),
        new("cover", "Cover", IsMultiple: true),
        new("poster", "Poster", IsMultiple: true)
    ];

    public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
    {
        var code = NormalizeProductCode(request.ExternalId ?? request.KeywordOrPath);
        if (string.IsNullOrWhiteSpace(code))
        {
            return new PluginEnhanceResult(null, []);
        }

        var configs = await LoadResolvedSourcesAsync(ct);
        foreach (var source in configs.Where(c => c.Enabled))
        {
            try
            {
                var scraped = await ProbeSourceAsync(source.Id, source.ResolvedBaseUrl, source.Cookie, code, ct);
                if (scraped != null)
                {
                    var fields = new List<PluginEnhancedFieldValue>();
                    ExternalPluginHttpHelper.AddField(fields, "number", code);
                    ExternalPluginHttpHelper.AddField(fields, "title", scraped.Value.Title);
                    if (!string.IsNullOrWhiteSpace(scraped.Value.CoverUrl))
                    {
                        ExternalPluginHttpHelper.AddField(fields, "cover", new[] { scraped.Value.CoverUrl });
                    }

                    if (!string.IsNullOrWhiteSpace(scraped.Value.Description))
                    {
                        ExternalPluginHttpHelper.AddField(fields, "introduction", scraped.Value.Description);
                    }

                    return new PluginEnhanceResult(code, fields);
                }
            }
            catch
            {
                // Continue probing the next enabled AV metadata source.
            }
        }

        return new PluginEnhanceResult(null, []);
    }

    public async Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default)
    {
        var configs = await LoadResolvedSourcesAsync(ct);
        var byId = configs.ToDictionary(c => c.Id, StringComparer.OrdinalIgnoreCase);

        if (string.Equals(actionName, "sources", StringComparison.OrdinalIgnoreCase))
        {
            var list = configs.Select(c => new
            {
                id = c.Id,
                defaultBaseUrl = c.DefaultBaseUrl,
                resolvedBaseUrl = c.ResolvedBaseUrl,
                enabled = c.Enabled
            }).ToList();

            return ExternalPluginHttpHelper.ToJsonElement(list);
        }

        if (string.Equals(actionName, "test", StringComparison.OrdinalIgnoreCase))
        {
            var number = payload.ValueKind == JsonValueKind.Object &&
                         payload.TryGetProperty("number", out var nEl) &&
                         nEl.ValueKind == JsonValueKind.String
                ? NormalizeProductCode(nEl.GetString())
                : null;
            if (string.IsNullOrWhiteSpace(number))
            {
                return ExternalPluginHttpHelper.ToJsonElement(Array.Empty<object>());
            }

            var targetSources = payload.TryGetProperty("sources", out var sEl) && sEl.ValueKind == JsonValueKind.Array
                ? sEl.EnumerateArray()
                    .Where(x => x.ValueKind == JsonValueKind.String)
                    .Select(x => x.GetString()!)
                    .Where(byId.ContainsKey)
                    .ToList()
                : configs.Select(c => c.Id).ToList();

            var results = new List<object>();
            foreach (var sourceId in targetSources)
            {
                var cfg = byId[sourceId];
                var sw = Stopwatch.StartNew();
                try
                {
                    var detail = await ProbeSourceAsync(cfg.Id, cfg.ResolvedBaseUrl, cfg.Cookie, number, ct);
                    sw.Stop();
                    results.Add(new
                    {
                        source = cfg.Id,
                        title = detail?.Title,
                        number = detail != null ? number : null,
                        durationMs = sw.ElapsedMilliseconds
                    });
                }
                catch (Exception ex)
                {
                    sw.Stop();
                    results.Add(new { source = cfg.Id, error = ex.Message, durationMs = sw.ElapsedMilliseconds });
                }
            }

            return ExternalPluginHttpHelper.ToJsonElement(results);
        }

        throw new NotSupportedException($"Unsupported AV plugin action '{actionName}'.");
    }

    private static string? NormalizeProductCode(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return null;
        }

        var m = ProductCodeRegex.Match(raw);
        return m.Success
            ? $"{m.Groups["prefix"].Value.ToUpperInvariant()}-{m.Groups["num"].Value}"
            : raw.Trim().ToUpperInvariant();
    }

    private async Task<List<(string Id, string DefaultBaseUrl, string ResolvedBaseUrl, string? Cookie, bool Enabled)>> LoadResolvedSourcesAsync(
        CancellationToken ct)
    {
        JsonDocument? doc = _context != null ? await _context.ReadOptionsJsonAsync(ct) : null;
        using (doc)
        {
            var overrides = doc?.RootElement.ValueKind == JsonValueKind.Object &&
                            doc.RootElement.TryGetProperty("sources", out var sEl) &&
                            sEl.ValueKind == JsonValueKind.Object
                ? sEl
                : default;

            var list = new List<(string, string, string, string?, bool)>(SourceCatalog.Count);
            foreach (var key in SourceCatalog.Keys.OrderBy(k => k, StringComparer.OrdinalIgnoreCase))
            {
                var (defaultBaseUrl, defaultCookie, _) = SourceCatalog[key];
                var resolvedBaseUrl = defaultBaseUrl;
                var cookie = defaultCookie;
                var enabled = true;

                if (overrides.ValueKind == JsonValueKind.Object &&
                    overrides.TryGetProperty(key, out var ov) &&
                    ov.ValueKind == JsonValueKind.Object)
                {
                    if (ov.TryGetProperty("baseUrl", out var bEl) && bEl.ValueKind == JsonValueKind.String &&
                        !string.IsNullOrWhiteSpace(bEl.GetString()))
                    {
                        resolvedBaseUrl = bEl.GetString()!.TrimEnd('/');
                    }

                    if (ov.TryGetProperty("cookie", out var cEl) && cEl.ValueKind == JsonValueKind.String &&
                        !string.IsNullOrWhiteSpace(cEl.GetString()))
                    {
                        cookie = cEl.GetString();
                    }

                    if (ov.TryGetProperty("enabled", out var eEl) &&
                        eEl.ValueKind is JsonValueKind.True or JsonValueKind.False)
                    {
                        enabled = eEl.GetBoolean();
                    }
                }

                list.Add((key, defaultBaseUrl, resolvedBaseUrl, cookie, enabled));
            }

            return list;
        }
    }

    private async Task<(string Title, string? CoverUrl, string? Description)?> ProbeSourceAsync(
        string sourceId,
        string baseUrl,
        string? cookie,
        string productCode,
        CancellationToken ct)
    {
        if (!SourceCatalog.TryGetValue(sourceId, out var spec))
        {
            return null;
        }

        var targetUrl = spec.BuildSearchOrDetailUrl(baseUrl.TrimEnd('/'), productCode);
        using var client = ExternalPluginHttpHelper.CreateClient(_context, useProxy: true, cookie: cookie, referer: baseUrl);
        using var rsp = await client.GetAsync(targetUrl, ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return null;
        }

        var html = await rsp.Content.ReadAsStringAsync(ct);
        var ogTitle = ExternalPluginHttpHelper.ExtractMetaContent(html, "og:title")
                      ?? ExternalPluginHttpHelper.ExtractHtmlTitle(html);
        if (string.IsNullOrWhiteSpace(ogTitle))
        {
            return null;
        }

        var ogImage = ExternalPluginHttpHelper.ExtractMetaContent(html, "og:image");
        var ogDesc = ExternalPluginHttpHelper.ExtractMetaContent(html, "og:description")
                     ?? ExternalPluginHttpHelper.ExtractMetaContent(html, "description");
        return (ogTitle, ogImage, ogDesc);
    }
}
