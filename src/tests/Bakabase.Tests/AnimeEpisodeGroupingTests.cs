using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Service.Components.ResourceNaming;

namespace Bakabase.Tests;

[TestClass]
public sealed class AnimeEpisodeGroupingTests
{
    private static readonly OfficialAnimeSeries Series = OfficialAnimeEpisodeCatalog.Series.Single(s => s.Title == "僕の心のヤバイやつ");
    private const string English = "Boku.no.Kokoro.no.Yabai.Yatsu";
    private static IReadOnlyList<AnimeGroup>? Groups(string name, params string[] paths) =>
        AnimeEpisodeGrouping.Suggest(new(name, true, paths), Series, null);

    [TestMethod]
    public void StaleS01LabelRequiresObservedOfficialBoundaryAndPreservesSourceNamesAndSidecars()
    {
        var a = English + ".S01E12.2023.1080p.mkv";
        var b = English + ".S01E13.2023.1080p.mkv";
        var sub = "Subs/" + Path.GetFileNameWithoutExtension(b) + ".ja.ass";
        var groups = Groups(Series.Title, a, b, sub, "Subs/01.en.srt", English + ".S00E01.mkv", "booklet.txt")!;
        var second = groups.Single(g => g.EpisodeGuide?.Season == 2);
        CollectionAssert.AreEquivalent(new[] {b, sub}, second.Paths);
        var guide = second.EpisodeGuide!;
        Assert.AreEqual(13, guide.FirstAbsoluteNumber);
        Assert.AreEqual(25, guide.LastAbsoluteNumber);
        var episode = guide.Episodes.Single();
        Assert.AreEqual(1, episode.Number);
        Assert.AreEqual(13, episode.AbsoluteNumber);
        Assert.AreEqual("releaseAbsolute", episode.Numbering);
        Assert.AreEqual(b, episode.Source);
        Assert.IsTrue(episode.EvidenceUrl.StartsWith("https://bokuyaba-anime.com/story/"));
        var extras = groups.Single(g => g.Work == null);
        CollectionAssert.AreEquivalent(new[] {"Subs/01.en.srt", English + ".S00E01.mkv", "booklet.txt"}, extras.Paths);
        Assert.IsNull(Groups("unregistered", "Other Show - 01.mkv", "Other Show - 14.mkv"));
    }

    [TestMethod]
    public void AbsoluteNumbersAndSeasonLocalNumbersUseDifferentEvidence()
    {
        var absolute = Groups(Series.Title + " 1-2期", English + " - 12.mkv", English + " - 13.mkv", English + " - 24.mkv")!;
        var second = absolute.Single(g => g.EpisodeGuide?.Season == 2).EpisodeGuide!;
        CollectionAssert.AreEqual(new[] {1, 12}, second.Episodes.Select(e => e.Number).ToArray());
        Assert.IsTrue(second.Episodes.All(e => e.Numbering == "absolute"));
        var local = Groups(Series.Title, "S01/12.mkv", "S02/01.mkv", "S02/02.mkv", "Subs/S02E01.en.srt")!;
        var s2 = local.Single(g => g.EpisodeGuide?.Season == 2);
        Assert.IsTrue(s2.Paths.Contains("Subs/S02E01.en.srt"));
        Assert.IsTrue(s2.EpisodeGuide!.Episodes.All(e => e.Numbering == "season"));
        Assert.AreEqual(14, s2.EpisodeGuide.Episodes[1].AbsoluteNumber);
        Assert.IsNull(Groups(Series.Title, English + ".S01E01.mkv", English + ".S01E02.mkv"));
    }

