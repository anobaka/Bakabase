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
        new("creator", "Creator Posts") { TaskType = 1 },
        new("following", "Following Feed") { TaskType = 2 },
        new("singlePost", "Single Post URL") { TaskType = 3 }
    ];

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
        Version = "2.5.1",
        EntryFile = entryType.Assembly.GetName().Name + ".dll",
        EntryType = entryType.FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = thirdPartySlot,
            LegacyOptionsJsonKey = legacyOptionsKey
        }
    };
}
