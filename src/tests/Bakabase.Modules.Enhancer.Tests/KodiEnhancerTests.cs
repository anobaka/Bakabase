using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Components;
using Bakabase.Modules.Enhancer.Components.Enhancers.Kodi;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.TestKit.Utils;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.Enhancer.Tests;

/// <summary>
/// Runs the Kodi enhancer over real folders: which NFO it takes for a resource, and what it reads from it.
/// The samples under Kodi/ are the ones Kodi publishes (https://kodi.wiki/view/NFO_files).
/// </summary>
[TestClass]
public sealed class KodiEnhancerTests
{
    private static KodiEnhancer _enhancer = null!;
    private string _root = null!;

    [ClassInitialize]
    public static async Task ClassInit(TestContext _)
    {
        var sp = await TestServiceBuilder.BuildServiceProvider();
        _enhancer = new KodiEnhancer(sp.GetRequiredService<ILoggerFactory>(), sp.GetRequiredService<IFileManager>(), sp);
    }

    [TestInitialize]
    public void Setup() => _root = Directory.CreateTempSubdirectory("KodiEnhancerTests").FullName;

    [TestCleanup]
    public void Cleanup() => Directory.Delete(_root, true);

    #region Which NFO belongs to a file

    [TestMethod]
    public async Task File_TakesTheNfoWithItsName()
    {
        Write("S01E01.mkv", "S01E02.mkv");
        WriteNfo("S01E01.nfo", Episode("One"));
        WriteNfo("s01e02.NFO", Episode("Two"));
        WriteNfo("tvshow.nfo", Show("Show"));

        (await TitleOfFile("S01E02.mkv")).Should().Be("Two");
    }

    [TestMethod]
    public async Task File_WithoutItsOwnNfo_DoesNotBorrowTheOneOfANeighbour()
    {
        Write("S01E01.mkv", "S01E02.mkv");
        WriteNfo("S01E01.nfo", Episode("One"));

        var result = await Enhance("S01E02.mkv", isFile: true);

        result.Values.Should().BeNullOrEmpty();
        result.Logs.Should().Contain(l => l.Level == "Warning" && l.Message.Contains("S01E02.nfo"),
            "the log has to say which NFO was expected");
    }

    [TestMethod]
    public async Task File_DoesNotTakeTheNfoOfItsShow()
    {
        Write("S01E01.mkv");
        WriteNfo("tvshow.nfo", Show("Show"));

        (await TitleOfFile("S01E01.mkv")).Should().BeNull();
    }

    [TestMethod]
    public async Task File_TakesTheNfoOfTheWholeFolder()
    {
        Write("Film.2020.1080p.mkv", "Film.2020.1080p-trailer.mkv");
        WriteNfo("movie.nfo", Movie("Film"));

        (await TitleOfFile("Film.2020.1080p.mkv")).Should().Be("Film");
    }

    [TestMethod]
    public async Task File_OfAWorkInParts_TakesTheNfoWithoutThePartNumber()
    {
        Write("Film-cd1.mkv", "Film-cd2.mkv", "Other.mkv");
        WriteNfo("Film.nfo", Movie("Film"));
        WriteNfo("Other.nfo", Movie("Other"));

        (await TitleOfFile("Film-cd2.mkv")).Should().Be("Film");
    }

    [TestMethod]
    public async Task File_AloneInItsFolder_TakesTheOnlyNfo()
    {
        Write("Film.2020.1080p.mkv", "Film (2020)-poster.jpg", "Film.2020.1080p.srt");
        WriteNfo("Film (2020).nfo", Movie("Film"));

        (await TitleOfFile("Film.2020.1080p.mkv")).Should().Be("Film");

        // Another video could be the one the NFO is about.
        Write("Extra.mp4");
        (await TitleOfFile("Film.2020.1080p.mkv")).Should().BeNull();
    }

    [TestMethod]
    public async Task File_AloneInItsFolder_DoesNotTakeAnotherEpisode()
    {
        Write("S01E02.mkv");
        WriteNfo("S01E01.nfo", Episode("One"));

        (await TitleOfFile("S01E02.mkv")).Should().BeNull();
    }

