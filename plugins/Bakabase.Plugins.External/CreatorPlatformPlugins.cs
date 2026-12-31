using System.Text.Json;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

/// <summary>
/// Shared zero-host-dependency base for creator-subscription platforms
/// (PIXIV FANBOX, Fantia, Ci-en, Patreon). Each platform exports its own concrete
/// parameterless <see cref="IBakabasePlugin"/> type for <c>PluginLoadContext</c> instantiation.
/// </summary>
public abstract class CreatorPlatformPluginBase :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginDownloaderContributor
{
    private IPluginHostContext? _context;

    protected abstract string DisplayName { get; }
    protected abstract string LoginUrl { get; }
    protected abstract string ValidationProbeUrl { get; }
    protected virtual string? ProbeOrigin => null;

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddDownloader(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => LoginUrl;
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema($"{DisplayName} Settings", LoginUrl);

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context,
                SupportsProxy,
                cookie,
                referer: LoginUrl,
                origin: ProbeOrigin);
            using var rsp = await client.GetAsync(ValidationProbeUrl, ct);
            return rsp.IsSuccessStatusCode
                ? new PluginCookieValidationResult(true)
                : new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
    [
        new("creator", "Creator Posts"),
        new("following", "Following Feed"),
        new("singlePost", "Single Post URL")
    ];

    public Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind,
        JsonElement input,
        CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<PluginDownloadIntentItem>>([]);

    protected static PluginManifest BuildCreatorManifest(
        string id,
        string name,
        string zhName,
        int thirdPartySlot,
        string legacyOptionsKey,
        Type entryType) => new()
    {
        Id = id,
        Name = name,
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = zhName },
        Description = $"{name} creator post attachment downloader (creator archive, following feed, and single post).",
        LocalizedDescriptions = new Dictionary<string, string>
        {
            ["zh-CN"] = $"{zhName} 创作者投稿与附件批量下载插件（支持指定创作者、关注列表与单篇投稿）。"
        },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = entryType.FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = thirdPartySlot,
            LegacyOptionsJsonKey = legacyOptionsKey
        }
    };
}

public sealed class FanboxPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "PIXIV FANBOX";
    protected override string LoginUrl => "https://www.fanbox.cc/";
    protected override string ValidationProbeUrl => "https://api.fanbox.cc/plan.listCreator?userId=official";
    protected override string? ProbeOrigin => "https://www.fanbox.cc";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.fanbox", "PIXIV FANBOX", "PIXIV FANBOX", 7, "Fanbox", typeof(FanboxPlugin));
}

public sealed class FantiaPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Fantia";
    protected override string LoginUrl => "https://fantia.jp/sessions/signin";
    protected override string ValidationProbeUrl => "https://fantia.jp/api/v1/me";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.fantia", "Fantia", "Fantia", 8, "Fantia", typeof(FantiaPlugin));
}

public sealed class CienPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Ci-en";
    protected override string LoginUrl => "https://ci-en.dlsite.com/";
    protected override string ValidationProbeUrl => "https://ci-en.dlsite.com/mypage";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.cien", "Ci-en", "Ci-en", 9, "Cien", typeof(CienPlugin));
}

public sealed class PatreonPlugin : CreatorPlatformPluginBase
{
    protected override string DisplayName => "Patreon";
    protected override string LoginUrl => "https://www.patreon.com/login";
    protected override string ValidationProbeUrl => "https://www.patreon.com/api/current_user";

    public static PluginManifest CreateManifest() =>
        BuildCreatorManifest("bakabase.patreon", "Patreon", "Patreon", 10, "Patreon", typeof(PatreonPlugin));
}
