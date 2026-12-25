using System.Text;
using System.Text.RegularExpressions;

namespace Bakabase.Modules.Preference.Components;

public static class PreferenceTextTokenizer
{
    private static readonly Regex LeadingParenEventRegex = new(
        @"^\s*(?:\([^)\]]{1,28}\)|（[^）\]]{1,28}）|\{[^}]{1,28}\})\s*",
        RegexOptions.Compiled);

    private static readonly Regex FirstBracketRegex = new(
        @"^\s*\[(?<inner>[^\[\]]{1,64})\]\s*",
        RegexOptions.Compiled);

    private static readonly Regex ParenSplitRegex = new(
        @"^(?<outer>[^()（）]+?)\s*[\(（](?<inner>[^()（）]+)[\)）]\s*$",
        RegexOptions.Compiled);

    private static readonly Regex TrailingAnnotationsRegex = new(
        @"(\s*[\[\(（【][^\]\)）】]{1,40}[\]\)）】])+\s*$",
        RegexOptions.Compiled);

    private static readonly Regex TrailingVolumeRegex = new(
        @"(\s*(?:#|Vol\.?|Ep\.?|Part|Ch\.?|Chapter|総集編|总集篇|前編|後編|前篇|后篇|上|中|下|完)?\s*(?:\d{1,3}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+)(?:\s*(?:話|话|巻|卷|部|集|編|篇|P|p|Pages))?)\s*$",
        RegexOptions.Compiled | RegexOptions.IgnoreCase);

    private static readonly Regex BracketSegmentRegex = new(
        @"[\[\(（【](?<seg>[^\]\)）】]{2,32})[\]\)）】]",
        RegexOptions.Compiled);

    private static readonly Regex WordTokenRegex = new(
        @"[\p{IsHiragana}\p{IsKatakana}\p{IsCJKUnifiedIdeographs}]{2,12}|[A-Za-z0-9][A-Za-z0-9_\-+]{1,23}",
        RegexOptions.Compiled);

    private static readonly HashSet<string> NoiseTokens = new(StringComparer.OrdinalIgnoreCase)
    {
        "dl版", "digital", "uncensored", "decensored", "無修正", "无修正", "中国翻訳", "中国語",
        "chinese", "english", "japanese", "translated", "anthology", "comic", "manga",
        "full", "color", "全彩", "漢化", "汉化", "個人漢化", "个人汉化", "機翻", "机翻", "raw",
        "zip", "rar", "7z", "cbz", "mp4", "mkv", "ver", "version"
    };

    public static string NormalizeText(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        var s = raw.Trim().Normalize(NormalizationForm.FormKC);
        s = s.Replace('\u301C', '~').Replace('～', '~').Replace('〜', '~');
        return Regex.Replace(s, @"\s+", " ");
    }

