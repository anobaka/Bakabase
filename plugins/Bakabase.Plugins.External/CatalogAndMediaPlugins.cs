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
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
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

public sealed class VndbPlugin :
    IBakabasePlugin,
    IPluginIdentityLookupContributor
{
    private const string VndbQueryUrl = "https://api.vndb.org/kana/vn";

    private static readonly Regex VndbUrlRegex =
        new(@"vndb\.org/(?<id>v\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.vndb",
        Name = "VNDB",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "VNDB 视觉小说数据库" },
        Description = "Visual Novel Database (VNDB) identity resolver and series/developer release subscriptions.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "VNDB 视觉小说身份解析与系列/开发商新作订阅插件。" },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = typeof(VndbPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ThirdPartyId = 13
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddIdentityLookup(this)
            .AddSubscription(new VndbSubscriptionContributor(this, "vndb.series", "VNDB Series"))
            .AddSubscription(new VndbSubscriptionContributor(this, "vndb.developer", "VNDB Developer"));
    }

    public async Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return null;
        }

        var body = JsonSerializer.Serialize(new
        {
            filters = new object[] { "id", "=", sourceKey.Trim().ToLowerInvariant() },
            fields = "id,title,alttitle,image.url"
        });

        using var doc = await QueryVndbAsync(body, ct);
        if (doc == null ||
            !doc.RootElement.TryGetProperty("results", out var results) ||
            results.ValueKind != JsonValueKind.Array ||
            results.GetArrayLength() == 0)
        {
            return null;
        }

        var first = results[0];
        var altTitle = first.TryGetProperty("alttitle", out var altEl) ? altEl.GetString() : null;
        var title = first.TryGetProperty("title", out var tEl) ? tEl.GetString() : null;
        var display = !string.IsNullOrWhiteSpace(altTitle) ? altTitle! : (title ?? sourceKey);
        string? cover = null;
        if (first.TryGetProperty("image", out var imgEl) && imgEl.ValueKind == JsonValueKind.Object &&
            imgEl.TryGetProperty("url", out var urlEl))
        {
            cover = urlEl.GetString();
        }

        return new PluginExternalIdentityDetail(
            sourceKey,
            display,
            string.IsNullOrWhiteSpace(cover) ? null : [cover]);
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

    internal async Task<JsonDocument?> QueryVndbAsync(string jsonBody, CancellationToken ct)
    {
        using var client = ExternalPluginHttpHelper.CreateClient(_context, useProxy: true);
        using var content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
        using var rsp = await client.PostAsync(VndbQueryUrl, content, ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return null;
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        return await JsonDocument.ParseAsync(stream, cancellationToken: ct);
    }

    private sealed class VndbSubscriptionContributor(VndbPlugin owner, string kind, string label) : IPluginSubscriptionContributor
    {
        public string Kind => kind;
        public string Label => label;

        public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
            Task.FromResult<(bool, string?)>((target.ValueKind == JsonValueKind.Object,
                target.ValueKind == JsonValueKind.Object ? null : "Target must be a JSON object."));

        public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
        {
            if (target.ValueKind != JsonValueKind.Object)
            {
                return [];
            }

            if (string.Equals(kind, "vndb.developer", StringComparison.OrdinalIgnoreCase))
            {
                var producerId = target.TryGetProperty("producerId", out var pEl) ? pEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(producerId)) return [];

                var body = JsonSerializer.Serialize(new
                {
                    filters = new object[] { "developer", "=", new object[] { "id", "=", producerId.Trim().ToLowerInvariant() } },
                    fields = "id,title,alttitle,image.url",
                    results = 100
                });
                using var doc = await owner.QueryVndbAsync(body, ct);
                return ParseResults(doc);
            }

            var vnId = target.TryGetProperty("vnId", out var vEl) ? vEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(vnId)) return [];

            var relBody = JsonSerializer.Serialize(new
            {
                filters = new object[] { "id", "=", vnId.Trim().ToLowerInvariant() },
                fields = "id,relations.id,relations.title,relations.relation_official"
            });
            using var relDoc = await owner.QueryVndbAsync(relBody, ct);
            if (relDoc == null ||
                !relDoc.RootElement.TryGetProperty("results", out var resArr) ||
                resArr.ValueKind != JsonValueKind.Array ||
                resArr.GetArrayLength() == 0 ||
                !resArr[0].TryGetProperty("relations", out var relArr) ||
                relArr.ValueKind != JsonValueKind.Array)
            {
                return [];
            }

            var items = new List<PluginSubscriptionItem>();
            foreach (var rel in relArr.EnumerateArray())
            {
                var id = rel.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var title = rel.TryGetProperty("title", out var tEl) ? tEl.GetString() : id;
                items.Add(new PluginSubscriptionItem(id, title ?? id, $"https://vndb.org/{id}"));
            }

            return items;
        }

        private static IReadOnlyList<PluginSubscriptionItem> ParseResults(JsonDocument? doc)
        {
            if (doc == null || !doc.RootElement.TryGetProperty("results", out var arr) || arr.ValueKind != JsonValueKind.Array)
            {
                return [];
            }

            var list = new List<PluginSubscriptionItem>();
            foreach (var item in arr.EnumerateArray())
            {
                var id = item.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                if (string.IsNullOrWhiteSpace(id)) continue;
                var alt = item.TryGetProperty("alttitle", out var altEl) ? altEl.GetString() : null;
                var title = item.TryGetProperty("title", out var tEl) ? tEl.GetString() : null;
                string? cover = null;
                if (item.TryGetProperty("image", out var imgEl) && imgEl.ValueKind == JsonValueKind.Object &&
                    imgEl.TryGetProperty("url", out var uEl))
                {
                    cover = uEl.GetString();
                }

                list.Add(new PluginSubscriptionItem(
                    id,
                    !string.IsNullOrWhiteSpace(alt) ? alt! : (title ?? id),
                    $"https://vndb.org/{id}",
                    string.IsNullOrWhiteSpace(cover) ? null : [cover]));
            }

            return list;
        }
    }
}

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
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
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
        })
    ];

    public async Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind,
        JsonElement input,
        CancellationToken ct = default)
    {
        if (!string.Equals(taskKind, "favorites", StringComparison.OrdinalIgnoreCase) ||
            input.ValueKind != JsonValueKind.Object ||
            !input.TryGetProperty("fid", out var fidEl))
        {
            return [];
        }

        var fid = fidEl.ValueKind == JsonValueKind.Number ? fidEl.GetInt64().ToString() : fidEl.GetString();
        if (string.IsNullOrWhiteSpace(fid))
        {
            return [];
        }

        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://www.bilibili.com/", ct: ct);
        using var rsp = await client.GetAsync(
            $"https://api.bilibili.com/x/v3/fav/resource/list?media_id={Uri.EscapeDataString(fid)}&pn=1&ps=20&platform=web",
            ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("data", out var dataEl) ||
            dataEl.ValueKind != JsonValueKind.Object ||
            !dataEl.TryGetProperty("medias", out var mediasEl) ||
            mediasEl.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var intents = new List<PluginDownloadIntentItem>();
        foreach (var media in mediasEl.EnumerateArray())
        {
            var bvid = media.TryGetProperty("bvid", out var bvEl) ? bvEl.GetString() : null;
            if (!string.IsNullOrWhiteSpace(bvid))
            {
                intents.Add(new PluginDownloadIntentItem($"https://www.bilibili.com/video/{bvid}"));
            }
        }

        return intents;
    }
}

