using System.IO.Compression;
using System.Text;
using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Modules.AI.Components.Providers;
using Bakabase.Modules.AI.Models.Domain;
using Bakabase.Service.Components.ResourceNaming;

namespace Bakabase.Tests;

[TestClass]
public sealed class AnimeNamingTests
{
    private static readonly AnimeWork First = new("星の旅", "星之旅", "tv", 2019, "https://myanimelist.net/anime/1",
        "1", ["Voyage", "星之旅 第一季"]);
    private static readonly AnimeWork Sequel = new("星の旅 続", "星之旅 第二季", "tv", 2021, "https://myanimelist.net/anime/2",
        "2", ["Voyage", "Voyage: Second Season", "星之旅 第二季"]);
    private static readonly AnimeWork Film = new("劇場版 星の旅", "星之旅 剧场版", "movie", 2022, "https://myanimelist.net/anime/3",
        "3", ["Voyage Movie"]);
    private static AnimeTitleIndex Catalog => new([First, Sequel, Film], null);

    [TestMethod]
    public void OnlyNativeOrCompatibleLocalModelConfigurationsReceiveReleaseNames()
    {
        Assert.IsTrue(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.Ollama}));
        Assert.IsTrue(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.OpenAI, Endpoint = "http://host.docker.internal:11435/v1"}));
        Assert.IsTrue(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.OpenAI, Endpoint = "http://10.0.0.42:8080/v1"}));
        Assert.IsFalse(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.OpenAI}));
        Assert.IsFalse(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.OpenAI, Endpoint = "https://api.openai.com/v1"}));
        Assert.IsFalse(LocalModelEndpoint.IsConfiguredLocalLlm(new() {Kind = AiProviderKind.Ollama, Endpoint = "https://ollama.com"}));
    }

    [TestMethod]
    public void SharedAliasesRequireAnEditionAndAiCannotInventOne()
    {
        var catalog = Catalog;
        Assert.IsNull(catalog.Match("Voyage"));
        Assert.AreEqual(Sequel, catalog.Match("[字幕组][星之旅 第二季][01-12][1080P]"));
        Assert.AreEqual(Sequel, catalog.Match("Voyage.S02E05.Episode.Title.1080p"));
        Assert.AreEqual(Film, catalog.Match("Voyage Movie [1080p]"));
        Assert.IsNull(catalog.Match("Voyage.S03"));
        Assert.IsNull(catalog.Match("Voyage Movie.2019"));
        Assert.IsNull(catalog.Match("Unknown [1080p]", "Voyage Movie"));
        Assert.IsNull(AnimeRelease.Season("Final Season - 02 [1080p]"));
    }

    [TestMethod]
    public void CollectionKeepsSeasonDirectoriesFilmAndUnassignedExtrasDistinct()
    {
        var entry = new ResourceNamingEntry("Voyage S1+S2+Movie", true,
            ["S1/", "S1/01.mkv", "S2/", "S2/01.mkv", "Voyage Movie [1080p].mkv", "Extras/", "Extras/NCOP.mkv"]);
        var groups = AnimeGrouping.Groups(entry, Catalog);
        Assert.AreEqual(4, groups.Count);
        Assert.AreEqual(First, groups.Single(g => g.Paths.Contains("S1")).Work);
        Assert.AreEqual(Sequel, groups.Single(g => g.Paths.Contains("S2")).Work);
        Assert.AreEqual(Film, groups.Single(g => g.Paths.Contains("Voyage Movie [1080p].mkv")).Work);
        Assert.IsFalse(groups.Single(g => g.Paths.Contains("Extras")).AllowLookup);
    }

    [TestMethod]
    public void MixedLooseSeasonsCarryOnlyTheirOwnSubtitles()
    {
        var entry = new ResourceNamingEntry("Voyage", true, ["Voyage.S01E03.mkv", "Voyage.S01E03.zh.srt",
            "Voyage.S02E01.mkv", "Voyage.S02E02.mkv", "Voyage.S02E02.ass", "poster.jpg"]);
        var groups = AnimeGrouping.Groups(entry, Catalog);
        CollectionAssert.AreEquivalent(new[] { "Voyage.S01E03.mkv", "Voyage.S01E03.zh.srt" }, groups.Single(g => g.Work == First).Paths);
        CollectionAssert.AreEquivalent(new[] { "Voyage.S02E01.mkv", "Voyage.S02E02.mkv", "Voyage.S02E02.ass" }, groups.Single(g => g.Work == Sequel).Paths);
        Assert.IsNull(groups.Single(g => g.Paths.Contains("poster.jpg")).Work);
    }

    [TestMethod]
    public void FolderSeasonDisambiguatesUnnumberedEpisodeTitlesAndConflictsRequireReview()
    {
        var entry = new ResourceNamingEntry("星之旅 第二季", true, ["Voyage - 01.mkv", "Voyage - 02.mkv", "poster.jpg"]);
        var group = AnimeGrouping.Groups(entry, Catalog).Single();
        Assert.AreEqual(Sequel, group.Work);
        CollectionAssert.AreEqual(new[] { "" }, group.Paths);
        var other = new AnimeWork("別作品", null, "tv", 2021, "https://myanimelist.net/anime/4", null, ["Another Work"]);
        var catalog = new AnimeTitleIndex([First, other], null);
        var mismatch = AnimeGrouping.Groups(new("星の旅", true, ["Another Work - 01.mkv"]), catalog).Single();
        Assert.IsNull(mismatch.Work);
        Assert.IsFalse(mismatch.AllowLookup);
    }

    [TestMethod]
    public void SeasonInOneFileAndAbsoluteEpisodeNumbersCannotBeSplitIntoTwoClaimedSeasons()
    {
        var old = new AnimeWork("ワンパンマン", null, "tv", 2015, "old", null, ["One Punch Man"]);
        var newer = new AnimeWork("ワンパンマン(第3期)", null, "tv", 2025, "new", null,
            ["One Punch Man S3", "一拳超人 第三季"]);
        var catalog = new AnimeTitleIndex([old, newer], null);
        var result = AnimeGrouping.Groups(new("[HYSUB]ONE PUNCH MAN[GB_MP4]", true,
            ["[HYSUB]ONE PUNCH MAN S3[00v2].mp4", "[HYSUB]ONE PUNCH MAN[25].mp4",
             "[HYSUB]ONE PUNCH MAN[26].mp4"]), catalog);
        Assert.AreEqual(1, result.Count);
        Assert.IsNull(result.Single().Work);
        Assert.IsFalse(result.Single().AllowLookup);
    }

    [TestMethod]
    public void ABaseAliasCannotDiscardEditionQualifiersEvenWhenFilesUseOnlyTheBaseName()
    {
        var work = new AnimeWork("進撃の巨人", null, "tv", 2013, "original", null, ["Shingeki no Kyojin"]);
        var catalog = new AnimeTitleIndex([work], null);
        foreach (var folder in new[] {"進撃の巨人.The.Final.Season.Part.2", "進撃の巨人 The Final Season 完結編（前編）",
                     "進撃の巨人.Die.Neue.These", "進撃の巨人.-訣別譚-.1080P", "進撃の巨人.Shingeki.R2.1080p"})
        {
            Assert.IsNull(catalog.Match(folder, work.Title), folder);
            var result = AnimeGrouping.Groups(new(folder, true, ["[Team][Shingeki_no_Kyojin][76].mp4"]), catalog);
            Assert.IsTrue(result.All(g => g.Work == null), folder);
        }
        var film = new AnimeWork("星の旅 第1章", null, "movie", 2019, "film", null, ["Voyage"]);
        var episodes = AnimeGrouping.Groups(new("Voyage", true, ["Voyage [02 (26) ].mkv", "Voyage [03 (27) ].mkv"]),
            new AnimeTitleIndex([film], null));
        Assert.IsNull(episodes.Single().Work);
    }

    [TestMethod]
    public void FinishedNamesCanBeIdentifiedAgainAndAttributesFollowFolderOrder()
    {
        var name = string.Join(".", new[] {First.Title, First.Chinese!}.Concat(AnimeRelease.Attributes("Voyage S01 1080p", First)));
        Assert.AreEqual("星の旅.星之旅.2019.S01.1080p", name);
        Assert.AreEqual(First, Catalog.Match(name));
        CollectionAssert.AreEqual(new[] {"2019", "TV", "720p"}, AnimeRelease.Attributes("Voyage.720p", First));
        CollectionAssert.AreEqual(new[] {"2022", "Movie", "1080p"}, AnimeRelease.Attributes("Voyage Movie 1080p", Film));
        CollectionAssert.AreEqual(new[] {"2019", "S01", "HEVC"},
            AnimeRelease.Attributes("Voyage S01 1080p", First, "01 1080p HEVC", "02 720p HEVC"));
    }

    [TestMethod]
    [DataRow("Cyberpunk： Edgerunners.赛博朋克：边缘行者.2022.ONA.1080p.NF.DDP5.1", true)]
    [DataRow("星の旅.2019.S01", true)]
    [DataRow("劇場版 星の旅.2022.Movie.Blu-ray", true)]
    [DataRow("星の旅.2019.TV Special", true)]
    [DataRow("Voyage.S01.1080p", false)]
    [DataRow("[Team][Voyage][2019][TV][1080p]", false)]
    [DataRow("Voyage.2019.S01E03.1080p", false)]
    [DataRow("Voyage.S02.2021.1080p.WEB-DL", false)]
    public void OrganizedNamesRequireYearThenSeasonOrWorkType(string name, bool expected) =>
        Assert.AreEqual(expected, AnimeRelease.HasOrganizedFolderName(name));

    [TestMethod]
    public void CatalogJoinsRomanizationByIdAndUsesCanonicalTitleAndChineseFromTheSameRecord()
    {
        using var catalog = new MemoryStream(Encoding.UTF8.GetBytes("""
            {"items":[{"title":"氷菓","type":"tv","begin":"2012-04-22T15:30:00Z","titleTranslate":{"zh-Hans":["冰菓"]},"sites":[{"site":"mal","id":"12189"},{"site":"anidb","id":"8855"}]}]}
            """));
        using var compressed = new MemoryStream();
        using (var gzip = new GZipStream(compressed, CompressionMode.Compress, true))
            gzip.Write(Encoding.UTF8.GetBytes("""<animetitles><anime aid="8855"><title type="main" xml:lang="x-jat">Hyouka</title></anime></animetitles>"""));
        compressed.Position = 0;
        var index = new AnimeTitleIndex(AnimeTitleIndex.ReadWorks(catalog), AnimeTitleIndex.ReadAliases(compressed));
        var work = index.Match("[Group] Hyouka - 01 [BDRip 1080p]");
        Assert.IsNotNull(work);
        Assert.AreEqual("氷菓", work.Title);
        Assert.AreEqual("冰菓", work.Chinese);
        Assert.AreEqual("https://myanimelist.net/anime/12189", work.Url);
        Assert.IsNull(index.Match("[Group][Hyouka][25-48][1080p]"));
    }

    [TestMethod]
    public void LanguageOptionsAndTranslationsUseOnlyJoinedOfficialTitles()
    {
        using var catalog = new MemoryStream(Encoding.UTF8.GetBytes("""
            {"items":[{"title":"氷菓","type":"tv","titleTranslate":{"en":["Hyouka"],"zh-Hant":["冰菓"]},
              "sites":[{"site":"anidb","id":"8855"}]}]}
            """));
        using var compressed = new MemoryStream();
        using (var gzip = new GZipStream(compressed, CompressionMode.Compress, true))
            gzip.Write(Encoding.UTF8.GetBytes("""
                <animetitles>
                  <anime aid="8855">
                    <title type="official" xml:lang="en">Another English title</title>
                    <title type="official" xml:lang="fr">Titre français</title>
                    <title type="main" xml:lang="x-jat">Hyouka romaji</title>
                    <title type="official" xml:lang="x-jat">Romanization</title>
                    <title type="syn" xml:lang="es">Apodo</title>
                    <title type="short" xml:lang="de">HK</title>
                  </anime>
                  <anime aid="0001"><title type="official" xml:lang="it">Unrelated</title></anime>
                </animetitles>
                """));
        compressed.Position = 0;
        var index = new AnimeTitleIndex(AnimeTitleIndex.ReadWorks(catalog), AnimeTitleIndex.ReadAliases(compressed));
        var work = index.Match("Hyouka romaji")!;
        Assert.AreEqual("氷菓", work.Title);
        Assert.AreEqual("冰菓", work.Chinese);
        CollectionAssert.AreEquivalent(new[] {"en", "fr", "zh-Hant"}, index.Languages.ToArray());
        Assert.AreEqual("Hyouka", work.LocalizedTitles!["en"]);
        Assert.AreEqual("Titre français", work.LocalizedTitles["FR"]);
        Assert.AreEqual(work, index.Match("Titre français"));
    }
}
