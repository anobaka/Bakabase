using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.ThirdParties.Av;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.Modules.ThirdParty.ThirdParties.SoulPlus;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.ThirdParty;

public sealed class DLsitePlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginEnhancerContributor,
    IPluginPlatformContributor
{
    private static readonly Regex WorkIdRegex =
        new(@"\b(?<id>(?:RJ|BJ|VJ)\d{6,8})\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.dlsite",
        Name = "DLsite",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "DLsite" },
        Description = "DLsite purchased library synchronization, work metadata enhancer, archive extraction, and circle subscriptions.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "DLsite 已购作品库同步、作品元数据增强、分卷下载解压与社团新作订阅插件。" },
        Version = "2.5.0",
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

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddEnhancer(this)
            .AddPlatform(this)
            .AddSubscription(new DelegatedSubscriptionContributor(services, "dlsite.circle", "DLsite Circle"))
            .AddSubscription(new DelegatedSubscriptionContributor(services, "dlsite.purchases", "DLsite Purchased Works"));

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://login.dlsite.com/login";
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema("DLsite Accounts", "https://login.dlsite.com/login");

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.DLsite, cookie);

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<DLsiteClient>();
        if (client == null) return null;
        var detail = await client.ParseWorkDetailById(sourceKey, ct);
        return detail == null
            ? null
            : new PluginExternalIdentityDetail(sourceKey, detail.Name ?? sourceKey, detail.CoverUrls);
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

        if (string.IsNullOrWhiteSpace(workId)) return new PluginEnhanceResult(null, []);

        var detail = await LookupIdentityAsync(workId, ct);
        if (detail == null) return new PluginEnhanceResult(null, []);

        var values = new List<PluginEnhancedFieldValue>();
        using (var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.Title)))
        {
            values.Add(new PluginEnhancedFieldValue("name", d.RootElement.Clone()));
        }

        if (detail.CoverUrls is { Count: > 0 })
        {
            using var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.CoverUrls));
            values.Add(new PluginEnhancedFieldValue("cover", d.RootElement.Clone()));
        }

        return new PluginEnhanceResult(workId, values);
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
        await using var scope = services.CreateAsyncScope();
        var workService = scope.ServiceProvider.GetService<IDLsiteWorkService>();
        if (workService == null) return [];

        await workService.SyncFromApi(ct: ct);
        var works = await workService.GetAll();
        var items = new List<PluginPlatformHoldingItem>(works.Count);

        foreach (var w in works)
        {
            using var attrDoc = JsonDocument.Parse(JsonSerializer.Serialize(new
            {
                salesDate = w.SalesDate,
                isPurchased = w.IsPurchased,
                useLocaleEmulator = w.UseLocaleEmulator
            }));

            items.Add(new PluginPlatformHoldingItem(
                SourceKey: w.WorkId,
                Title: w.Title ?? w.WorkId,
                AccountKey: w.Account,
                Subtitle: w.Circle,
                Category: w.WorkType,
                LocalPath: w.IsDownloaded ? w.LocalPath : null,
                CoverUrls: string.IsNullOrWhiteSpace(w.CoverUrl) ? null : [w.CoverUrl],
                PurchasedAtUtc: w.PurchasedAt.HasValue
                    ? DateTime.SpecifyKind(w.PurchasedAt.Value, DateTimeKind.Utc)
                    : null,
                Attributes: attrDoc.RootElement.Clone()));
        }

        return items;
    }

    public async Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var workService = scope.ServiceProvider.GetService<IDLsiteWorkService>();
        if (workService == null) return null;
        var work = await workService.GetByWorkId(sourceKey);
        return work is { IsDownloaded: true } && !string.IsNullOrWhiteSpace(work.LocalPath) &&
               (Directory.Exists(work.LocalPath) || File.Exists(work.LocalPath))
            ? work.LocalPath
            : null;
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

        await using var scope = services.CreateAsyncScope();
        var workService = scope.ServiceProvider.GetService<IDLsiteWorkService>();
        if (workService == null)
        {
            return PluginFetchHandoff.Refuse("DLsite work service is not registered.");
        }

        await workService.DownloadWork(sourceKey, ct: ct);
        await workService.ExtractWork(sourceKey, ct: ct);
        var downloaded = await DetectLocalPathAsync(sourceKey, ct);
        return !string.IsNullOrWhiteSpace(downloaded)
            ? PluginFetchHandoff.FromLocalDirectory(downloaded)
            : PluginFetchHandoff.Refuse($"DLsite work '{sourceKey}' download completed without a resolved local path.");
    }

    public async Task<JsonElement?> ExecuteHoldingActionAsync(
        string sourceKey,
        string actionId,
        JsonElement? payload,
        CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var workService = scope.ServiceProvider.GetRequiredService<IDLsiteWorkService>();

        switch (actionId.ToLowerInvariant())
        {
            case "launch":
                await workService.LaunchWork(sourceKey, ct);
                break;
            case "download":
                await workService.DownloadWork(sourceKey, ct: ct);
                await workService.ExtractWork(sourceKey, ct: ct);
                break;
            default:
                throw new NotSupportedException($"Unsupported DLsite holding action '{actionId}'.");
        }

        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(new { workId = sourceKey, action = actionId, ok = true }));
        return doc.RootElement.Clone();
    }
}

