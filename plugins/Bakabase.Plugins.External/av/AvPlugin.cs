using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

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
        Version = "2.5.1",
        EntryFile = typeof(AvPlugin).Assembly.GetName().Name + ".dll",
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