    [TestMethod]
    public async Task File_WithTheNfoOfAReleaseGroup_TakesTheRealOne()
    {
        Write("Film.mkv");
        WriteNfo("Film.nfo", "▄▄▄ GROUP & FRIENDS ▄▄▄\n< http://www.imdb.com/title/tt0000001/?a=1&b=2 >");
        WriteNfo("movie.nfo", Movie("Film"));

        (await TitleOfFile("Film.mkv")).Should().Be("Film");
    }

    #endregion

    #region Which NFO belongs to a folder

    [TestMethod]
    public async Task Folder_OfAShow_TakesTheShow_NotItsFirstEpisode()
    {
        Write("Show/A Show S01E01.mkv");
        WriteNfo("Show/A Show S01E01.nfo", Episode("One"));
        WriteNfo("Show/tvshow.nfo", Show("A Show"));

        (await TitleOfFolder("Show")).Should().Be("A Show");
    }

    [DataTestMethod]
    [DataRow(1)]
    [DataRow(3)]
    public async Task Folder_OfASeason_DoesNotTakeOneOfItsEpisodes(int episodes)
    {
        for (var i = 1; i <= episodes; i++)
        {
            Write($"Show/Season 1/S01E0{i}.mkv");
            WriteNfo($"Show/Season 1/S01E0{i}.nfo", Episode($"Episode {i}"));
        }

        (await TitleOfFolder("Show/Season 1")).Should().BeNull();
    }

    [TestMethod]
    public async Task Folder_TakesTheNfoWithItsName()
    {
        WriteNfo("ABC-123/ABC-123-C.nfo", Movie("Another version"));
        WriteNfo("ABC-123/ABC-123.nfo", Movie("The work"));

        (await TitleOfFolder("ABC-123")).Should().Be("The work");
    }

    [TestMethod]
    public async Task Folder_TakesItsOnlyNfo()
    {
        Write("Some folder/Film.2020.1080p.mkv");
        WriteNfo("Some folder/Film.2020.1080p.nfo", Movie("Film"));

        (await TitleOfFolder("Some folder")).Should().Be("Film");
    }

    [DataTestMethod]
    [DataRow("ABC-123-cd1.nfo", "Film CD1", "ABC-123-cd2.nfo", "Film CD2", "Film CD1", DisplayName = "parts")]
    [DataRow("ABC-123.1080p.nfo", "Film", "ABC-123.2160p.nfo", "Film", "Film", DisplayName = "versions")]
    [DataRow("Film A.nfo", "Film A", "Film B.nfo", "Film B", null, DisplayName = "two works")]
    public async Task Folder_WithSeveralNfo_TakesOne_OnlyWhenTheyDescribeOneWork(string fileA, string titleA,
        string fileB, string titleB, string? expected)
    {
        WriteNfo($"Some folder/{fileA}", Movie(titleA));
        WriteNfo($"Some folder/{fileB}", Movie(titleB));

        (await TitleOfFolder("Some folder")).Should().Be(expected);
    }

    #endregion

    #region What is read

    [TestMethod]
    public async Task Episode_Sample()
    {
        var values = await ReadSample("episode");

        values[KodiEnhancerTarget.Title].Should().Be("Filmed Before a Live Studio Audience");
        values[KodiEnhancerTarget.ShowTitle].Should().Be("WandaVision");
        values[KodiEnhancerTarget.Season].Should().Be(1m);
        values[KodiEnhancerTarget.Episode].Should().Be(1m);
        values[KodiEnhancerTarget.Aired].Should().Be("2021-01-15");
        values[KodiEnhancerTarget.DateAdded].Should().Be("2021-02-02 11:57:44");
        values[KodiEnhancerTarget.Genres].Should().BeEquivalentTo(new[] { "Sci-Fi & Fantasy", "Mystery", "Drama" });
        values[KodiEnhancerTarget.Genre].Should().Be("Sci-Fi & Fantasy");
        values[KodiEnhancerTarget.Directors].Should().BeEquivalentTo(new[] { "Matt Shakman" });
        values[KodiEnhancerTarget.Credits].Should().BeEquivalentTo(new[] { "Jac Schaeffer" });
        values[KodiEnhancerTarget.Actors].Should().BeEquivalentTo(new[] { "Randall Park", "Kat Dennings" });
        values[KodiEnhancerTarget.UniqueIds].Should().BeEquivalentTo(new[] { "tt9601584", "1830976", "8042515" });
        values[KodiEnhancerTarget.Resume].Should().Be("0");

        // The sample has -1 for both, and nobody rated it.
        values.Should().NotContainKeys(KodiEnhancerTarget.DisplaySeason, KodiEnhancerTarget.DisplayEpisode,
            KodiEnhancerTarget.UserRating);
    }

