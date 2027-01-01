using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class BilibiliPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginDownloaderContributor
{
    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.bilibili",
        Name = "Bilibili",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "哔哩哔哩 (Bilibili)" },
        Description = "Bilibili favorites downloader with DASH video/audio stream muxing.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "哔哩哔哩收藏夹视频下载与音视频流自动混流插件。" },
        Version = "2.5.1",
        EntryFile = typeof(BilibiliPlugin).Assembly.GetName().Name + ".dll",
        EntryType = typeof(BilibiliPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 1,
            LegacyOptionsJsonKey = "Bilibili"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddDownloader(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://passport.bilibili.com/login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema("Bilibili Settings", "https://passport.bilibili.com/login");

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://www.bilibili.com/");
            using var rsp = await client.GetAsync("https://api.bilibili.com/x/web-interface/nav", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var root = doc.RootElement;
            var code = root.TryGetProperty("code", out var codeEl) && codeEl.TryGetInt32(out var c) ? c : -1;
            if (code == 0 &&
                root.TryGetProperty("data", out var dataEl) &&
                dataEl.ValueKind == JsonValueKind.Object &&
                dataEl.TryGetProperty("mid", out var midEl) &&
                midEl.TryGetInt64(out var mid) &&
                mid > 0)
            {
                var uname = dataEl.TryGetProperty("uname", out var uEl) ? uEl.GetString() : mid.ToString();
                return new PluginCookieValidationResult(true, AccountName: uname);
            }

            var message = root.TryGetProperty("message", out var mEl) ? mEl.GetString() : "Not logged in.";
            return new PluginCookieValidationResult(false, ErrorMessage: message);
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
    [
        new("favorites", "Favorites Folder", new PluginFormSchema
        {
            Fields =
            [
                new PluginFormFieldSchema
                {
                    Key = "fid",
                    Label = "Favorites Folder ID",
                    Kind = PluginSchemaFieldKind.RemoteSelect,
                    Required = true
                }
            ]
        }) { TaskType = 1 }
    ];
}