    [TestMethod]
    public void AmbiguityUnknownEpisodesAndSeasonDirectoryContradictionsDoNotOverrideSeason()
    {
        var singleton = Groups(Series.Title, English + ".S01E13.mkv")!;
        Assert.AreEqual("RN_EPISODE_AMBIGUOUS", singleton.Single().Note);
        var restricted = Groups(Series.Title + " S01", English + ".S01E12.mkv", English + ".S01E13.mkv")!;
        Assert.IsNull(restricted.Single().Work);
        var beyond = Groups(Series.Title + " 1-2期", English + " - 12.mkv", English + " - 13.mkv", English + " - 99.mkv")!;
        Assert.IsNull(beyond.Single().Work);
        var ambiguous = Groups(Series.Title, English + " - 12.mkv", English + " - 13.mkv")!;
        Assert.AreEqual("RN_EPISODE_AMBIGUOUS", ambiguous.Single().Note);
        var changedGuide = AnimeEpisodeGrouping.Suggest(new(Series.Title, true, [English + ".S01E13.mkv"]),
            Series with { Seasons = [] }, null);
        Assert.IsNull(changedGuide!.Single().Work);
    }

    [TestMethod]
    public void UnrelatedSpinOffsRangesAndTwoVideosSharingTheSameSubtitleStemStayUnassigned()
    {
        var common = English + ".S01E12";
        var paths = new[] {common + ".mkv", common + ".mp4", "Subs/" + common + ".ja.srt",
            English + ".S01E13.mkv", English + " Vigilantes - 13.mkv", English + ".S01E12-E13.mkv",
            English + ".S01E12.5.mkv", "Extras/" + English + ".S01E13.mkv"};
        var groups = Groups(Series.Title, paths)!;
        var mapped = groups.Where(g => g.EpisodeGuide != null).SelectMany(g => g.Paths).ToHashSet();
        CollectionAssert.AreEquivalent(new[] {common + ".mkv", common + ".mp4", English + ".S01E13.mkv"}, mapped.ToArray());
        CollectionAssert.AreEquivalent(paths, groups.SelectMany(g => g.Paths).ToArray());
        Assert.IsNull(AnimeEpisodeGrouping.FindSeries(new("Unrelated", true, ["One - 01.mkv"]), OfficialAnimeEpisodeCatalog.Series));
    }

    [TestMethod]
    public void FractionalEpisodesForeignFoldersAndExtrasCannotInheritAnOfficialWork()
    {
        var input = new[] {"S01/12.1080p.mkv", "S02/01.mkv", "S01/12.5.mkv", "S01/12-13.mkv",
            "Other Show/S02E02.mkv", "Other Show/S02E01.en.srt", "Extras/S02E01.en.srt",
            $"Subs/{English} Vigilantes.S02E01.en.srt", "Subs/S02E01.zh.srt"};
        var groups = Groups(Series.Title, input)!;
        CollectionAssert.AreEquivalent(new[] {"S01/12.1080p.mkv", "S02/01.mkv", "Subs/S02E01.zh.srt"},
            groups.Where(g => g.EpisodeGuide != null).SelectMany(g => g.Paths).ToArray());
        CollectionAssert.AreEquivalent(input, groups.SelectMany(g => g.Paths).ToArray());
        Assert.IsNull(Groups(Series.Title + " Vigilantes", English + ".S01E12.mkv", English + ".S01E13.mkv"));
        Assert.IsNull(AnimeEpisodeGrouping.FindLooseSeries(English + " Vigilantes.S01E13.mkv", OfficialAnimeEpisodeCatalog.Series));
    }

    [TestMethod]
    public void TwoCharacterTranslationCanIdentifyAnExactSeriesButNotALongerTitle()
    {
        var entry = new ResourceNamingEntry("神选", true, ["12.mkv", "13.mkv", "14.mkv"]);
        var guide = AnimeEpisodeGrouping.FindSeries(entry, OfficialAnimeEpisodeCatalog.Series);
        Assert.IsNotNull(guide);
        Assert.AreEqual("カミエラビ GOD.app", guide.Title);
        Assert.AreEqual(2, AnimeEpisodeGrouping.Suggest(entry, guide, null)!.Count(g => g.EpisodeGuide != null));
        Assert.IsNull(AnimeEpisodeGrouping.FindSeries(entry with {Name = "新神选传奇"}, OfficialAnimeEpisodeCatalog.Series));
        Assert.IsNotNull(AnimeEpisodeGrouping.FindLooseSeries("神選 - 13.mkv", OfficialAnimeEpisodeCatalog.Series));
    }

