using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using CsQuery;

namespace Bakabase.Service.Components.ResourceNaming;

// A baseline contains only regular episodes enumerated on the publisher's guide. Each entry links
// back to an official episode or season page. Catalog IDs identify the corresponding title record.
internal static class OfficialAnimeEpisodeCatalog
{
    private const string Dangers = "https://bokuyaba-anime.com/story/";
    private const string Kami = "https://kamierabi.com/episode/index.php";
    private const string Hero = "https://heroaca.com/episodes/";

    private static OfficialAnimeSeason Season(int season, string title, int mal, int year, int first, int last,
        Func<int, string> evidence) =>
        new(season, title, $"https://myanimelist.net/anime/{mal}", year,
            Enumerable.Range(first, last - first + 1)
                .Select(n => new OfficialAnimeEpisode(n - first + 1, n, evidence(n))).ToArray());

    // Publisher story/detail IDs for karte 1–25. The season two premiere is independently identified
    // in https://bokuyaba-anime.com/news/detail/?id=1113589 .
    private static readonly int[] DangersStoryIds = [1001178, 1001183, 1001184, 1001185, 1001191, 1001192,
        1001193, 1001194, 1001196, 1001197, 1001199, 1001201, 1001286, 1001287, 1001288, 1001294, 1001297,
        1001300, 1001303, 1001306, 1001312, 1001315, 1001317, 1001320, 1001323];

    private static string DangersEpisode(int n) => $"{Dangers}detail/?id={DangersStoryIds[n - 1]}";
    private static string KamiEpisode(int n) => $"https://kamierabi.com/episode/?ep={n}";

    private static OfficialAnimeSeason HeroSeason(int season, string slug, int mal, int year, int first, int last)
    {
        var title = season switch { 1 => "僕のヒーローアカデミア", 8 => "僕のヒーローアカデミア FINAL SEASON",
            _ => $"僕のヒーローアカデミア(第{season}期)" };
        return Season(season, title, mal, year, first, last, _ => $"{Hero}{slug}/");
    }

    internal static IReadOnlyList<OfficialAnimeSeries> Series { get; } =
    [
        new("僕の心のヤバイやつ", ["Boku no Kokoro no Yabai Yatsu", "The Dangers in My Heart", "我心里危险的东西", "我心裡的危險東西", "僕ヤバ"],
            [Season(1, "僕の心のヤバイやつ", 52578, 2023, 1, 12, DangersEpisode),
             Season(2, "僕の心のヤバイやつ(第2期)", 55690, 2024, 13, 25, DangersEpisode)]),
        // https://kamierabi.com/news/?p=262 identifies 13 as the premiere of season two.
        new("カミエラビ GOD.app", ["KamiErabi GOD.app", "KamiErabi", "カミエラビ", "神选", "神選", "神明选拔", "神明選拔"],
            [Season(1, "カミエラビ GOD.app", 54798, 2023, 1, 12, KamiEpisode),
             Season(2, "カミエラビ GOD.app シーズン2", 56967, 2024, 13, 24, KamiEpisode)]),
        new("僕のヒーローアカデミア", ["Boku no Hero Academia", "My Hero Academia", "我的英雄学院", "我的英雄學院"],
            [HeroSeason(1, "1st", 31964, 2016, 1, 13), HeroSeason(2, "2nd", 33486, 2017, 14, 38),
             HeroSeason(3, "3rd", 36456, 2018, 39, 63), HeroSeason(4, "4th", 38408, 2019, 64, 88),
             HeroSeason(5, "5th", 41587, 2021, 89, 113), HeroSeason(6, "6th", 49918, 2022, 114, 138),
             HeroSeason(7, "7th", 54789, 2024, 139, 159), HeroSeason(8, "final", 60098, 2025, 160, 170)])
    ];

    internal static IEnumerable<string> Pages(OfficialAnimeSeries series)
    {
        var evidence = new Uri(series.Seasons[0].Episodes[0].EvidenceUrl);
        return evidence.Host switch
        {
            "bokuyaba-anime.com" => [Dangers],
            "kamierabi.com" => [Kami],
            "heroaca.com" => series.Seasons.Select(s => s.Episodes[0].EvidenceUrl),
            _ => throw new InvalidDataException("Unregistered official guide site.")
        };
    }