public sealed class PixivPlugin :
    IBakabasePlugin,
    IPluginAuthHttpContributor,
    IPluginIdentityLookupContributor,
    IPluginDownloaderContributor,
    IPluginSubscriptionContributor
{
    private static readonly Regex ArtworkRegex =
        new(@"pixiv\.net/(?:[a-z]{2}/)?artworks/(?<id>\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private IPluginHostContext? _context;

    public static PluginManifest CreateManifest() => new()
    {
        Id = "bakabase.pixiv",
        Name = "Pixiv",
        LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "Pixiv" },
        Description = "Pixiv illustration/ugoira downloader, following feed subscription, and artwork identity lookup.",
        LocalizedDescriptions = new Dictionary<string, string> { ["zh-CN"] = "Pixiv 插画/动图下载、关注画师新作订阅与作品身份解析插件。" },
        Version = "2.5.0",
        EntryFile = "Bakabase.Plugins.External.dll",
        EntryType = typeof(PixivPlugin).FullName,
        LegacyBindings = new PluginLegacyBindings
        {
            ResourceSource = 7,
            ThirdPartyId = 3,
            LegacyOptionsJsonKey = "Pixiv"
        }
    };

    public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        _context = context;
        builder
            .AddAuthHttp(this)
            .AddIdentityLookup(this)
            .AddDownloader(this)
            .AddSubscription(this);
    }

    public bool SupportsProxy => true;
    public string? CookieCaptureStartUrl => "https://accounts.pixiv.net/login";
    public PluginFormSchema? ConfigurationSchema =>
        ExternalPluginHttpHelper.CreateCookieSchema("Pixiv Settings", "https://accounts.pixiv.net/login");

    public async Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(cookie))
        {
            return new PluginCookieValidationResult(false, ErrorMessage: "Cookie is empty.");
        }

        try
        {
            using var client = ExternalPluginHttpHelper.CreateClient(
                _context, SupportsProxy, cookie, "https://www.pixiv.net/");
            using var rsp = await client.GetAsync("https://www.pixiv.net/ajax/illust/discovery?mode=all&max=1", ct);
            if (!rsp.IsSuccessStatusCode)
            {
                return new PluginCookieValidationResult(false, ErrorMessage: $"HTTP {(int)rsp.StatusCode}");
            }

            await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            var hasError = doc.RootElement.TryGetProperty("error", out var errEl) && errEl.ValueKind == JsonValueKind.True;
            if (!hasError)
            {
                return new PluginCookieValidationResult(true);
            }

            var message = doc.RootElement.TryGetProperty("message", out var msgEl) ? msgEl.GetString() : "Pixiv session rejected.";
            return new PluginCookieValidationResult(false, ErrorMessage: message);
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

        try
        {
            using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
                _context, SupportsProxy, "https://www.pixiv.net/", ct: ct);
            using var rsp = await client.GetAsync($"https://www.pixiv.net/ajax/illust/{Uri.EscapeDataString(sourceKey)}", ct);
            if (rsp.IsSuccessStatusCode)
            {
                await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                if (doc.RootElement.TryGetProperty("body", out var bodyEl) && bodyEl.ValueKind == JsonValueKind.Object)
                {
                    var title = bodyEl.TryGetProperty("illustTitle", out var tEl) ? tEl.GetString() : null;
                    string? cover = null;
                    if (bodyEl.TryGetProperty("urls", out var urlsEl) && urlsEl.ValueKind == JsonValueKind.Object &&
                        urlsEl.TryGetProperty("regular", out var regEl))
                    {
                        cover = regEl.GetString();
                    }

                    return new PluginExternalIdentityDetail(
                        sourceKey,
                        !string.IsNullOrWhiteSpace(title) ? title! : $"Pixiv #{sourceKey}",
                        string.IsNullOrWhiteSpace(cover) ? null : [cover]);
                }
            }
        }
        catch
        {
            // Fallback to deterministic synthetic title when offline or unauthenticated.
        }

        return new PluginExternalIdentityDetail(sourceKey, $"Pixiv #{sourceKey}");
    }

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

    public string Kind => "pixiv.followLatest";
    public string Label => "Pixiv Following Latest";

    public Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default) =>
        Task.FromResult<(bool, string?)>((true, null));

    public async Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default)
    {
        using var client = await ExternalPluginHttpHelper.CreateAuthenticatedClientAsync(
            _context, SupportsProxy, "https://www.pixiv.net/", ct: ct);
        using var rsp = await client.GetAsync("https://www.pixiv.net/ajax/follow_latest/illust?p=1&mode=all", ct);
        if (!rsp.IsSuccessStatusCode)
        {
            return [];
        }

        await using var stream = await rsp.Content.ReadAsStreamAsync(ct);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("body", out var bodyEl) ||
            bodyEl.ValueKind != JsonValueKind.Object ||
            !bodyEl.TryGetProperty("thumbnails", out var thumbEl) ||
            thumbEl.ValueKind != JsonValueKind.Object ||
            !thumbEl.TryGetProperty("illust", out var illustArr) ||
            illustArr.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var items = new List<PluginSubscriptionItem>();
        foreach (var illust in illustArr.EnumerateArray())
        {
            var id = illust.TryGetProperty("id", out var idEl) ? idEl.ToString() : null;
            if (string.IsNullOrWhiteSpace(id)) continue;
            var title = illust.TryGetProperty("title", out var tEl) ? tEl.GetString() : null;
            var url = illust.TryGetProperty("url", out var uEl) ? uEl.GetString() : null;
            items.Add(new PluginSubscriptionItem(
                id,
                !string.IsNullOrWhiteSpace(title) ? title! : $"Pixiv #{id}",
                $"https://www.pixiv.net/artworks/{id}",
                string.IsNullOrWhiteSpace(url) ? null : [url]));
        }

        return items;
    }
}