public sealed class ExHentaiPlugin(IServiceProvider services) :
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

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.exhentai",
        Name = "ExHentai",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "ExHentai" },
        Description = "ExHentai gallery enhancer, favorites holdings, torrent/archive acquisition, downloader, subscriptions, workflows, and userscript.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "ExHentai 画廊元数据增强、收藏库同步、种子/归档获取、下载器、订阅、工作流与油猴脚本集成插件。" },
        Version = "2.5.0",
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

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddEnhancer(this)
            .AddPlatform(this)
            .AddDownloader(this)
            .AddSubscription(new DelegatedSubscriptionContributor(services, "exhentai.search", "ExHentai Search"))
            .AddSubscription(new DelegatedSubscriptionContributor(services, "exhentai.gallery", "ExHentai Gallery Updates"))
            .AddSubscription(new DelegatedSubscriptionContributor(services, "exhentai.favorites", "ExHentai Favorites"))
            .AddWorkflow(this)
            .AddUserscript(this);

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://forums.e-hentai.org/index.php?act=Login";
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema("ExHentai Settings", "https://forums.e-hentai.org/index.php?act=Login");

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.ExHentai, cookie);

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        var parts = sourceKey.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2) return null;

        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<ExHentaiClient>();
        if (client == null) return null;
        var gallery = await client.GetGalleryMetadata($"https://exhentai.org/g/{parts[0]}/{parts[1]}/", ct);
        return gallery == null
            ? null
            : new PluginExternalIdentityDetail(
                sourceKey,
                gallery.Name ?? sourceKey,
                string.IsNullOrWhiteSpace(gallery.CoverUrl) ? null : [gallery.CoverUrl]);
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
        if (string.IsNullOrWhiteSpace(request.ExternalId))
        {
            return new PluginEnhanceResult(null, []);
        }

        var detail = await LookupIdentityAsync(request.ExternalId, ct);
        if (detail == null) return new PluginEnhanceResult(null, []);

        var values = new List<PluginEnhancedFieldValue>();
        using (var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.Title)))
        {
            values.Add(new PluginEnhancedFieldValue("name", d.RootElement.Clone()));
        }

        if (detail.CoverUrls is { Count: > 0 })
        {
            using var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.CoverUrls));
            values.Add(new PluginEnhancedFieldValue("cover", d.RootElement.Clone()));
        }

        return new PluginEnhanceResult(request.ExternalId, values);
    }

    public bool CanFetchFiles => true;

    public PluginHoldingTableSchema? HoldingTableSchema => new()
    {
        ExtraColumns = [new PluginHoldingColumnSchema("category", "Category", Sortable: true)],
        RowActions = []
    };

    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var galleryService = scope.ServiceProvider.GetService<IExHentaiGalleryService>();
        if (galleryService == null) return [];

        await galleryService.SyncFromApi(ct: ct);
        var galleries = await galleryService.GetAll();
        return galleries
            .Where(g => g.GalleryId > 0 && !string.IsNullOrWhiteSpace(g.GalleryToken))
            .Select(g => new PluginPlatformHoldingItem(
                SourceKey: $"{g.GalleryId}/{g.GalleryToken}",
                Title: g.Title ?? $"{g.GalleryId}/{g.GalleryToken}",
                AccountKey: g.Account,
                Subtitle: g.TitleJpn,
                Category: g.Category,
                LocalPath: g.IsDownloaded ? g.LocalPath : null,
                CoverUrls: string.IsNullOrWhiteSpace(g.CoverUrl) ? null : [g.CoverUrl]))
            .ToList();
    }

    public async Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default)
    {
        var parts = sourceKey.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2 || !long.TryParse(parts[0], out var galleryId)) return null;

        await using var scope = services.CreateAsyncScope();
        var galleryService = scope.ServiceProvider.GetService<IExHentaiGalleryService>();
        if (galleryService == null) return null;

        var g = await galleryService.GetByGalleryId(galleryId, parts[1]);
        return g is { IsDownloaded: true } && !string.IsNullOrWhiteSpace(g.LocalPath) &&
               (Directory.Exists(g.LocalPath) || File.Exists(g.LocalPath))
            ? g.LocalPath
            : null;
    }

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
}

