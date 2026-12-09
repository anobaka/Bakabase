using System.Globalization;
using System.Net;
using System.Text.RegularExpressions;
using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using CsQuery;

namespace Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;

public static class ExHentaiAccessRestriction
{
    // Read only a short, standalone notice. Gallery titles, tags and comments can contain arbitrary text.
    private static readonly Regex Notice = new(
        @"^(?:(?:your|this) (?:IP(?: address)?|account) (?:has been|is) (?:temporarily )?(?:banned|suspended)\b|(?:you are |you have been )?opening pages too fast\b)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex Duration = new(
        @"\b(?:expires? in|try again in)\s+(?:(?<amount>[0-9]{1,8})\s*(?<unit>days?|hours?|minutes?|seconds?)\b(?:,?\s*(?:and\s+)?)?)+",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    // A response from an independent H@H node or CDN cannot impose a provider-wide hold.
    internal static bool IsSourceUri(Uri? uri) => uri is { Scheme: "https", IsDefaultPort: true } &&
        uri.Host is "exhentai.org" or "www.exhentai.org" or "e-hentai.org" or "www.e-hentai.org" or "api.e-hentai.org";

    public static void ThrowIfRestricted(ThirdPartyAccessRestrictions restrictions,
        HttpResponseMessage response, string? body)
    {
        if (response.RequestMessage?.RequestUri is { } uri && !IsSourceUri(uri)) return;
        var notice = FindNotice(body);
        restrictions.ThrowIfResponseRestricted(ThirdPartyId.ExHentai, response, notice != null,
            notice == null ? null : ReadDelay(notice));
    }

    internal static TimeSpan? ReadBodyDelay(string body) => FindNotice(body) is { } notice ? ReadDelay(notice) : null;

    private static string? FindNotice(string? body)
    {
        if (body is not { Length: > 0 and <= 8192 } ||
            !(body.Contains("banned", StringComparison.OrdinalIgnoreCase) ||
              body.Contains("too fast", StringComparison.OrdinalIgnoreCase) ||
              body.Contains("suspended", StringComparison.OrdinalIgnoreCase))) return null;
        var visible = Regex.Replace(WebUtility.HtmlDecode(NoticeText(body)), @"\s+", " ").Trim();
        return Notice.IsMatch(visible) ? visible : null;
    }

    private static string NoticeText(string body)
    {
        var trimmed = body.TrimStart();
        if (trimmed.StartsWith('{'))
        {
            // Inspect only an API-level error. Gallery metadata may quote an identical notice.
            try
            {
                using var json = JsonDocument.Parse(trimmed);
                return json.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.String
                    ? error.GetString() ?? string.Empty : string.Empty;
            }
            catch (JsonException) { return string.Empty; }
        }
        if (!trimmed.StartsWith('<')) return trimmed;
        var page = new CQ(body);
        var nodes = page["body"].FirstOrDefault()?.ChildNodes ?? page.Document.ChildNodes;
        return string.Join(" ", nodes.SelectMany(ExHentaiClient.ReadVisibleText));
    }

    private static TimeSpan? ReadDelay(string notice)
    {
        var match = Duration.Match(notice);
        if (!match.Success) return null;
        var amounts = match.Groups["amount"].Captures;
        var units = match.Groups["unit"].Captures;
        decimal seconds = 0;
        for (var i = 0; i < amounts.Count; i++)
        {
            var multiplier = char.ToLowerInvariant(units[i].Value[0]) switch
            {
                'd' => 86400, 'h' => 3600, 'm' => 60, _ => 1
            };
            seconds += decimal.Parse(amounts[i].Value, CultureInfo.InvariantCulture) * multiplier;
        }
        return seconds > 0 && seconds <= (decimal) TimeSpan.MaxValue.TotalSeconds - 1
            ? TimeSpan.FromSeconds((double) seconds)
            : null;
    }
}
