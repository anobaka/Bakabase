using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;
using Bakabase.Modules.ThirdParty.ThirdParties.Bangumi;
using Bakabase.Modules.ThirdParty.ThirdParties.Vndb;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Bootstrap.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.ThirdParty;

internal static class LegacyCookieValidationHelper
{
    public static async Task<PluginCookieValidationResult> ValidateAsync(
        IServiceProvider services,
        CookieValidatorTarget target,
        string cookie)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        var validator = services.GetServices<ICookieValidator>().FirstOrDefault(v => v.Target == target);
        if (validator == null)
        {
            return new PluginCookieValidationResult(true);
        }

        var res = await validator.Validate(cookie);
        return res.Code == (int)ResponseCode.Success
            ? new PluginCookieValidationResult(true, res.Message)
            : new PluginCookieValidationResult(false, ErrorMessage: res.Message ?? "Cookie validation failed.");
    }

    public static PluginFormSchema CreateCookieSchema(string title, string loginUrl) => new()
    {
        Title = title,
        Fields =
        [
            new PluginFormFieldSchema
            {
                Key = "cookie",
                Label = "Session Cookie",
                Kind = PluginSchemaFieldKind.CookieCapture,
                CookieCaptureUrl = loginUrl,
                Required = true
            }
        ]
    };

    public static async Task<IReadOnlyList<PluginSubscriptionItem>> PollExistingProviderAsync(
        IServiceProvider services,
        string kind,
        JsonElement target,
        CancellationToken ct)
    {
        var provider = services.GetServices<ISubscriptionProvider>()
            .FirstOrDefault(p => string.Equals(p.Kind, kind, StringComparison.OrdinalIgnoreCase));
        if (provider == null)
        {
            return [];
        }

        var record = new SubscriptionRecord
        {
            Id = 0,
            Kind = kind,
            DisplayName = kind,
            TargetJson = target.GetRawText()
        };
        var items = await provider.FetchAllItemsAsync(record, ct);
        return items.Select(i => new PluginSubscriptionItem(
            i.SourceKey,
            i.Title ?? i.SourceKey,
            i.Url,
            i.CoverUrls)).ToList();
    }
}

public sealed class BangumiPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginEnhancerContributor,
    IPluginSubscriptionContributor
{
    private static readonly Regex SubjectUrlRegex =
        new(@"(?:bgm\.tv|bangumi\.tv|chii\.in)/subject/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.bangumi",
        Name = "Bangumi",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "Bangumi 番组计划" },
        Description = "Anime, game, book, and music subject metadata enhancer and relation subscription provider.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "Bangumi 动画、游戏、书籍与音乐条目元数据增强与关联条目订阅插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1002,
            EnhancerId = 3,
            ThirdPartyId = 4,
            LegacyOptionsJsonKey = "Bangumi"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddEnhancer(this)
            .AddSubscription(this);

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://bgm.tv/login";
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema("Bangumi Settings", "https://bgm.tv/login");

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.Bangumi, cookie);

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<BangumiClient>();
        if (client == null) return null;
        var detail = await client.ParseDetail($"https://bgm.tv/subject/{sourceKey}");
        return detail == null
            ? null
            : new PluginExternalIdentityDetail(
                sourceKey,
                detail.Name ?? sourceKey,
                string.IsNullOrWhiteSpace(detail.CoverUrl) ? null : [detail.CoverUrl]);
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        var m = SubjectUrlRegex.Match(url.AbsoluteUri);
        if (m.Success)
        {
            sourceKey = m.Groups["id"].Value;
            return true;
        }

        sourceKey = string.Empty;
        return false;
    }

    public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets { get; } =
    [
        new("name", "Name"),
        new("tags", "Tags", IsMultiple: true),
        new("introduction", "Introduction"),
        new("rating", "Rating"),
        new("cover", "Cover", IsMultiple: true)
    ];

    public async Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<BangumiClient>();
        if (client == null || string.IsNullOrWhiteSpace(request.ExternalId))
        {
            return new PluginEnhanceResult(null, []);
        }

        var detail = await client.ParseDetail($"https://bgm.tv/subject/{request.ExternalId}");
        if (detail == null) return new PluginEnhanceResult(null, []);

        var values = new List<PluginEnhancedFieldValue>();
        if (!string.IsNullOrWhiteSpace(detail.Name))
        {
            using var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.Name));
            values.Add(new PluginEnhancedFieldValue("name", d.RootElement.Clone()));
        }

        if (!string.IsNullOrWhiteSpace(detail.Introduction))
        {
            using var d = JsonDocument.Parse(JsonSerializer.Serialize(detail.Introduction));
            values.Add(new PluginEnhancedFieldValue("introduction", d.RootElement.Clone()));
        }

        if (!string.IsNullOrWhiteSpace(detail.CoverUrl))
        {
            using var d = JsonDocument.Parse(JsonSerializer.Serialize(new[] { detail.CoverUrl }));
            values.Add(new PluginEnhancedFieldValue("cover", d.RootElement.Clone()));
        }

        return new PluginEnhanceResult(request.ExternalId, values);
    }

    public string Kind => "bangumi.subjectRelations";
    public string Label => "Bangumi Subject Relations";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<(bool, string?)>((target.ValueKind == JsonValueKind.Object, null));

    public Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.PollExistingProviderAsync(services, Kind, target, ct);
}

