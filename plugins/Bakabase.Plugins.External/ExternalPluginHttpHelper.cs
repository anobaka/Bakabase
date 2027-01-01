using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Schema;

namespace Bakabase.Plugins.External;

internal static class ExternalPluginHttpHelper
{
    public const string DefaultUserAgent =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    private static readonly Regex HtmlTitleRegex =
        new(@"<title[^>]*>(?<title>[\s\S]*?)</title>", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex HtmlTagStripRegex =
        new(@"<[^>]+>", RegexOptions.Compiled);

    private static readonly Regex HrefRegex =
        new(@"href\s*=\s*[""'](?<url>https?://[^""'\s<>]+)[""']", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static PluginFormSchema CreateCookieSchema(
        string title,
        string loginUrl,
        IReadOnlyList<PluginFormFieldSchema>? extraFields = null)
    {
        var fields = new List<PluginFormFieldSchema>
        {
            new()
            {
                Key = "cookie",
                Label = "Session Cookie",
                Kind = PluginSchemaFieldKind.CookieCapture,
                CookieCaptureUrl = loginUrl,
                Required = true
            }
        };

        if (extraFields is { Count: > 0 })
        {
            fields.AddRange(extraFields);
        }

        return new PluginFormSchema
        {
            Title = title,
            Fields = fields
        };
    }

    public static async Task<string?> ReadOptionStringAsync(
        IPluginHostContext? context,
        string key,
        CancellationToken ct = default)
    {
        if (context == null)
        {
            return null;
        }

        using var doc = await context.ReadOptionsJsonAsync(ct);
        if (doc == null || doc.RootElement.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        foreach (var prop in doc.RootElement.EnumerateObject())
        {
            if (string.Equals(prop.Name, key, StringComparison.OrdinalIgnoreCase) &&
                prop.Value.ValueKind == JsonValueKind.String)
            {
                var val = prop.Value.GetString();
                return string.IsNullOrWhiteSpace(val) ? null : val;
            }
        }

        return null;
    }

    public static HttpClient CreateClient(
        IPluginHostContext? context,
        bool useProxy = true,
        string? cookie = null,
        string? referer = null,
        string? origin = null)
    {
        var client = context != null
            ? context.Tools.CreateHttpClient(useProxy: useProxy)
            : new HttpClient();

        client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", DefaultUserAgent);
        if (!string.IsNullOrWhiteSpace(cookie))
        {
            client.DefaultRequestHeaders.Remove("Cookie");
            client.DefaultRequestHeaders.TryAddWithoutValidation("Cookie", cookie);
        }

        if (!string.IsNullOrWhiteSpace(referer))
        {
            client.DefaultRequestHeaders.TryAddWithoutValidation("Referer", referer);
        }

        if (!string.IsNullOrWhiteSpace(origin))
        {
            client.DefaultRequestHeaders.TryAddWithoutValidation("Origin", origin);
        }

        return client;
    }

    public static async Task<HttpClient> CreateAuthenticatedClientAsync(
        IPluginHostContext? context,
        bool useProxy = true,
        string? referer = null,
        string? origin = null,
        CancellationToken ct = default)
    {
        var cookie = await ReadOptionStringAsync(context, "cookie", ct);
        return CreateClient(context, useProxy, cookie, referer, origin);
    }

    public static JsonElement ToJsonElement<T>(T value)
    {
        using var doc = JsonDocument.Parse(JsonSerializer.Serialize(value));
        return doc.RootElement.Clone();
    }

    public static void AddField<T>(List<PluginEnhancedFieldValue> target, string key, T? value)
    {
        if (value == null)
        {
            return;
        }

        if (value is string s && string.IsNullOrWhiteSpace(s))
        {
            return;
        }

        target.Add(new PluginEnhancedFieldValue(key, ToJsonElement(value)));
    }

    public static string? ExtractHtmlTitle(string html)
    {
        var m = HtmlTitleRegex.Match(html);
        if (!m.Success)
        {
            return null;
        }

        var decoded = WebUtility.HtmlDecode(HtmlTagStripRegex.Replace(m.Groups["title"].Value, string.Empty)).Trim();
        return string.IsNullOrWhiteSpace(decoded) ? null : decoded;
    }

    public static string? ExtractMetaContent(string html, string propertyOrName)
    {
        var pattern = $@"<meta[^>]+(?:property|name)\s*=\s*[""']{Regex.Escape(propertyOrName)}[""'][^>]+content\s*=\s*[""'](?<val>[^""']+)[""']";
        var m = Regex.Match(html, pattern, RegexOptions.IgnoreCase);
        if (!m.Success)
        {
            var reversePattern = $@"<meta[^>]+content\s*=\s*[""'](?<val>[^""']+)[""'][^>]+(?:property|name)\s*=\s*[""']{Regex.Escape(propertyOrName)}[""']";
            m = Regex.Match(html, reversePattern, RegexOptions.IgnoreCase);
        }

        if (!m.Success)
        {
            return null;
        }

        var decoded = WebUtility.HtmlDecode(m.Groups["val"].Value).Trim();
        return string.IsNullOrWhiteSpace(decoded) ? null : decoded;
    }

    public static string StripHtmlTags(string html) =>
        WebUtility.HtmlDecode(HtmlTagStripRegex.Replace(html, " "))
            .Replace("\r", string.Empty)
            .Trim();

    public static IReadOnlyList<string> ExtractExternalUrls(string html) =>
        HrefRegex.Matches(html)
            .Select(m => WebUtility.HtmlDecode(m.Groups["url"].Value).Trim())
            .Where(u => !string.IsNullOrWhiteSpace(u))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
}
