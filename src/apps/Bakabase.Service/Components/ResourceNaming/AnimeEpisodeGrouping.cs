using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Bakabase.Modules.Acquisition.Renaming;

namespace Bakabase.Service.Components.ResourceNaming;

internal static class AnimeEpisodeGrouping
{
    private static Regex Pattern(string value) => new(value, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex MultiSeason = Pattern(@"(?:s(?:eason)?\s*)?[0-9]{1,2}\s*(?:[-~～+]|至)\s*(?:s(?:eason)?\s*)?[0-9]{1,2}\s*(?:期|季)|\b(?:s\d+|season\s*\d+)\s*[-~～+]\s*(?:s|season)?\d+");
    private static readonly Regex Special = Pattern(@"(?<![a-z])(?:ncop|nced|op|ed|pv|cm|ova|oad|oav|sp|specials?|trailer|recap|extras?|bonus|movie|the\s+movie|webisode|menu|sample)(?![a-z])|特典|特別編|特别篇|特別篇|番外|総集編|总集篇|劇場版|剧场版|映像特典");
    private static readonly Regex MultipleEpisodes = Pattern(@"(?:^\s*|s[0-9]{1,2}e|ep?\.?\s*|第|#|\[\s*| - )\d{1,3}\s*(?:[+&~～-]\s*(?:e|ep)?\s*\d|e\d|[.]\d{1,2}(?!\d|[ ._-]?bit\b)|\(\d+\))");
    private static readonly Regex Neutral = Pattern(@"^(?:(?:s(?:eason)?|disc|disk|cd|part|vol(?:ume)?)[ ._-]*\d{1,3}|第[一二三四五六七八九十\d]+[季期]|(?:\d{3,4}p|bd|web|bluray|bdrip|web-dl|hevc|avc|aac|flac|10bit)(?:[ ._-]+(?:\d{3,4}p|bd|web|bluray|bdrip|web-dl|hevc|avc|aac|flac|10bit))*|subtitles?|subs?|字幕|外挂字幕|en|ja|zh(?:-hans|-hant|-cn|-tw)?|chs|cht|jpn|eng)$");
    private static readonly Regex Bracket = Pattern(@"\[(?<field>[^][]+)\]|【(?<field>[^【】]+)】");
    private static readonly Regex ReleaseField = Pattern(@"^(?:[\d\s~+().-]+|(?:gb|big5|chs|cht|jpn|eng|ass|mp4|mkv|web|bd|hevc|avc|aac|flac|10bit|x26[45]|\d{3,4}[px]\d{0,4}|[a-f\d]{8})(?:[ ._/-]+(?:gb|big5|chs|cht|jpn|eng|ass|mp4|mkv|web|bd|hevc|avc|aac|flac|10bit|x26[45]|\d{3,4}[px]\d{0,4}|[a-f\d]{8}))*)$");
    private static readonly Regex Episode = Pattern(
        @"(?<![a-z0-9])s(?<s>\d{1,2})[ ._-]*e(?<n>\d{1,3})(?!\d)|(?<![a-z0-9])(?:ep(?:isode)?\s*[.#_-]?\s*|#)(?<n>\d{1,3})(?!\d)|第\s*(?<n>\d{1,3})\s*[話话集]|(?:\[\s*| - )(?<n>\d{1,3})(?:v\d+)?(?=\s*[\]\[(.]|\s|$)|^\s*(?<n>\d{1,3})(?:v\d+)?(?=$|[ .\[(])");
    private static readonly Regex Bare = Pattern(@"^\s*(?:\d{1,3}(?:v\d+)?|s\d{1,2}e\d{1,3}|ep(?:isode)?[. _-]*\d{1,3}|第\d+[集话話]|#\d{1,3}|\[\d{1,3}(?:v\d+)?\])(?:$|[ .\[(])");
    private sealed record FileNumber(string Path, int Number, int? Season, bool FolderSeason);
    private sealed record Entry(OfficialAnimeSeason Season, OfficialAnimeEpisode Episode);
    private sealed record Match(FileNumber File, Entry Entry, string Numbering);

    internal static OfficialAnimeSeries? FindSeries(ResourceNamingEntry entry, IReadOnlyList<OfficialAnimeSeries> guides)
    {
        if (!entry.IsDirectory) return null;
        var names = entry.Descendants.Where(AnimeGrouping.IsPlayable).Select(p => Path.GetFileNameWithoutExtension(p)).OfType<string>().ToArray();
        if (names.Length == 0) return null;
        var keys = names.Prepend(entry.Name).Select(AnimeRelease.Key).ToArray();
        var candidates = guides.Where(s =>
        {
            var aliases = s.Aliases.Prepend(s.Title).Select(AnimeRelease.Key).ToHashSet(StringComparer.Ordinal);
            if (aliases.Where(a => a.Length >= 3).Any(a => keys.Any(k => k.Contains(a, StringComparison.Ordinal)))) return true;
            var shortNames = aliases.Where(a => a.Length == 2 && keys.Any(k => k.Contains(a, StringComparison.Ordinal))).ToHashSet(StringComparer.Ordinal);
            return shortNames.Count > 0 && names.Prepend(entry.Name).Any(n => ExactSeries(n, shortNames));
        }).Take(2).ToArray();
        return candidates is [var only] ? only : null;
    }

    internal static OfficialAnimeSeries? FindLooseSeries(string file, IReadOnlyList<OfficialAnimeSeries> guides) =>
        FindNamedSeries(Path.GetFileNameWithoutExtension(file), guides);

    internal static OfficialAnimeSeries? FindNamedSeries(string name, IReadOnlyList<OfficialAnimeSeries> guides)
    {
        var key = AnimeRelease.Key(name);
        var candidates = guides.Where(s =>
        {
            var aliases = s.Aliases.Prepend(s.Title).Select(AnimeRelease.Key).ToHashSet(StringComparer.Ordinal);
            return aliases.Any(a => a.Length >= 2 && key.Contains(a, StringComparison.Ordinal)) && ExactSeries(name, aliases);
        }).Take(2).ToArray();
        return candidates is [var only] ? only : null;
    }

    internal static IEnumerable<(OfficialAnimeSeries Series, ResourceNamingEntry Entry)> LooseEntries(string directory,
        IReadOnlyList<string> files, IReadOnlyList<OfficialAnimeSeries> guides)
    {
        var enclosing = FindNamedSeries(directory, guides);
        var matches = files.Where(f => AnimeGrouping.IsPlayable(f) || AnimeGrouping.IsSubtitle(f))
            .Select(f => (File: f, Series: FindLooseSeries(f, guides) ?? (Bare.IsMatch(Path.GetFileNameWithoutExtension(f)) ? enclosing : null)));
        foreach (var bucket in matches.Where(p => p.Series != null).GroupBy(p => p.Series!))
        {
            var paths = bucket.Select(p => p.File).ToArray();
            if (paths.Any(AnimeGrouping.IsPlayable)) yield return (bucket.Key, new(directory, true, paths));
        }
    }

    internal static IReadOnlyList<AnimeGroup>? Suggest(ResourceNamingEntry entry, OfficialAnimeSeries series, AnimeTitleIndex? index)
    {
        bool pack = AnimeRelease.IsPack(entry.Name) || MultiSeason.IsMatch(entry.Name);
        bool includesExtras = Special.IsMatch(entry.Name);
        if (includesExtras && !MultiSeason.IsMatch(entry.Name)) return null;
        var aliases = series.Aliases.Prepend(series.Title).Concat(series.Seasons.Select(s => s.OriginalTitle))
            .Select(AnimeRelease.Key).ToHashSet(StringComparer.Ordinal);
        var sources = entry.Descendants.Where(p => !p.EndsWith('/')).ToArray();
        var collectionTitle = includesExtras ? Special.Replace(entry.Name, " ").Trim(' ', '+', '-', '.', '_') : entry.Name;
        bool namedFolder = ExactSeries(collectionTitle, aliases);
        if (!namedFolder && aliases.Any(a => a.Length >= 2 && AnimeRelease.Key(entry.Name).Contains(a, StringComparison.Ordinal))) return null;
        if (series.Seasons.Count > 0 && index?.Match(entry.Name) is { } other && series.Seasons.All(s => s.CatalogUrl != other.Url)) return null;
        if (series.Seasons.Count == 0 && namedFolder) return [new([""], entry.Name, null, false, "RN_EPISODE_AMBIGUOUS")];
        var numbers = new List<FileNumber>();
        bool folderConflict = false;
        var ambiguous = new HashSet<string>(StringComparer.Ordinal);
        var extras = new HashSet<string>(StringComparer.Ordinal);
        foreach (var path in sources.Where(AnimeGrouping.IsPlayable))
        {
            var stem = Path.GetFileNameWithoutExtension(path);
            if (Excluded(path)) { extras.Add(path); continue; }
            var folders = path.Split('/').SkipLast(1).Prepend(entry.Name).ToArray();
            bool known = TrustedContainers(path, aliases) && (ExactSeries(stem, aliases) ||
                Bare.IsMatch(stem) && !includesExtras && (namedFolder || folders.Any(f => ExactSeries(f, aliases))));
            if (!known) { ambiguous.Add(path); continue; }
            var stated = Number(stem);
            var seasonFolder = folders.Where(f => !MultiSeason.IsMatch(f) && !AnimeRelease.IsPack(f))
                .Select(AnimeRelease.Season).OfType<int>().Distinct().ToArray();
            var conflicting = seasonFolder.Length > 1 ||
                stated?.Season is { } season && seasonFolder is [var folder] && season != folder;
            if (stated == null || conflicting)
            {
                folderConflict |= conflicting;
                ambiguous.Add(path);
                continue;
            }
            var (number, hint) = stated.Value;
            if (number == 0 || hint == 0 || seasonFolder is [0]) { extras.Add(path); continue; }
            numbers.Add(new(path, number, hint ?? seasonFolder.Cast<int?>().FirstOrDefault(), seasonFolder.Length > 0));
        }
        if (numbers.Count == 0)
            return folderConflict ? [new([""], entry.Name, null, false, "RN_EPISODE_AMBIGUOUS")] : null;
        var entries = series.Seasons.SelectMany(s => s.Episodes.Select(e => new Entry(s, e))).ToArray();
        if (entries.Length == 0) return [new([""], entry.Name, null, false, "RN_EPISODE_AMBIGUOUS")];
        var absolute = entries.Where(e => e.Episode.AbsoluteNumber.HasValue).ToLookup(e => e.Episode.AbsoluteNumber!.Value);
        var local = entries.ToLookup(e => (e.Season.Season, e.Episode.Number));
        var identified = new List<Match>();
        bool suspect = folderConflict;
        foreach (var batch in numbers.GroupBy(f => f.Season))
        {
            var files = batch.ToArray();
            var byAbsolute = files.Select(f => Unique(absolute[f.Number])).ToArray();
            bool full = byAbsolute.All(e => e != null);
            bool crosses = HasBoundary(byAbsolute);
            if (batch.Key is { } season)
            {
                var bySeason = files.Select(f => Unique(local[(season, f.Number)])).ToArray();
                bool fitsSeason = bySeason.All(e => e != null);
                bool fitsSeriesInSeason = full && byAbsolute.All(e => e!.Season.Season == season);
                if (fitsSeason && (!fitsSeriesInSeason || bySeason.SequenceEqual(byAbsolute))) Add(bySeason, "season");
                else if (!fitsSeason && fitsSeriesInSeason) Add(byAbsolute, "absolute");
                // Some packs mark every episode S01E... . Override that label only across an observed, adjacent
                // official season boundary, with no contradicting season directory or competing numbering mode.
                else if (!fitsSeason && full && crosses && numbers.All(f => f.Season == season && !f.FolderSeason) &&
                    byAbsolute.Min(e => e!.Season.Season) == season)
                    Add(byAbsolute, "releaseAbsolute");
                else { suspect = true; ambiguous.UnionWith(files.Select(f => f.Path)); }
            }
            else
            {
                bool beyondLocal = files.Any(f => entries.All(e => e.Episode.Number != f.Number));
                if (full && crosses && (beyondLocal || pack)) Add(byAbsolute, "absolute");
                else
                {
                    suspect |= crosses || beyondLocal || pack;
                    ambiguous.UnionWith(files.Select(f => f.Path));
                }
            }
            void Add(Entry?[] mapped, string numbering)
            {
                for (var i = 0; i < files.Length; i++) identified.Add(new(files[i], mapped[i]!, numbering));
            }
        }
        if (!pack && !suspect && identified.Select(m => m.Entry.Season.Season).Distinct().Count() < 2) return null;
        if (identified.Count == 0)
            return [new([""], entry.Name, null, false, "RN_EPISODE_AMBIGUOUS")];

        var result = new List<AnimeGroup>();
        var perSeason = identified.GroupBy(m => m.Entry.Season).ToDictionary(g => g.Key, g =>
        {
            var season = g.Key;
            var work = index?.FindByUrl(season.CatalogUrl) ?? new AnimeWork(season.OriginalTitle, null, "tv", season.Year, season.CatalogUrl, null, []);
            var episodes = g.OrderBy(m => m.Entry.Episode.Number).ThenBy(m => m.File.Path, StringComparer.Ordinal).Select(m =>
                new ResourceNamingEpisodeMatch(m.File.Path, m.Entry.Episode.Number, m.Entry.Episode.AbsoluteNumber, m.Numbering, m.Entry.Episode.EvidenceUrl)).ToArray();
            var ordered = season.Episodes.OrderBy(e => e.Number).ToArray();
            bool continuous = ordered[0].AbsoluteNumber.HasValue && ordered.Select((e, i) =>
                e.Number == i + 1 && e.AbsoluteNumber == ordered[0].AbsoluteNumber + i).All(v => v);
            var guide = new ResourceNamingEpisodeGuide(series.Title, season.Season, continuous ? ordered[0].AbsoluteNumber : null,
                continuous ? ordered[^1].AbsoluteNumber : null, episodes);
            return new AnimeGroup(g.Select(m => m.File.Path).ToList(), $"S{season.Season:00}", work, false, "RN_EPISODE_GUIDE", guide);
        });
        result.AddRange(perSeason.OrderBy(p => p.Key.Season).Select(p => p.Value));
        foreach (var path in sources.Where(p => !AnimeGrouping.IsPlayable(p)))
        {
            var match = AnimeGrouping.IsSubtitle(path) ? Subtitle(path, identified, aliases) : null;
            if (match != null) perSeason[match.Entry.Season].Paths.Add(path);
            else extras.Add(path);
        }
        if (ambiguous.Count > 0) result.Add(new(ambiguous.Order(StringComparer.Ordinal).ToList(), entry.Name, null, false, "RN_EPISODE_AMBIGUOUS"));
        if (extras.Count > 0) result.Add(new(extras.Order(StringComparer.Ordinal).ToList(), entry.Name, null, false, "Unassigned companion file or folder"));
        return result;
    }

    private static Match? Subtitle(string path, List<Match> videos, HashSet<string> aliases)
    {
        if (Excluded(path) || !TrustedContainers(path, aliases)) return null;
        var stem = Path.GetFileNameWithoutExtension(path);
        var hints = path.Split('/').SkipLast(1).Where(f => !MultiSeason.IsMatch(f) && !AnimeRelease.IsPack(f))
            .Select(AnimeRelease.Season).OfType<int>().Distinct().ToArray();
        var parsed = Number(stem);
        if (hints.Length > 1 || hints is [var parent] && parsed?.Season is { } stated && stated != parent) return null;
        var same = videos.Where(m =>
        {
            var video = Path.GetFileNameWithoutExtension(m.File.Path);
            return stem.Equals(video, StringComparison.OrdinalIgnoreCase) || stem.StartsWith(video + ".", StringComparison.OrdinalIgnoreCase);
        }).Where(m => hints.Length == 0 || m.Entry.Season.Season == hints[0]).ToArray();
        var alongside = same.Where(m => Path.GetDirectoryName(m.File.Path) == Path.GetDirectoryName(path)).Take(2).ToArray();
        if (alongside.Length != 0) return alongside.Length == 1 ? alongside[0] : null;
        if (same.Length > 0) return same.Length == 1 ? same[0] : null;
        if ((!Bare.IsMatch(stem) && !ExactSeries(stem, aliases)) || parsed is not { } episode ||
            (episode.Season ?? hints.Cast<int?>().FirstOrDefault()) is not { } season) return null;
        var matches = videos.Where(m => m.Entry.Season.Season == season && m.Entry.Episode.Number == episode.Number).Take(2).ToArray();
        return matches.Length == 1 ? matches[0] : null;
    }

    private static Entry? Unique(IEnumerable<Entry> entries) => entries.Take(2).ToArray() is [var only] ? only : null;

    private static bool HasBoundary(Entry?[] rows)
    {
        var numbered = rows.OfType<Entry>().Where(e => e.Episode.AbsoluteNumber != null).ToLookup(e => e.Episode.AbsoluteNumber!.Value);
        return numbered.Any(g => g.Any(e => numbered[g.Key + 1].Any(next =>
            next.Season.Season == e.Season.Season + 1 && next.Episode.Number == 1)));
    }

    private static bool ExactSeries(string name, HashSet<string> aliases)
    {
        if (aliases.Count == 0) return false;
        var text = MultiSeason.Replace(name, " ");
        var core = AnimeRelease.Key(AnimeRelease.UnbracketedTitle(text));
        if (core.Length > 0)
        {
            foreach (var alias in aliases.Where(a => a.Length >= 2).OrderByDescending(a => a.Length))
                core = core.Replace(alias, "", StringComparison.Ordinal);
            return core.Length == 0 || core is "合集" or "全集" or "collection" && aliases.Any(a => AnimeRelease.Key(text).Contains(a, StringComparison.Ordinal));
        }
        var fields = Bracket.Matches(text).Select(m => m.Groups["field"].Value).ToArray();
        var matched = Array.FindLastIndex(fields, f => aliases.Contains(AnimeRelease.Key(f)));
        return matched >= 0 && fields.Skip(matched + 1).All(ReleaseField.IsMatch);
    }

    private static bool TrustedContainers(string path, HashSet<string> aliases) =>
        path.Split('/').SkipLast(1).All(dir => Neutral.IsMatch(dir) || ExactSeries(dir, aliases));

    private static bool Excluded(string path) => path.Split('/').Any(Special.IsMatch);

    private static (int Number, int? Season)? Number(string text)
    {
        var stem = text.Normalize(NormalizationForm.FormKC);
        if (MultipleEpisodes.IsMatch(stem)) return null;
        var markers = Episode.Matches(stem).ToArray();
        var numbers = markers.Select(m => int.Parse(m.Groups["n"].Value)).Distinct().ToArray();
        var seasons = markers.Where(m => m.Groups["s"].Success).Select(m => int.Parse(m.Groups["s"].Value)).Distinct().ToArray();
        return numbers is [var n] && seasons.Length <= 1 ? (n, seasons.Length == 1 ? seasons[0] : AnimeRelease.Season(stem)) : null;
    }
}