public sealed class VndbPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginIdentityLookupContributor
{
    private static readonly Regex VndbUrlRegex =
        new(@"vndb\.org/(?<id>v\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.vndb",
        Name = "VNDB",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "VNDB 视觉小说数据库" },
        Description = "Visual Novel Database (VNDB) identity resolver and series/developer release subscriptions.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "VNDB 视觉小说身份解析与系列/开发商新作订阅插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 13
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddIdentityLookup(this)
            .AddSubscription(new DelegatedSubscriptionContributor(services, "vndb.series", "VNDB Series"))
            .AddSubscription(new DelegatedSubscriptionContributor(services, "vndb.developer", "VNDB Developer"));

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        await using var scope = services.CreateAsyncScope();
        var client = scope.ServiceProvider.GetService<VndbClient>();
        if (client == null) return null;
        var vn = await client.GetAsync(sourceKey, ct);
        return vn == null
            ? null
            : new PluginExternalIdentityDetail(
                sourceKey,
                vn.DisplayName,
                vn.Image?.Url is { } cover ? [cover] : null);
    }

    public bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        var m = VndbUrlRegex.Match(url.AbsoluteUri);
        if (m.Success)
        {
            sourceKey = m.Groups["id"].Value.ToLowerInvariant();
            return true;
        }

        sourceKey = string.Empty;
        return false;
    }
}

internal sealed class DelegatedSubscriptionContributor(
    IServiceProvider services,
    string kind,
    string label,
    PluginFormSchema? targetSchema = null) : IPluginSubscriptionContributor
{
    public string Kind => kind;
    public string Label => label;
    public PluginFormSchema? TargetSchema => targetSchema;

    public async Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default)
    {
        var provider = services.GetServices<ISubscriptionProvider>()
            .FirstOrDefault(p => string.Equals(p.Kind, kind, StringComparison.OrdinalIgnoreCase));
        if (provider == null)
        {
            return (target.ValueKind == JsonValueKind.Object, null);
        }

        var res = await provider.ValidateTargetAsync(target.GetRawText(), ct);
        return (res.IsValid, res.Error);
    }

    public Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.PollExistingProviderAsync(services, kind, target, ct);
}

public sealed class BilibiliPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginDownloaderContributor
{
    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.bilibili",
        Name = "Bilibili",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "哔哩哔哩 (Bilibili)" },
        Description = "Bilibili favorites downloader with DASH video/audio stream muxing.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "哔哩哔哩收藏夹视频下载与音视频流自动混流插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 1,
            LegacyOptionsJsonKey = "Bilibili"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddDownloader(this);

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://passport.bilibili.com/login";
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema("Bilibili Settings", "https://passport.bilibili.com/login");

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.BiliBili, cookie);

    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
    [
        new("favorites", "Favorites Folder", new PluginFormSchema
        {
            Fields =
            [
                new PluginFormFieldSchema { Key = "fid", Label = "Favorites Folder ID", Kind = PluginSchemaFieldKind.RemoteSelect, Required = true }
            ]
        })
    ];

    public Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind,
        JsonElement input,
        CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PluginDownloadIntentItem>>([]);
}

public sealed class PixivPlugin(IServiceProvider services) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginDownloaderContributor
{
    private static readonly Regex ArtworkRegex =
        new(@"pixiv\.net/(?:[a-z]{2}/)?artworks/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.pixiv",
        Name = "Pixiv",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "Pixiv" },
        Description = "Pixiv illustration/ugoira downloader, following feed subscription, and artwork identity lookup.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "Pixiv 插画/动图下载、关注画师新作订阅与作品身份解析插件。" },
        Version = "2.5.0",
        LegacyBindings = new PluginLegacyBindings
        {
            ResourceSource = 7,
            ThirdPartyId = 3,
            LegacyOptionsJsonKey = "Pixiv"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddDownloader(this)
            .AddSubscription(new DelegatedSubscriptionContributor(services, "pixiv.followLatest", "Pixiv Following Latest"));

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://accounts.pixiv.net/login";
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema("Pixiv Settings", "https://accounts.pixiv.net/login");

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, CookieValidatorTarget.Pixiv, cookie);

    public Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default) =>
        Task.FromResult<PluginExternalIdentityDetail?>(new PluginExternalIdentityDetail(sourceKey, $"Pixiv #{sourceKey}"));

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
        new("search", "Keyword / Tag Search"),
        new("ranking", "Daily / Weekly Ranking"),
        new("following", "Followed Artists")
    ];

    public Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind,
        JsonElement input,
        CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PluginDownloadIntentItem>>([]);
}