    [TestMethod]
    public async Task SeveralEpisodesInOneFile_Sample()
    {
        var values = await ReadSample("multi-episode");

        values[KodiEnhancerTarget.Title].Should().Be("Grieve No More / Unaccompanied Fae / The World to Come");
        values[KodiEnhancerTarget.Episodes].As<List<string>>().Should()
            .Equal("Grieve No More", "Unaccompanied Fae", "The World to Come");
        values[KodiEnhancerTarget.Season].Should().Be(1m);
        values[KodiEnhancerTarget.Episode].Should().Be(5m);
    }

    [TestMethod]
    public async Task SeveralEpisodesInOneFile_AreKnownByTheFirstOne_WhateverTheirOrder()
    {
        var values = await Read(Episode("Ten", 10) + "\n" + Episode("Nine", 9));

        values[KodiEnhancerTarget.Title].Should().Be("Nine / Ten");
        values[KodiEnhancerTarget.Episode].Should().Be(9m);
    }

    [TestMethod]
    public async Task Show_Sample()
    {
        var values = await ReadSample("tvshow");

        values[KodiEnhancerTarget.Title].Should().Be("Star Trek: Discovery");
        values[KodiEnhancerTarget.Season].Should().Be(4m);
        values[KodiEnhancerTarget.Episode].Should().Be(55m);
        values[KodiEnhancerTarget.UserRating].Should().Be(6m);
        values[KodiEnhancerTarget.Genres].Should().BeEquivalentTo(new[] { "Science Fiction" });
        values[KodiEnhancerTarget.Actors].Should()
            .BeEquivalentTo(new[] { "Sonequa Martin-Green", "Doug Jones", "Jason Isaacs" });
        values[KodiEnhancerTarget.NamedSeasons].Should()
            .BeEquivalentTo(new[] { "Season 1", "Season 2", "Season 3", "Season 4" });
    }

    [TestMethod]
    public async Task Movie_Sample()
    {
        var values = await ReadSample("movie");

        values[KodiEnhancerTarget.Title].Should().Be("The King's Man");
        values[KodiEnhancerTarget.Year].Should().Be(2021m);
        values[KodiEnhancerTarget.UserRating].Should().Be(8m);
        values[KodiEnhancerTarget.Set].Should().Be("Kingsman Collection");
        values[KodiEnhancerTarget.Genres].Should().BeEquivalentTo(new[] { "Action" });
        values[KodiEnhancerTarget.Countries].Should().BeEquivalentTo(new[] { "United Kingdom", "USA" });
        values[KodiEnhancerTarget.Tags].Should().BeEquivalentTo(new[] { "BluRay", "duringcreditsstinger" });
        values[KodiEnhancerTarget.Credits].Should().BeEquivalentTo(new[] { "Matthew Vaughn", "Karl Gajdusek" });
        values[KodiEnhancerTarget.Actors].As<List<string>>().Should().HaveCount(5);
        values[KodiEnhancerTarget.IsDefaultVideoVersion].Should().Be(true);
        values[KodiEnhancerTarget.HasVideoExtras].Should().Be(false);
    }

