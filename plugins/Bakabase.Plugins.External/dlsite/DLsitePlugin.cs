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
        Version = "2.5.1",
        EntryFile = typeof(DLsitePlugin).Assembly.GetName().Name + ".dll",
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
