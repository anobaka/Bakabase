using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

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
        Version = "2.5.1",
        EntryFile = typeof(VndbPlugin).Assembly.GetName().Name + ".dll",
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