    [TestMethod]
    public async Task Music_Samples()
    {
        var album = await ReadSample("album");
        album[KodiEnhancerTarget.Album].Should().Be("Greatest Hits, Volume I & Volume II");
        album[KodiEnhancerTarget.Themes].As<List<string>>().Should().HaveCount(9);
        // Written as 7.000000, which as text would be another value than 7.
        album[KodiEnhancerTarget.Rating].Should().Be(7m).And.Subject!.ToString().Should().Be("7");

        var artist = await ReadSample("artist");
        artist[KodiEnhancerTarget.Styles].As<List<string>>().Should().HaveCount(5);
        artist[KodiEnhancerTarget.Moods].As<List<string>>().Should().HaveCount(9);

        var musicVideo = await ReadSample("musicvideo");
        musicVideo[KodiEnhancerTarget.Directors].As<List<string>>().Should().HaveCount(4);
        musicVideo.Should().NotContainKey(KodiEnhancerTarget.Track, "-1 means unknown");
    }

    /// <summary>
    /// The layout OmniGet's TV library writes: a season for each year, and the month, day and a number as the episode.
    /// </summary>
    [TestMethod]
    public async Task Episode_OfAChannelAsAShow()
    {
        const string stem = "Channel/Season 2026/s2026.e100501 - A video";
        Write($"{stem}.mp4", $"{stem}-thumb.jpg");
        WriteNfo("Channel/tvshow.nfo", Show("Channel"));
        WriteNfo($"{stem}.nfo", """
            <?xml version="1.0" encoding="utf-8" standalone="yes"?>
            <episodedetails>
              <aired>2026-10-05</aired>
              <episode>100501</episode>
              <genre>Science</genre>
              <plot>Text</plot>
              <season>2026</season>
              <title>A video</title>
              <year>2026</year>
            </episodedetails>
            """);

        var values = ToValues(await Enhance($"{stem}.mp4", isFile: true));

        values[KodiEnhancerTarget.Title].Should().Be("A video");
        values[KodiEnhancerTarget.Season].Should().Be(2026m);
        values[KodiEnhancerTarget.Episode].Should().Be(100501m);
        values[KodiEnhancerTarget.Aired].Should().Be("2026-10-05");
        (await TitleOfFolder("Channel")).Should().Be("Channel");
        (await TitleOfFolder("Channel/Season 2026")).Should().BeNull();
    }

    /// <summary>
    /// Jellyfin and Emby write the aspect ratio as 16:9, and -1 where a show has no season of its own.
    /// </summary>
    [TestMethod]
    public async Task Jellyfin_MovieAndShow()
    {
        var movie = await Read("""
            <?xml version="1.0" encoding="utf-8" standalone="yes"?>
            <movie>
              <title>Film</title>
              <director>Director One</director>
              <director>Director Two</director>
              <rating>7.5</rating>
              <year>2020</year>
              <genre>Drama</genre>
              <genre>Comedy</genre>
              <actor><name>Actor</name><type>Actor</type><sortorder>0</sortorder></actor>
              <fileinfo><streamdetails><video><aspect>16:9</aspect><width>1920</width></video></streamdetails></fileinfo>
            </movie>
            """);
        movie[KodiEnhancerTarget.Title].Should().Be("Film");
        movie[KodiEnhancerTarget.Directors].Should().BeEquivalentTo(new[] { "Director One", "Director Two" });
        movie[KodiEnhancerTarget.Genres].Should().BeEquivalentTo(new[] { "Drama", "Comedy" });

        var show = await Read("""
            <tvshow>
              <title>Show</title>
              <country>Japan</country>
              <tag>favourite</tag>
              <season>-1</season>
              <episode>-1</episode>
            </tvshow>
            """, isFile: false);
        show[KodiEnhancerTarget.Countries].Should().BeEquivalentTo(new[] { "Japan" });
        show[KodiEnhancerTarget.Tags].Should().BeEquivalentTo(new[] { "favourite" });
        show.Should().NotContainKeys(KodiEnhancerTarget.Season, KodiEnhancerTarget.Episode);
    }

    [TestMethod]
    public async Task AValueThatCannotBeRead_CostsOnlyItself()
    {
        var values = await Read("""
            <movie>
              <title> Film </title>
              <year></year>
              <runtime>120min</runtime>
              <hasvideoextras>maybe</hasvideoextras>
              <genre></genre>
              <genre>Drama</genre>
              <genre>Drama</genre>
            </movie>
            """);

        values[KodiEnhancerTarget.Title].Should().Be("Film");
        values[KodiEnhancerTarget.Genres].As<List<string>>().Should().Equal("Drama");
        values.Should().NotContainKeys(KodiEnhancerTarget.Year, KodiEnhancerTarget.Runtime,
            KodiEnhancerTarget.HasVideoExtras);
    }

