using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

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
        Version = "2.5.1",
        EntryFile = typeof(SoulPlusPlugin).Assembly.GetName().Name + ".dll",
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

    public IReadOnlyList<string> AllowedPageOrigins => ["https://www.north-plus.net"];

    public Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default) =>
        Task.FromResult<PluginUserscriptContribution?>(new PluginUserscriptContribution(
            MatchPatterns:
            [
                "https://www.north-plus.net/*",
                "https://www.south-plus.net/*",
                "https://www.soul-plus.net/*"
            ],
            ConnectHosts: ["www.north-plus.net", "www.south-plus.net", "www.soul-plus.net"],
            ModuleJavaScript: UserscriptSource.Value));
}
