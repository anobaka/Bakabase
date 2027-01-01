using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Bakabase.Tests;

/// <summary>
/// Integration coverage for CoverDiscoverer: locating a resource's cover image
/// from the file system — the named-"cover" priority, the artwork media managers
/// save in a folder or beside a file, first-image fallback, modify-time ordering,
/// and the empty/missing-path cases. The video and archive sources need
/// FfMpeg/real archives and are out of scope here.
/// </summary>
[TestClass]
public sealed class CoverDiscoveryTests
{
    private static CoverDiscoverer _discoverer = null!;
    private string _dir = null!;

    [ClassInitialize]
    public static async Task ClassInit(TestContext _)
    {
        var sp = await TestServiceBuilder.BuildServiceProvider();
        _discoverer = new CoverDiscoverer(
            sp.GetRequiredService<ILoggerFactory>(),
            sp.GetRequiredService<FfMpegService>());
    }

    [TestInitialize]
    public void Setup()
    {
        _dir = Path.Combine(
            Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)!,
            $"CoverDiscoveryTests.{Guid.NewGuid():N}");
        Directory.CreateDirectory(_dir);
    }

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_dir))
        {
            try { Directory.Delete(_dir, true); } catch { }
        }
    }

    private void Touch(string name) => File.WriteAllBytes(Path.Combine(_dir, name), Array.Empty<byte>());

    /// <summary>Writes files that are not empty: an empty one is a failed download, not artwork.</summary>
    private void Save(params string[] names)
    {
        foreach (var name in names)
        {
            var path = Path.Combine(_dir, name);
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllBytes(path, [1]);
        }
    }

    private async Task<string?> DiscoverName(string? name = null)
    {
        var result = await Discover(name == null ? _dir : Path.Combine(_dir, name));
        return result == null ? null : Path.GetRelativePath(_dir, result.Path).Replace('\\', '/');
    }

    private Task<Abstractions.Components.Cover.CoverDiscoveryResult?> Discover(
        string path, CoverSelectOrder order = CoverSelectOrder.FilenameAscending) =>
        _discoverer.Discover(path, order, useIconAsFallback: false, CancellationToken.None);

    [TestMethod]
    public async Task Discover_NonExistentPath_ReturnsNull()
    {
        Assert.IsNull(await Discover(Path.Combine(_dir, "does-not-exist")));
    }

    [TestMethod]
    public async Task Discover_DirectoryWithNamedCover_ReturnsIt()
    {
        Touch("cover.jpg");
        var result = await Discover(_dir);
        Assert.IsNotNull(result);
        Assert.IsTrue(result!.Path.EndsWith("cover.jpg", StringComparison.OrdinalIgnoreCase));
        Assert.IsFalse(result.IsVirtualPath);
    }

    [TestMethod]
    public async Task Discover_NamedCoverWins_OverOtherImages()
    {
        Touch("aaa.png");
        Touch("cover.jpg");
        var result = await Discover(_dir);
        Assert.IsNotNull(result);
        Assert.IsTrue(result!.Path.EndsWith("cover.jpg", StringComparison.OrdinalIgnoreCase));
    }

    [TestMethod]
    public async Task Discover_NoNamedCover_FallsBackToTheSingleImage()
    {
        Touch("photo.jpg");
        var result = await Discover(_dir);
        Assert.IsNotNull(result);
        Assert.IsTrue(result!.Path.EndsWith("photo.jpg", StringComparison.OrdinalIgnoreCase));
    }

    [TestMethod]
    public async Task Discover_FilenameAscending_PicksFirstImageInNaturalOrder()
    {
        Touch("10.jpg");
        Touch("2.jpg");

        var result = await Discover(_dir);

        Assert.IsNotNull(result);
        Assert.AreEqual("2.jpg", Path.GetFileName(result.Path));
    }

    [TestMethod]
    public async Task Discover_SingleImageFilePath_ReturnsThatFile()
    {
        Touch("picture.png");
        var result = await Discover(Path.Combine(_dir, "picture.png"));
        Assert.IsNotNull(result);
        Assert.IsTrue(result!.Path.EndsWith("picture.png", StringComparison.OrdinalIgnoreCase));
    }

    [TestMethod]
    public async Task Discover_NoImages_ReturnsNull()
    {
        Touch("readme.txt");
        Touch("notes.md");
        Assert.IsNull(await Discover(_dir));
    }

    [TestMethod]
    public async Task Discover_ModifyTimeDescendingOrder_PicksNewestImage()
    {
        Touch("older.jpg");
        Touch("newer.jpg");
        File.SetLastWriteTime(Path.Combine(_dir, "older.jpg"), new DateTime(2020, 1, 1));
        File.SetLastWriteTime(Path.Combine(_dir, "newer.jpg"), new DateTime(2024, 1, 1));

        var result = await Discover(_dir, CoverSelectOrder.FileModifyDtDescending);
        Assert.IsNotNull(result);
        Assert.IsTrue(result!.Path.EndsWith("newer.jpg", StringComparison.OrdinalIgnoreCase));
    }

    #region Artwork of a folder

    [DataTestMethod]
    [DataRow("poster.jpg")]
    [DataRow("folder.jpg")]
    [DataRow("Folder.JPG")]
    [DataRow("poster.webp")]
    [DataRow("Film (2020)-poster.jpg")]
    public async Task Discover_Folder_ArtworkWins_OverOtherImages(string artwork)
    {
        Save("backdrop.jpg", "Film (2020)-fanart.jpg", artwork, "extras/01.jpg");

        Assert.AreEqual(artwork, await DiscoverName());
    }

    [TestMethod]
    public async Task Discover_Folder_PrefersCover_ThenPoster_ThenFolder()
    {
        Save("Film-poster.jpg", "cover.jpg", "folder.jpg", "poster.jpg");
        Assert.AreEqual("cover.jpg", await DiscoverName());

        File.Delete(Path.Combine(_dir, "cover.jpg"));
        Assert.AreEqual("poster.jpg", await DiscoverName());

        File.Delete(Path.Combine(_dir, "poster.jpg"));
        Assert.AreEqual("folder.jpg", await DiscoverName());

        File.Delete(Path.Combine(_dir, "folder.jpg"));
        Assert.AreEqual("Film-poster.jpg", await DiscoverName());
    }

    [TestMethod]
    public async Task Discover_Folder_ItsOwnArtworkWins_OverTheCoverOfAPart()
    {
        Save("Album/cover.jpg");
        Assert.AreEqual("Album/cover.jpg", await DiscoverName());

        Save("folder.jpg");
        Assert.AreEqual("folder.jpg", await DiscoverName());
    }

    [TestMethod]
    public async Task Discover_Folder_ArtworkNamesMeanNothing_FurtherDown()
    {
        Save("001.jpg", "assets/folder.png", "assets/poster.png");

        Assert.AreEqual("001.jpg", await DiscoverName());
    }

    [TestMethod]
    public async Task Discover_Folder_SkipsWhatOnlyLooksLikeArtwork()
    {
        Touch("poster.jpg");
        // The icon of the folder, the back of a scanned book, and what macOS leaves on other file systems.
        Save("001.jpg", "back-cover.jpg", "folder.ico", "._001.jpg", "._cover.jpg", "._Film-poster.jpg");

        Assert.AreEqual("001.jpg", await DiscoverName());
    }

    #endregion

    #region Artwork of a file

    [DataTestMethod]
    [DataRow("Film-cover.jpg")]
    [DataRow("Film-poster.jpg")]
    [DataRow("Film.jpg")]
    [DataRow("Film-thumb.jpg")]
    [DataRow("film-THUMB.PNG")]
    public async Task Discover_File_TakesTheArtworkWithItsName(string artwork)
    {
        Touch("Film.mkv");
        Save("Film 2.mkv", "Film 2-poster.jpg", "Film-fanart.jpg", "backdrop.jpg", "poster.jpg", artwork);

        Assert.AreEqual(artwork, await DiscoverName("Film.mkv"));
    }

    [TestMethod]
    public async Task Discover_File_PrefersPoster_ThenItsName_ThenThumb()
    {
        Touch("Film.mkv");
        Save("Film-poster.jpg", "Film-thumb.jpg", "Film.jpg");
        Assert.AreEqual("Film-poster.jpg", await DiscoverName("Film.mkv"));

        File.Delete(Path.Combine(_dir, "Film-poster.jpg"));
        Assert.AreEqual("Film.jpg", await DiscoverName("Film.mkv"));

        File.Delete(Path.Combine(_dir, "Film.jpg"));
        Assert.AreEqual("Film-thumb.jpg", await DiscoverName("Film.mkv"));
    }

    [TestMethod]
    public async Task Discover_File_NameWithPatternCharacters()
    {
        const string name = "s2026.e100501 - [A] (video) {1} #2";
        Touch($"{name}.mp4");
        Save($"{name}-thumb.jpg");

        Assert.AreEqual($"{name}-thumb.jpg", await DiscoverName($"{name}.mp4"));
    }

    [TestMethod]
    public async Task Discover_File_DoesNotTakeTheArtworkOfANeighbour()
    {
        Touch("Film.mkv");
        Touch("Film 2.mkv");
        Save("Film 2-poster.jpg", "Film 2.jpg", "photo.jpg");

        Assert.IsNull(await DiscoverName("Film.mkv"));
    }

    [DataTestMethod]
    [DataRow("cover.jpg")]
    [DataRow("poster.jpg")]
    [DataRow("folder.jpg")]
    public async Task Discover_File_TakesTheArtworkOfTheFolder_OnlyWhenAloneInIt(string artwork)
    {
        Touch("Film.2020.1080p.mkv");
        Save("backdrop.jpg", "Film.2020.1080p.srt", "movie.nfo", artwork);
        Assert.AreEqual(artwork, await DiscoverName("Film.2020.1080p.mkv"));

        Touch("Another.mp4");
        Assert.IsNull(await DiscoverName("Film.2020.1080p.mkv"));
    }

    [TestMethod]
    public async Task Discover_File_SkipsArtworkThatCannotBeShown()
    {
        Touch("Film.mkv");
        Touch("Film-poster.jpg");
        Save("Film.ico", "Film-thumb.jpg");

        Assert.AreEqual("Film-thumb.jpg", await DiscoverName("Film.mkv"));
    }

    [TestMethod]
    public async Task Discover_ImageFile_IsItsOwnCover()
    {
        Save("photo.jpg", "photo-poster.jpg", "cover.jpg");

        Assert.AreEqual("photo.jpg", await DiscoverName("photo.jpg"));
    }

    #endregion
}