    [DataTestMethod]
    [DataRow("https://www.themoviedb.org/movie/1")]
    [DataRow("https://www.imdb.com/title/tt0000001/?a=1&b=2")]
    public async Task ALinkAfterTheItem_IsAllowed(string link)
    {
        (await Read($"{Movie("Film")}\n{link}"))[KodiEnhancerTarget.Title].Should().Be("Film");
    }

    /// <summary>
    /// When two targets are bound to one property the first value is stored, and a list must not lose to its first item.
    /// </summary>
    [TestMethod]
    public async Task ListsComeBeforeTheirFirstItem()
    {
        foreach (var sample in new[] { "episode", "tvshow", "movie" })
        {
            var targets = (await ReadSample(sample)).Keys.ToList();
            if (targets.Contains(KodiEnhancerTarget.Genre))
            {
                targets.IndexOf(KodiEnhancerTarget.Genres).Should().BeLessThan(targets.IndexOf(KodiEnhancerTarget.Genre));
            }

            if (targets.Contains(KodiEnhancerTarget.Director))
            {
                targets.IndexOf(KodiEnhancerTarget.Directors).Should()
                    .BeLessThan(targets.IndexOf(KodiEnhancerTarget.Director));
            }
        }
    }

    #endregion

    /// <summary>
    /// An interrupted run must not be recorded as a resource without an NFO, because that is never tried again.
    /// </summary>
    [TestMethod]
    public async Task Cancellation_IsNotAnEmptyResult()
    {
        Write("Film.mkv");
        WriteNfo("Film.nfo", Movie("Film"));

        await FluentActions.Awaiting(() => Enhance("Film.mkv", isFile: true, new CancellationToken(true)))
            .Should().ThrowAsync<OperationCanceledException>();
    }

    private static string Movie(string title) => $"<movie><title>{title}</title></movie>";
    private static string Show(string title) => $"<tvshow><title>{title}</title></tvshow>";

    private static string Episode(string title, int number = 1) =>
        $"<episodedetails><title>{title}</title><season>1</season><episode>{number}</episode></episodedetails>";

    private void Write(params string[] files)
    {
        foreach (var file in files)
        {
            WriteNfo(file, "");
        }
    }

    private void WriteNfo(string file, string content)
    {
        var path = Path.Combine(_root, file);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, content);
    }

    private async Task<EnhancementResult> Enhance(string path, bool isFile, CancellationToken ct = default) =>
        (await _enhancer.CreateEnhancements(new Resource { Path = Path.Combine(_root, path), IsFile = isFile },
            new EnhancerFullOptions { EnhancerId = (int)EnhancerId.Kodi }, new EnhancementLogCollector(), ct))!;

    private static Dictionary<KodiEnhancerTarget, object?> ToValues(EnhancementResult result) =>
        // Throws for a target with two values, which would be stored as one or the other.
        (result.Values ?? []).ToDictionary(v => (KodiEnhancerTarget)v.Target, v => v.Value);

    private async Task<string?> TitleOfFile(string path) =>
        ToValues(await Enhance(path, isFile: true)).GetValueOrDefault(KodiEnhancerTarget.Title) as string;

    private async Task<string?> TitleOfFolder(string path) =>
        ToValues(await Enhance(path, isFile: false)).GetValueOrDefault(KodiEnhancerTarget.Title) as string;

    private async Task<Dictionary<KodiEnhancerTarget, object?>> Read(string nfo, bool isFile = true)
    {
        if (isFile)
        {
            Write("item/item.mkv");
        }

        WriteNfo("item/item.nfo", nfo);
        return ToValues(await Enhance(isFile ? "item/item.mkv" : "item", isFile));
    }

    private Task<Dictionary<KodiEnhancerTarget, object?>> ReadSample(string name) =>
        Read(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Kodi", $"{name}.nfo")));
}