public sealed class SoulPlusPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginPostParserContributor,
    IPluginUserscriptContributor
{
    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.soulplus",
        Name = "SoulPlus",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "南+ (SoulPlus)" },
        Description = "SoulPlus forum thread parser, SP-locked section detector, search subscription, and userscript integration.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "南+ 论坛帖子解析、SP 隐藏区块识别、搜索订阅与油猴脚本插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 5,
            LegacyOptionsJsonKey = "SoulPlus"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddPostParser(this)
            .AddSubscription(new DelegatedSubscriptionContributor(services, "soulplus.search", "SoulPlus Search"))
            .AddUserscript(this);

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://www.north-plus.net/login.php";

    public PluginFormSchema? ConfigurationSchema => new()
    {
        Title = "SoulPlus Settings",
        Fields =
        [
            new PluginFormFieldSchema
            {
                Key = "cookie",
                Label = "Session Cookie",
                Kind = PluginSchemaFieldKind.CookieCapture,
                CookieCaptureUrl = "https://www.north-plus.net/login.php",
                Required = true
            },
            new PluginFormFieldSchema
            {
                Key = "autoBuyThreshold",
                Label = "Auto-Purchase SP Threshold",
                Kind = PluginSchemaFieldKind.Number,
                DefaultValueJson = "10"
            }
        ]
    };

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.SoulPlus, cookie);

    public int Priority => 10;

    public bool CanHandleUrl(Uri url) => SoulPlusPostParser.IsSupportedUrl(url.AbsoluteUri);

    public async Task<PluginParsedPost> FetchPostAsync(Uri url, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetRequiredService<SoulPlusClient>();
        var post = await client.GetPostAsync(url.AbsoluteUri, ct);
        return new PluginParsedPost(
            ExternalId: url.AbsoluteUri,
            Title: post.Title ?? url.AbsoluteUri,
            BodyText: post.Html ?? string.Empty,
            ExtractedLinks: []);
    }

    public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
        Task.FromResult<PluginUserscriptContribution?>(new PluginUserscriptContribution(
            MatchPatterns: ["https://www.north-plus.net/*", "https://www.south-plus.net/*", "https://www.soul-plus.net/*"],
            ConnectHosts: ["www.north-plus.net", "www.south-plus.net", "www.soul-plus.net"],
            ModuleJavaScript: string.Empty));
}