    public static (List<string> Creators, string? SeriesStem, List<(string Key, string Label)> Tokens) ExtractFromTitle(string? rawTitle)
    {
        var creators = new List<string>();
        var tokens = new List<(string Key, string Label)>();
        var normalized = NormalizeText(rawTitle);
        if (string.IsNullOrEmpty(normalized))
        {
            return (creators, null, tokens);
        }

        // Strip common file extension if filename was passed
        normalized = Regex.Replace(normalized, @"\.(zip|cbz|rar|7z|pdf|mp4|mkv|avi|epub)$", "", RegexOptions.IgnoreCase);

        // Extract bracket annotations before stripping
        foreach (Match bm in BracketSegmentRegex.Matches(normalized))
        {
            var seg = bm.Groups["seg"].Value.Trim();
            if (seg.Length is >= 2 and <= 24 && !NoiseTokens.Contains(seg) && !Regex.IsMatch(seg, @"^c\d{2,3}$", RegexOptions.IgnoreCase))
            {
                var lower = seg.ToLowerInvariant();
                tokens.Add(($"tbrk:{lower}", $"标题标记: {seg}"));
            }
        }

        // Strip leading event marker e.g. (C105)
        var rest = normalized;
        while (LeadingParenEventRegex.IsMatch(rest))
        {
            rest = LeadingParenEventRegex.Replace(rest, "", 1);
        }

        // Consume ONLY the FIRST leading [Creator (Author)] bracket to avoid [Theme] false creators
        var firstBracket = FirstBracketRegex.Match(rest);
        if (firstBracket.Success)
        {
            var inner = firstBracket.Groups["inner"].Value.Trim();
            rest = rest[firstBracket.Length..].Trim();
            AddCreatorCandidates(inner, creators);
        }
        else
        {
            var dashIdx = rest.IndexOf(" - ", StringComparison.Ordinal);
            if (dashIdx is >= 2 and <= 28)
            {
                var prefix = rest[..dashIdx].Trim();
                if (!NoiseTokens.Contains(prefix) && !prefix.Contains('/'))
                {
                    AddCreatorCandidates(prefix, creators);
                    rest = rest[(dashIdx + 3)..].Trim();
                }
            }
        }

        foreach (var creator in creators)
        {
            var key = $"anc:creator:{creator.ToLowerInvariant()}";
            tokens.Add((key, $"作者/社团: {creator}"));
        }

        // Extract series stem from remaining core title
        var stem = TrailingAnnotationsRegex.Replace(rest, "").Trim();
        for (var i = 0; i < 2; i++)
        {
            var nextStem = TrailingVolumeRegex.Replace(stem, "").Trim(' ', '-', '_', ':', '：', '・', '/');
            if (nextStem.Length >= 3) stem = nextStem;
        }

        string? finalStem = null;
        if (stem.Length is >= 3 and <= 48 && ! Regex.IsMatch(stem, @"^\d+$"))
        {
            finalStem = stem;
            tokens.Add(($"anc:series:{stem.ToLowerInvariant()}", $"系列: {stem}"));
        }

        // Extract fine-grained keywords (capped at 16 distinct tokens per title)
        var seenKw = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match wm in WordTokenRegex.Matches(rest))
        {
            var w = wm.Value.Trim();
            if (w.Length < 2 || NoiseTokens.Contains(w) || Regex.IsMatch(w, @"^\d+[pP]?$")) continue;
            var lower = w.ToLowerInvariant();
            if (seenKw.Add(lower))
            {
                tokens.Add(($"tkw:{lower}", $"关键词: {w}"));
                if (seenKw.Count >= 16) break;
            }
        }

        return (creators, finalStem, tokens);
    }

    private static void AddCreatorCandidates(string rawCreator, List<string> creators)
    {
        var cleaned = rawCreator.Trim();
        if (string.IsNullOrEmpty(cleaned) || NoiseTokens.Contains(cleaned)) return;

        var pm = ParenSplitRegex.Match(cleaned);
        if (pm.Success)
        {
            var outer = pm.Groups["outer"].Value.Trim();
            var inner = pm.Groups["inner"].Value.Trim();
            if (outer.Length >= 2 && !NoiseTokens.Contains(outer)) creators.Add(outer);
            foreach (var part in inner.Split([',', '、', '/', '&'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (part.Length >= 2 && !NoiseTokens.Contains(part) && !creators.Contains(part, StringComparer.OrdinalIgnoreCase))
                {
                    creators.Add(part);
                }
            }
        }
        else
        {
            foreach (var part in cleaned.Split([',', '、'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (part.Length >= 2 && !NoiseTokens.Contains(part) && !creators.Contains(part, StringComparer.OrdinalIgnoreCase))
                {
                    creators.Add(part);
                }
            }
        }
    }

    public static double WilsonLowerBound(double positives, double negatives, double z = 1.645)
    {
        var n = positives + negatives;
        if (n <= 0) return 0;
        var phat = positives / n;
        var z2 = z * z;
        var denom = 1.0 + z2 / n;
        var center = phat + z2 / (2.0 * n);
        var spread = z * Math.Sqrt((phat * (1.0 - phat) + z2 / (4.0 * n)) / n);
        return Math.Max(0.0, (center - spread) / denom);
    }
}
