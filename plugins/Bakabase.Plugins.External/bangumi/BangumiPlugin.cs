using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

public sealed class BangumiPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginEnhancerContributor,
    IPluginSubscriptionContributor
{
    private static readonly Regex SubjectUrlRegex =
        new(@"(?:bgm\.tv|bangumi\.tv|chii\.in)/subject/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.bangumi",
        Name = "Bangumi",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "Bangumi 番组计划" },
        Description = "Anime, game, book, and music subject metadata enhancer and relation subscription provider.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "Bangumi 动画、游戏、书籍与音乐条目元数据增强与关联条目订阅插件。" },
        Version = "2.5.1",
        EntryFile = typeof(BangumiPlugin).Assembly.GetName().Name + ".dll",
        EntryType = typeof(BangumiPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            PropertyValueScope = 1002,
            EnhancerId = 3,
            ThirdPartyId = 4,
            LegacyOptionsJsonKey = "Bangumi"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddEnhancer(this)
            .AddSubscription(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://bgm.tv/login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema("Bangumi Settings", "https://bgm.tv/login");

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(_context, SupportsProxy, cookie, "https://bgm.tv/");
            using var rsp = await client.GetAsync("https://bgm.tv/", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            var html = await rsp.Content.ReadAsStringAsync(ct);
            var loggedIn = html.Contains("/logout/", StringComparison.Ordinal);
            return loggedIn
                ? new PluginCookieValidationResult(true)
                : new PluginCookieValidationResult(false, ErrorMessage: "Session cookie is not logged in on bgm.tv.");
        }
        catch (Exception ex)
        {
            return new PluginCookieValidationResult(false, ErrorMessage: ex.Message);
        }
    }

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return null;
        }

        var subject = await FetchSubjectAsync(sourceKey.Trim(), ct);
        if (subject == null)
        {
            return null;
        }

        return new PluginExternalIdentityDetail(
            sourceKey.Trim(),
            subject.Value.Title,
            string.IsNullOrWhiteSpace(subject.Value.CoverUrl) ? null : [subject.Value.CoverUrl]);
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
        var subjectId = request.ExternalId;
        if (string.IsNullOrWhiteSpace(subjectId) && !string.IsNullOrWhiteSpace(request.KeywordOrPath))
        {
            var m = SubjectUrlRegex.Match(request.KeywordOrPath);
            subjectId = m.Success
                ? m.Groups["id"].Value
                : await SearchFirstSubjectIdAsync(request.KeywordOrPath, ct);
        }

        if (string.IsNullOrWhiteSpace(subjectId))
        {
            return new PluginEnhanceResult(null, []);
        }

        var subject = await FetchSubjectAsync(subjectId, ct);
        if (subject == null)
        {
            return new PluginEnhanceResult(null, []);
        }

        var values = new List<PluginEnhancedFieldValue>();
        ExternalPluginHttpHelper.AddField(values, "name", subject.Value.Title);
        ExternalPluginHttpHelper.AddField(values, "introduction", subject.Value.Summary);
        if (subject.Value.Rating is > 0)
        {
            ExternalPluginHttpHelper.AddField(values, "rating", subject.Value.Rating.Value);
        }

        if (subject.Value.Tags.Count > 0)
        {
            ExternalPluginHttpHelper.AddField(values, "tags", subject.Value.Tags);
        }

        if (!string.IsNullOrWhiteSpace(subject.Value.CoverUrl))
        {
            ExternalPluginHttpHelper.AddField(values, "cover", new[] { subject.Value.CoverUrl });
        }

        return new PluginEnhanceResult(subjectId, values);
    }

    public string Kind => "bangumi.subjectRelations";
    public string Label => "Bangumi Subject Relations";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default)
    {
        if (target.ValueKind != JsonValueKind.Object)
        {
            return Task.FromResult<(bool, string?)>((false, "Target must be a JSON object."));
        }

        if (target.TryGetProperty("subjectId", out var idEl) &&
            (idEl.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(idEl.GetString()) ||
             idEl.ValueKind == JsonValueKind.Number))
        {
            return Task.FromResult<(bool, string?)>((true, null));
        }

        return Task.FromResult<(bool, string?)>((true, null));
    }

    public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
    {
        if (target.ValueKind != JsonValueKind.Object || !target.TryGetProperty("subjectId", out var idEl))
        {
            return [];
        }

        var subjectId = idEl.ValueKind == JsonValueKind.Number
            ? idEl.GetInt64().ToString()
            : idEl.GetString()?.Trim();
        if (string.IsNullOrWhiteSpace(subjectId))
        {
            return [];
        }

        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://bgm.tv/", ct: ct);
        using var rsp = await client.GetAsync($"https://api.bgm.tv/v0/subjects/{Uri.EscapeDataString(subjectId)}/subjects", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (doc.RootElement.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var results = new List<PluginSubscriptionItem>();
        foreach (var item in doc.RootElement.EnumerateArray())
        {
            if (!item.TryGetProperty("id", out var relIdEl)) continue;
            var id = relIdEl.ToString();
            var nameCn = item.TryGetProperty("name_cn", out var cnEl) ? cnEl.GetString() : null;
            var name = item.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
            var title = !string.IsNullOrWhiteSpace(nameCn) ? nameCn! : (!string.IsNullOrWhiteSpace(name) ? name! : id);
            string? cover = null;
            if (item.TryGetProperty("images", out var imgEl) && imgEl.ValueKind == JsonValueKind.Object &&
                imgEl.TryGetProperty("large", out var largeEl))
            {
                cover = largeEl.GetString();
            }

            results.Add(new PluginSubscriptionItem(
                id,
                title,
                $"https://bgm.tv/subject/{id}",
                string.IsNullOrWhiteSpace(cover) ? null : [cover]));
        }

        return results;
    }

    private async Task<string?> SearchFirstSubjectIdAsync(string keyword, CancellationToken ct)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://bgm.tv/", ct: ct);
        using var rsp = await client.GetAsync(
            $"https://api.bgm.tv/search/subject/{Uri.EscapeDataString(keyword)}?type=0&responseGroup=small&max_results=1",
            ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return null;
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (doc.RootElement.TryGetProperty("list", out var listEl) &&
            listEl.ValueKind == JsonValueKind.Array &&
            listEl.GetArrayLength() > 0 &&
            listEl[0].TryGetProperty("id", out var idEl))
        {
            return idEl.ToString();
        }

        return null;
    }

    private async Task<(string Title, string? Summary, string? CoverUrl, double? Rating, List<string> Tags)?> FetchSubjectAsync(
        string subjectId,
        CancellationToken ct)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://bgm.tv/", ct: ct);
        using var rsp = await client.GetAsync($"https://api.bgm.tv/v0/subjects/{Uri.EscapeDataString(subjectId)}", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return null;
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        var root = doc.RootElement;
        var nameCn = root.TryGetProperty("name_cn", out var cnEl) ? cnEl.GetString() : null;
        var name = root.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
        var title = !string.IsNullOrWhiteSpace(nameCn) ? nameCn! : (!string.IsNullOrWhiteSpace(name) ? name! : subjectId);
        var summary = root.TryGetProperty("summary", out var sumEl) ? sumEl.GetString() : null;
        string? cover = null;
        if (root.TryGetProperty("images", out var imgEl) && imgEl.ValueKind == JsonValueKind.Object &&
            imgEl.TryGetProperty("large", out var largeEl))
        {
            cover = largeEl.GetString();
        }

        double? rating = null;
        if (root.TryGetProperty("rating", out var rateEl) && rateEl.ValueKind == JsonValueKind.Object &&
            rateEl.TryGetProperty("score", out var scoreEl) && scoreEl.TryGetDouble(out var d))
        {
            rating = d;
        }

        var tags = new List<string>();
        if (root.TryGetProperty("tags", out var tagsEl) && tagsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var tag in tagsEl.EnumerateArray())
            {
                if (tag.TryGetProperty("name", out var tn) && !string.IsNullOrWhiteSpace(tn.GetString()))
                {
                    tags.Add(tn.GetString()!);
                }
            }
        }

        return (title, summary, cover, rating, tags);
    }
}