    // Read the publisher's own numbering and season headings. A new season with no registered
    // work identity, an OVA and a decimal / compound episode number cannot enter a regular season.
    internal static IReadOnlyList<OfficialAnimeSeason> ReadPage(OfficialAnimeSeries series, string url, Stream stream)
    {
        using var reader = new StreamReader(stream);
        var document = CQ.CreateDocument(reader.ReadToEnd());
        var official = new Dictionary<int, SortedDictionary<int, string>>();
        var page = new Uri(url);
        var expected = series.Seasons.Where(s => url == Dangers || url == Kami || s.Episodes[0].EvidenceUrl == url).ToArray();
        if (expected.Length == 0) throw new InvalidDataException("Unregistered official season page.");

        void Add(int season, int absolute, string href)
        {
            if (!Uri.TryCreate(page, href, out var episode) || episode.Scheme != page.Scheme ||
                episode.Authority != page.Authority || episode.UserInfo.Length != 0) return;
            if (!official.TryGetValue(season, out var episodes)) official.Add(season, episodes = []);
            if (!episodes.TryAdd(absolute, episode.AbsoluteUri) && episodes[absolute] != episode.AbsoluteUri)
                throw new ConflictingEpisodeGuideException();
        }

        if (url == Dangers)
        {
            var season = 0;
            foreach (var anchor in document["a.p-story_card"].Reverse())
            {
                var text = new CQ(anchor).Find(".p-story_card__title").Text().Trim();
                if (text == "あらすじ") { season = 1; continue; }
                var header = Regex.Match(text, @"^第([1-9][0-9]?)期あらすじ$");
                if (header.Success) { season = int.Parse(header.Groups[1].Value, CultureInfo.InvariantCulture); continue; }
                var match = Regex.Match(text, @"^【karte([0-9]{1,3})】", RegexOptions.IgnoreCase);
                var href = anchor.GetAttribute("href");
                if (season > 0 && match.Success && Regex.IsMatch(href ?? "", @"^detail/\?id=[0-9]+$"))
                    Add(season, int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture), href!);
            }
        }
        else
        {
            foreach (var anchor in document["a[href]"])
            {
                var href = anchor.GetAttribute("href");
                if (!Uri.TryCreate(page, href, out var link) || link.Scheme != page.Scheme || link.Authority != page.Authority) continue;
                var text = new CQ(anchor).Text().Trim();
                if (url == Kami)
                {
                    if (!int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out var n) ||
                        link.AbsolutePath != "/episode/" || link.Query != $"?ep={n}") continue;
                    // This publisher has one combined list. Only its explicitly verified season ranges apply.
                    var season = expected.FirstOrDefault(s => s.Episodes.Any(e => e.AbsoluteNumber == n));
                    if (season != null) Add(season.Season, n, href!);
                }
                else
                {
                    var number = Regex.Match(text, @"^第\s*([0-9]{1,3})\s*話");
                    if (!number.Success || !link.AbsolutePath.StartsWith(page.AbsolutePath, StringComparison.Ordinal) ||
                        link.AbsolutePath.TrimEnd('/') == page.AbsolutePath.TrimEnd('/')) continue;
                    Add(expected.Single().Season, int.Parse(number.Groups[1].Value, CultureInfo.InvariantCulture), href!);
                }
            }
        }

        var result = new List<OfficialAnimeSeason>();
        foreach (var season in expected)
        {
            var first = season.Episodes[0].AbsoluteNumber!.Value;
            var last = season.Episodes[^1].AbsoluteNumber!.Value;
            // Missing markup or an incomplete listing uses the last verified copy. If the publisher
            // explicitly assigns a known episode to a different season, suspend suggestions for the series.
            if (official.Any(group => group.Key != season.Season && group.Value.Keys.Any(n => n >= first && n <= last)))
                throw new ConflictingEpisodeGuideException();
            if (!official.TryGetValue(season.Season, out var numbers))
                throw new InvalidDataException("Incomplete official episode guide.");
            if (series.Seasons.Where(s => s.Season != season.Season)
                .Any(s => s.Episodes.Any(e => e.AbsoluteNumber is { } n && numbers.ContainsKey(n))))
                throw new ConflictingEpisodeGuideException();
            if (season.Episodes.Any(e => !numbers.ContainsKey(e.AbsoluteNumber!.Value)))
                throw new InvalidDataException("Incomplete official episode guide.");
            if (numbers.Keys.First() != first ||
                series.Seasons.Any(s => s.Season > season.Season && s.Episodes[0].AbsoluteNumber <= numbers.Keys.Last()))
                throw new ConflictingEpisodeGuideException();
            if (numbers.Count != numbers.Keys.Last() - first + 1)
                throw new InvalidDataException("Numbering gap in official episode guide.");
            result.Add(season with {Episodes = numbers.Select(pair =>
                new OfficialAnimeEpisode(pair.Key - first + 1, pair.Key, pair.Value)).ToArray()});
        }
        return result;
    }
}

internal sealed class ConflictingEpisodeGuideException : Exception { }