    [TestMethod]
    public void SubtitleSeasonDirectoryBeatsSameStemInAnotherSeasonAndAnExtrasCollectionKeepsItsMainEpisodes()
    {
        var input = new[] {"S01/01.mkv", "S02/S02E01.mkv", "S02/01.en.srt"};
        var result = Groups(Series.Title, input)!;
        Assert.IsTrue(result.Single(g => g.EpisodeGuide?.Season == 2).Paths.Contains("S02/01.en.srt"));
        var main = new[] {English + ".S01E12.10bit.mkv", English + ".S01E13.10bit.mkv"};
        var pack = Groups(Series.Title + " S01-S02 + OVA", [..main, "OVA/" + English + ".S01E13.mkv"])!;
        CollectionAssert.AreEquivalent(main, pack.Where(g => g.EpisodeGuide != null).SelectMany(g => g.Paths).ToArray());
        Assert.IsTrue(pack.Single(g => g.Work == null).Paths.Single().StartsWith("OVA/"));
    }

    [TestMethod]
    public void SelectingTheSeriesAsLibraryRootUsesTheSameBareEpisodesAsScanningItsParent()
    {
        var media = new[] {"12.mkv", "13.mkv", "14.mkv", "13.zh.ass"};
        var fromParent = new ResourceNamingEntry("神选", true, media);
        var guides = OfficialAnimeEpisodeCatalog.Series;
        var guide = AnimeEpisodeGrouping.FindSeries(fromParent, guides)!;
        var expected = AnimeEpisodeGrouping.Suggest(fromParent, guide, null)!.Single(g => g.EpisodeGuide?.Season == 2);
        var (_, entry) = AnimeEpisodeGrouping.LooseEntries("神选", [..media, "Foreign Anime - 01.mkv"], guides).Single();
        CollectionAssert.AreEquivalent(media, entry.Descendants.ToArray());
        var actual = AnimeEpisodeGrouping.Suggest(entry, guide, null)!.Single(g => g.EpisodeGuide?.Season == 2);
        CollectionAssert.AreEquivalent(expected.Paths, actual.Paths);
        CollectionAssert.AreEquivalent(new[] {"13.mkv", "14.mkv", "13.zh.ass"}, actual.Paths);
        Assert.IsFalse(AnimeEpisodeGrouping.LooseEntries("Unsorted", media, guides).Any());
        var bare = AnimeEpisodeGrouping.LooseEntries("Unsorted", [English + ".S01E13.mkv"], guides).Single();
        Assert.AreEqual("RN_EPISODE_AMBIGUOUS", AnimeEpisodeGrouping.Suggest(bare.Entry, bare.Series, null)!.Single().Note);
        var named = new[] {English + ".S01E12.mkv", English + ".S01E13.mkv"};
        foreach (var folder in new[] {"S01", "S00"})
        {
            var seasonFolder = AnimeEpisodeGrouping.LooseEntries(folder, named, guides).Single();
            Assert.AreEqual("RN_EPISODE_AMBIGUOUS", AnimeEpisodeGrouping.Suggest(seasonFolder.Entry, Series, null)!.Single().Note);
            Assert.AreEqual("RN_EPISODE_AMBIGUOUS", Groups(folder, named)!.Single().Note);
        }
        var spinoff = AnimeEpisodeGrouping.LooseEntries(Series.Title + " Vigilantes", named, guides).Single();
        Assert.IsNull(AnimeEpisodeGrouping.Suggest(spinoff.Entry, Series, null));
        var mixed = AnimeEpisodeGrouping.LooseEntries("Watched", [..named, "01.mkv", "Foreign Show - 01.mkv"], guides).Single();
        CollectionAssert.AreEquivalent(named, mixed.Entry.Descendants.ToArray());
        Assert.AreEqual(2, AnimeEpisodeGrouping.Suggest(mixed.Entry, mixed.Series, null)!.Count(g => g.EpisodeGuide != null));
    }
}