public sealed class AvPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginEnhancerContributor,
    IPluginActionHandler
{
    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.av",
        Name = "AV Multi-Source Scraper",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "AV 多源元数据刮削器" },
        Description = "Aggregated 20-site AV/JAV product code metadata enhancer and per-source diagnostic tester.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "聚合 20 个数据源的番号元数据增强与单源连通性诊断插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1007,
            EnhancerId = 8,
            LegacyOptionsJsonKey = "AvSource"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddEnhancer(this)
            .AddActionHandler(this);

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
        if (string.IsNullOrWhiteSpace(request.KeywordOrPath))
        {
            return new PluginEnhanceResult(null, []);
        }

        await using var scope = services.CreateAsyncScope();
        var optionsProvider = scope.ServiceProvider.GetService<IAvSourceOptionsProvider>();
        var clients = scope.ServiceProvider.GetServices<IAvClient>().ToList();
        foreach (var client in clients)
        {
            if (optionsProvider != null && !optionsProvider.Resolve(client.SourceId).Enabled)
            {
                continue;
            }

            var detail = await client.SearchAndParseVideo(request.KeywordOrPath);
            if (detail != null)
            {
                var fields = new List<PluginEnhancedFieldValue>();
                if (!string.IsNullOrWhiteSpace(detail.Title))
                {
                    using var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.Title));
                    fields.Add(new PluginEnhancedFieldValue("title", d.RootElement.Clone()));
                }

                if (!string.IsNullOrWhiteSpace(detail.CoverUrl))
                {
                    using var d = JsonDocument.Parse(JsonSerializer.Serialize(new[] { detail.CoverUrl }));
                    fields.Add(new PluginEnhancedFieldValue("cover", d.RootElement.Clone()));
                }

                return new PluginEnhanceResult(detail.Number ?? request.KeywordOrPath, fields);
            }
        }

        return new PluginEnhanceResult(null, []);
    }

    public async Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var optionsProvider = scope.ServiceProvider.GetRequiredService<IAvSourceOptionsProvider>();
        var clients = scope.ServiceProvider.GetServices<IAvClient>().ToDictionary(c => c.SourceId, c => c);

        if (string.Equals(actionName, "sources", StringComparison.OrdinalIgnoreCase))
        {
            var list = clients.Keys.OrderBy(k => k).Select(k =>
            {
                var resolved = optionsProvider.Resolve(k);
                AvSourceDefaults.DefaultBaseUrls.TryGetValue(k, out var defaultUrl);
                return new
                {
                    id = k,
                    defaultBaseUrl = defaultUrl,
                    resolvedBaseUrl = resolved.BaseUrl,
                    enabled = resolved.Enabled
                };
            }).ToList();

            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(list));
            return doc.RootElement.Clone();
        }

        if (string.Equals(actionName, "test", StringComparison.OrdinalIgnoreCase))
        {
            var number = payload.TryGetProperty("number", out var nEl) && nEl.ValueKind == JsonValueKind.String
                ? nEl.GetString()
                : null;
            if (string.IsNullOrWhiteSpace(number))
            {
                using var emptyDoc = JsonDocument.Parse("[]");
                return emptyDoc.RootElement.Clone();
            }

            var targetSources = payload.TryGetProperty("sources", out var sEl) && sEl.ValueKind == JsonValueKind.Array
                ? sEl.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!)
                    .Where(clients.ContainsKey).ToList()
                : clients.Keys.OrderBy(k => k).ToList();

            var results = new List<object>();
            foreach (var source in targetSources)
            {
                var sw = Stopwatch.StartNew();
                try
                {
                    var detail = await clients[source].SearchAndParseVideo(number);
                    sw.Stop();
                    results.Add(new { source, title = detail?.Title, number = detail?.Number, durationMs = sw.ElapsedMilliseconds });
                }
                catch (Exception ex)
                {
                    sw.Stop();
                    results.Add(new { source, error = ex.Message, durationMs = sw.ElapsedMilliseconds });
                }
            }

            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(results));
            return doc.RootElement.Clone();
        }

        throw new NotSupportedException($"Unsupported AV plugin action '{actionName}'.");
    }
}
