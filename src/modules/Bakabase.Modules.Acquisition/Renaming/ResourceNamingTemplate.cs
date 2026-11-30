using System.Text;
using System.Text.RegularExpressions;

namespace Bakabase.Modules.Acquisition.Renaming;

public sealed class ResourceNamingTemplate
{
    public const string Default = "{originalTitle}.{localizedTitle}.{attributes}";
    public static IReadOnlyList<string> Fields { get; } =
        ["originalTitle", "localizedTitle", "attributes", "year", "season", "type", "seasonOrType", "technicalAttributes"];

    private sealed record Field(string Separator, string Open, string Key, string Close);
    private static readonly Regex Token = new(@"\{(?<key>[A-Za-z]+)\}", RegexOptions.CultureInvariant);
    private const string Opening = "([（【《";
    private const string Closing = ")]）】》";
    private static readonly char[] Separators = " ._,，、·・+&—–-".ToCharArray();
    private static readonly Regex Language = new(@"\A[a-z]{2,8}(?:-[a-z0-9]{1,8})*\z",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private readonly List<Field> _fields = [];
    private readonly string? _language;
    private readonly string _prefix;
    private readonly string _suffix;

    internal ResourceNamingTemplate(ResourceNamingPreviewInput input)
    {
        _language = input.TargetLanguage?.Trim();
        if (_language is { Length: > 0 } && (_language.Length > 64 || !Language.IsMatch(_language)))
            throw new ArgumentException("RN_LANGUAGE");
        if (string.IsNullOrEmpty(_language)) _language = input.IncludeChineseTitle ? null : "none";
        var template = string.IsNullOrWhiteSpace(input.NameTemplate) ? Default : input.NameTemplate.Trim();
        if (template.Length > 512 || template.Any(c => char.IsControl(c) || "/\\:*?\"<>|".Contains(c)))
            throw new ArgumentException("RN_TEMPLATE");
        int at = 0;
        foreach (Match match in Token.Matches(template))
        {
            var key = match.Groups["key"].Value;
            if (!Fields.Contains(key)) throw new ArgumentException("RN_TEMPLATE");
            var literal = template[at..match.Index];
            var open = UnclosedBracket(literal);
            var separator = open < 0 ? literal : literal[..open];
            at = match.Index + match.Length;
            var close = "";
            if (open >= 0)
            {
                // Brackets around one field (including labels) disappear with that field.
                var end = template.IndexOf(Closing[Opening.IndexOf(literal[open])], at);
                if (end < 0 || template[at..end].Any(c => "{}".Contains(c) || Opening.Contains(c) || Closing.Contains(c)))
                    throw new ArgumentException("RN_TEMPLATE");
                close = template[at..(end + 1)];
                at = end + 1;
            }
            _fields.Add(new(separator, open < 0 ? "" : literal[open..], key, close));
        }
        _suffix = template[at..];
        if (UnclosedBracket(_suffix) >= 0) throw new ArgumentException("RN_TEMPLATE");
        if (!_fields.Any(f => f.Key is "originalTitle" or "localizedTitle")) throw new ArgumentException("RN_TEMPLATE");
        _prefix = _fields[0].Separator;
        _fields[0] = _fields[0] with { Separator = "" };
    }

    private static int UnclosedBracket(string literal)
    {
        var open = -1;
        for (var i = 0; i < literal.Length; i++)
        {
            var c = literal[i];
            if (c is '{' or '}') throw new ArgumentException("RN_TEMPLATE");
            if (Opening.Contains(c))
            {
                if (open >= 0) throw new ArgumentException("RN_TEMPLATE");
                open = i;
            }
            else if (Closing.Contains(c))
            {
                if (open < 0 || Closing.IndexOf(c) != Opening.IndexOf(literal[open])) throw new ArgumentException("RN_TEMPLATE");
                open = -1;
            }
        }
        return open;
    }

    internal string? Render(ResourceNamingSuggestion work)
    {
        if (string.IsNullOrWhiteSpace(work.OriginalTitle)) return null;
        string? localized = null;
        if (_language == null) localized = work.ChineseTitle; // Old clients request the catalog's preferred Chinese title.
        else if (!_language.Equals("none", StringComparison.OrdinalIgnoreCase))
            work.LocalizedTitles?.TryGetValue(_language, out localized);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var result = new StringBuilder();
        bool hasTitle = false;
        foreach (var field in _fields)
        {
            IEnumerable<string?> values = field.Key switch
            {
                "originalTitle" => [work.OriginalTitle], "localizedTitle" => [localized],
                "year" => [work.Year], "season" => [work.Season], "type" => [work.Type],
                "seasonOrType" => [work.Season ?? work.Type], "technicalAttributes" => work.TechnicalAttributes ?? [],
                _ => work.Attributes
            };
            var formatted = values.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => ResourceNamingService.FormatPart(v!))
                .Where(v => v.Length > 0).ToArray();
            if (formatted.Length > 0 && field.Key is "originalTitle" or "localizedTitle") hasTitle = true;
            var parts = formatted.Where(v => seen.Add(v.Normalize())).ToArray();
            if (parts.Length == 0) continue;
            result.Append(result.Length > 0 ? field.Separator : field.Separator.TrimStart(Separators));
            result.Append(field.Open).AppendJoin('.', parts).Append(field.Close);
        }
        return hasTitle ? _prefix + result + _suffix : null;
    }
}
