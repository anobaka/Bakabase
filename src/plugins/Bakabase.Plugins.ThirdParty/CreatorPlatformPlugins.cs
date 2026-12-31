using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.ThirdParty;

/// <summary>
/// Parameterized <see cref="IBakabasePlugin"/> implementation for creator-subscription platforms
/// (Fanbox, Fantia, Ci-en, Patreon) sharing the Creator / Following / SinglePost downloader contract.
/// </summary>
public sealed class CreatorPlatformPlugin(
    IServiceProvider services,
    PluginManifest manifest,
    CookieValidatorTarget validatorTarget,
    string loginUrl) :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginDownloaderContributor
{
    public static (PluginManifest Manifest, Func<IServiceProvider, IBakabasePlugin> Factory) CreateFanbox() =>
        Create(
            id: "bakabase.fanbox",
            name: "PIXIV FANBOX",
            zhName: "PIXIV FANBOX",
            thirdPartySlot: 7,
            legacyOptionsKey: "Fanbox",
            target: CookieValidatorTarget.Fanbox,
            loginUrl: "https://www.fanbox.cc/");

    public static (PluginManifest Manifest, Func<IServiceProvider, IBakabasePlugin> Factory) CreateFantia() =>
        Create(
            id: "bakabase.fantia",
            name: "Fantia",
            zhName: "Fantia",
            thirdPartySlot: 8,
            legacyOptionsKey: "Fantia",
            target: CookieValidatorTarget.Fantia,
            loginUrl: "https://fantia.jp/sessions/signin");

    public static (PluginManifest Manifest, Func<IServiceProvider, IBakabasePlugin> Factory) CreateCien() =>
        Create(
            id: "bakabase.cien",
            name: "Ci-en",
            zhName: "Ci-en",
            thirdPartySlot: 9,
            legacyOptionsKey: "Cien",
            target: CookieValidatorTarget.Cien,
            loginUrl: "https://ci-en.dlsite.com/");

    public static (PluginManifest Manifest, Func<IServiceProvider, IBakabasePlugin> Factory) CreatePatreon() =>
        Create(
            id: "bakabase.patreon",
            name: "Patreon",
            zhName: "Patreon",
            thirdPartySlot: 10,
            legacyOptionsKey: "Patreon",
            target: CookieValidatorTarget.Patreon,
            loginUrl: "https://www.patreon.com/login");

    private static (PluginManifest, Func<IServiceProvider, IBakabasePlugin>) Create(
        string id,
        string name,
        string zhName,
        int thirdPartySlot,
        string legacyOptionsKey,
        CookieValidatorTarget target,
        string loginUrl)
    {
        var manifest = new PluginManifest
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
            LegacyBindings = new PluginLegacyBindings
            {
                ThirdPartyId = thirdPartySlot,
                LegacyOptionsJsonKey = legacyOptionsKey
            }
        };
        return (manifest, sp => new CreatorPlatformPlugin(sp, manifest, target, loginUrl));
    }

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        builder
            .AddAuthHttp(this)
            .AddDownloader(this);

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => loginUrl;
    public PluginFormSchema? ConfigurationSchema =>
        LegacyCookieValidationHelper.CreateCookieSchema($"{manifest.Name} Settings", loginUrl);

    public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
        LegacyCookieValidationHelper.ValidateAsync(services, validatorTarget, cookie);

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
}
