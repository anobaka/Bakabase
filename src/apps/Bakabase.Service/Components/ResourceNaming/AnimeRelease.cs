using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace Bakabase.Service.Components.ResourceNaming;

internal static class AnimeRelease
{
    private static Regex Pattern(string pattern) => new(pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex SeasonToken = Pattern(@"(?<![a-z0-9])(?:s(?:eason)?[\s._]*0*(?<n>\d{1,2})(?!\d)|(?<n>\d{1,2})(?:st|nd|rd|th)\s+season)|第\s*(?<n>[一二三四五六七八九十\d]+)\s*[期季]|(?<!\d)(?<n>\d{1,2})期");
    private static readonly Regex YearToken = Pattern(@"(?<![\p{L}\d])(?<y>19[5-9]\d|20[0-3]\d)(?![\p{L}\d])");
    private static readonly Regex EpisodeToken = Pattern(@"(?<![a-z0-9])(?:s\d{1,2}e\d{1,3}|ep(?:isode)?\.?\s*\d{1,3})(?!\d)|\s+-\s+\d{1,3}(?:v\d)?(?=$|[\s\[.(])|第\s*\d+\s*[话話集]|(?<!\d)\d{1,3}[-~]\d{1,3}(?!\d)");
    private static readonly Regex NumberedEpisode = Pattern(@"\[\s*\d{1,3}(?:v\d)?(?:\s*\(\d{1,3}\))?\s*\]");
    private static readonly Regex Brackets = Pattern(@"\[([^\[\]]+)\]|【([^【】]+)】|\(([^()]+)\)");
    private static readonly Regex ReleaseTail = Pattern(@"(?<![a-z0-9])(?:\d{3,4}[pi]|\d{3,4}x\d{3,4}|bd(?:rip)?|blu[ .-]?ray|web[ .-]?(?:dl|rip)|uhd|hevc|avc|[xh][ .]?26[45]|aac|flac|dual[ .-]?audio|complete|\d{1,2}[ .-]?bit)(?![a-z0-9])");
    private static readonly Regex MediaKind = Pattern(@"(?<![a-z0-9])(?<film>movie|gekijouban)(?![a-z0-9])|(?<film>劇場版|剧场版)|(?<![a-z0-9])(?<ova>ova|oad)(?![a-z0-9])");
    private static readonly Regex ScriptBoundary = Pattern(@"(?<=[a-z])\s+(?=[\p{IsCJKUnifiedIdeographs}\p{IsHiragana}\p{IsKatakana}])|(?<=[\p{IsCJKUnifiedIdeographs}\p{IsHiragana}\p{IsKatakana}])\s+(?=[a-z])");

    internal static int? Season(string text)
    {
        var token = SeasonToken.Match(text.Normalize(NormalizationForm.FormKC));
        return token.Success ? ParseNumber(token.Groups["n"].Value) : null;
    }

    private static int? ParseNumber(string token)
    {
        if (int.TryParse(token, out var n)) return n;
        const string digits = "零一二三四五六七八九";
        var parts = token.Split('十');
        if (parts.Length == 1) return token.Length == 1 ? digits.IndexOf(token[0]) : null;
        if (parts.Length > 2 || parts.Any(p => p.Length > 1)) return null;
        return (parts[0].Length == 0 ? 1 : digits.IndexOf(parts[0][0])) * 10 +
               (parts[1].Length == 0 ? 0 : digits.IndexOf(parts[1][0]));
    }

    internal static int? Year(string text) => YearToken.Match(text) is { Success: true } m ? int.Parse(m.Groups["y"].Value) : null;
    internal static string? Kind(string text) => MediaKind.Match(text) is not { Success: true } m ? null :
        m.Groups["film"].Success ? "movie" : "ova";
    internal static bool HasEpisode(string text) => EpisodeToken.IsMatch(text) || NumberedEpisode.IsMatch(text);
    internal static string? EpisodeMarker(string text)
    {
        var token = EpisodeToken.Match(text);
        if (!token.Success) token = NumberedEpisode.Match(text);
        return token.Success ? Key(token.Value) : null;
    }
    internal static bool MidSeriesRange(string text) => Regex.Match(text, @"(?<![\d-])(\d{1,3})[-~]\d{1,3}(?!\d)") is { Success: true } m && int.Parse(m.Groups[1].Value) > 1;
    internal static string EpisodeSeriesKey(string text)
    {
        var episode = EpisodeToken.Match(text);
        if (!episode.Success) episode = NumberedEpisode.Match(text);
        return episode.Success ? Key(text[..episode.Index]) : "";
    }
    internal static bool IsNumberedTitleOnly(string text) => Regex.IsMatch(text, @"^[\s\d.\-\[\]]+$", RegexOptions.CultureInvariant);
    internal static bool IsPack(string text) => SeasonToken.Matches(text).Select(m => ParseNumber(m.Groups["n"].Value)).Distinct().Count() > 1 ||
        Regex.IsMatch(text, @"(?i)(?:s\d+\s*[-~+]\s*(?:s?\d+|movie)|合集包|全系列|collection\b|剧场版x[2-9])");
    internal static string Key(string text) => string.Concat(text.Normalize(NormalizationForm.FormKC).ToLowerInvariant()
        .Where(c => char.IsLetterOrDigit(c) || c is '!' or '?' or '+' or '#' or '♭' or '☆' or '★'));

    // Preserve parenthesized title qualifiers (e.g. 前編). Square fields commonly carry
    // release groups, episode numbers or a second title and are matched separately.
    private static readonly Regex SquareFields = Pattern(@"\[[^\[\]]*\]|【[^【】]*】");
    private static readonly Regex NamedFolderSuffix = Pattern(
        @"\.(?:(?:19\d{2}|20\d{2})\.)?(?:s\d{2}|tv|movie|ova|ona|sp)(?:\.(?:\d{3,4}p|bluray|web-dl|webrip|hevc|avc|av1|10bit|hdr|flac|aac))*$");
    // A library name has a year immediately followed by a season or work type. Keep user-supplied attributes open-ended.
    private static readonly Regex OrganizedFolderName = Pattern(
        @"\A[^.\s].*\.(?:19|20)[0-9]{2}\.(?:s[0-9]{2}|tv(?: special)?|movie|ova|oad|ona|sp|短片|音声ドラマ|字幕|前後編|特[别別]篇)(?:\.[^.]+)*\z");
    internal static bool HasOrganizedFolderName(string name) => OrganizedFolderName.IsMatch(name);

    internal static string UnbracketedTitle(string release)
    {
        var text = release.Normalize(NormalizationForm.FormKC).Replace('_', ' ');
        var field = SquareFields.Replace(NamedFolderSuffix.Replace(text, ""), " ");
        field = ReleaseTail.Split(field, 2)[0];
        if (EpisodeToken.Match(field) is { Success: true } episode) field = field[..episode.Index];
        return SeasonToken.Replace(YearToken.Replace(field, " "), " ");
    }

    internal static IEnumerable<string> TitleQueries(string release)
    {
        var normal = release.Normalize(NormalizationForm.FormKC).Replace('_', ' ');
        // Bracketed titles are common in fansub releases. These fields are independently looked up as full aliases.
        var fields = Brackets.Matches(normal).Select(m => m.Groups.Cast<Group>().Skip(1).First(g => g.Success).Value)
            .Prepend(Brackets.Replace(normal, " ")).Prepend(normal);
        var queries = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (NamedFolderSuffix.IsMatch(normal))
        {
            var title = NamedFolderSuffix.Replace(normal, "");
            Add(title);
            foreach (var part in title.Split('.')) Add(part);
        }
        foreach (var field in fields)
        {
            var phrase = ReleaseTail.Split(field, 2)[0].Trim();
            if (EpisodeToken.Match(phrase) is { Success: true } episode)
                phrase = phrase[..episode.Index] + (Season(episode.Value) is { } s ? $" S{s}" : "");
            phrase = YearToken.Replace(phrase, " ").Trim(' ', '.', '-', '[', ']');
            Add(phrase);
            // Dots can divide aliases or stand for spaces inside an English title. Only split at a script transition.
            var spaced = phrase.Replace('.', ' ');
            foreach (var part in ScriptBoundary.Split(spaced).Append(spaced))
            {
                Add(part);
                Add(SeasonToken.Replace(part, " "));
            }
        }
        return queries;

        void Add(string value)
        {
            var key = Key(value);
            if (key.Length >= 2 && !key.All(char.IsDigit)) queries.Add(value.Trim());
        }
    }

    internal static string? SeasonLabel(string release, AnimeWork work) =>
        Season(release) is { } season && work.Kind is not ("movie" or "ova") ? $"S{season:00}" : null;
    internal static string? TypeLabel(AnimeWork work) =>
        work.Kind switch { "tv" => "TV", "movie" => "Movie", "ova" => "OVA", "web" => "ONA", _ => null };

    internal static string[] Attributes(string release, AnimeWork work, params string[] media) =>
        new[] {work.Year?.ToString(CultureInfo.InvariantCulture), SeasonLabel(release, work) ?? TypeLabel(work)}
            .OfType<string>().Concat(TechnicalTags(release, media)).ToArray();

    internal static string[] TechnicalTags(string release, string[] media)
    {
        var attrs = new List<string>();
        foreach (var category in TechnicalAttributes)
        {
            // File-level evidence for a category takes precedence over the enclosing label.
            // When different encodes share a season, only claim tags evidenced across every episode.
            bool detailed = media.Any(file => category.Any(tag => tag.Pattern.IsMatch(file)));
            foreach (var (pattern, label) in category)
                if (detailed ? media.All(pattern.IsMatch) : pattern.IsMatch(release)) attrs.Add(label);
        }
        return attrs.ToArray();
    }

    private static readonly (Regex Pattern, string Label)[][] TechnicalAttributes =
    [
        [(Pattern(@"2160p|3840x2160"), "2160p"), (Pattern(@"1080p|1920x1080"), "1080p"), (Pattern(@"720p|1280x720"), "720p")],
        [(Pattern(@"bd[ .-]?rip|blu[ .-]?ray"), "BluRay"), (Pattern(@"web[ .-]?dl"), "WEB-DL"), (Pattern(@"web[ .-]?rip"), "WEBRip")],
        [(Pattern(@"hevc|[xh][ .]?265"), "HEVC"), (Pattern(@"avc|[xh][ .]?264"), "AVC"), (Pattern(@"\bav1\b"), "AV1")],
        [(Pattern(@"10[ .-]?bit"), "10bit")], [(Pattern(@"\bhdr(?:10)?\b"), "HDR")],
        [(Pattern(@"\bflac\b"), "FLAC"), (Pattern(@"\baac\b"), "AAC")]
    ];
}
