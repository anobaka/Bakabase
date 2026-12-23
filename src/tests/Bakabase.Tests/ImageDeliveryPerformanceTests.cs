using System;
using System.IO;
using System.IO.Compression;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.Service.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace Bakabase.Tests;

[TestClass]
public sealed class ImageDeliveryPerformanceTests
{
    private string _directory = null!;

    private sealed class CountingCompressedFileService(string? sevenZipPath = null)
        : CompressedFileService(null!, NullLogger<CompressedFileService>.Instance)
    {
        protected override string? GetSevenZipExecutable() => sevenZipPath;
    }

    [TestInitialize]
    public void Setup()
    {
        _directory = Path.Combine(Path.GetTempPath(), $"ImageDeliveryPerf.{Guid.NewGuid():N}");
        Directory.CreateDirectory(_directory);
    }

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_directory))
        {
            Directory.Delete(_directory, true);
        }
    }

    private static FileController CreateFileController(CompressedFileService? compressedFileService = null,
        string? ifNoneMatch = null, string? range = null)
    {
        var controller = new FileController(
            null!, null!, compressedFileService ?? new CountingCompressedFileService(), null!, null!,
            null!, null!, NullLogger<FileController>.Instance, null!, null!, null!, null!, null!,
            null!, null!, null!, null!)
        {
            ControllerContext = new ControllerContext {HttpContext = new DefaultHttpContext()}
        };
        if (ifNoneMatch != null) controller.Request.Headers.IfNoneMatch = ifNoneMatch;
        if (range != null) controller.Request.Headers.Range = range;
        return controller;
    }

    private static ToolController CreateToolController(CompressedFileService? compressedFileService = null,
        string? ifNoneMatch = null)
    {
        var controller = new ToolController(null!, compressedFileService ?? new CountingCompressedFileService())
        {
            ControllerContext = new ControllerContext {HttpContext = new DefaultHttpContext()}
        };
        if (ifNoneMatch != null) controller.Request.Headers.IfNoneMatch = ifNoneMatch;
        return controller;
    }

    private static async Task<byte[]> ReadStreamResultAsync(IActionResult result)
    {
        Assert.IsInstanceOfType<FileStreamResult>(result);
        await using var stream = ((FileStreamResult) result).FileStream;
        using var output = new MemoryStream();
        await stream.CopyToAsync(output);
        return output.ToArray();
    }

    [TestMethod]
    public async Task PlayImage_EmitsValidatorHeaders_AndReturns304OnRevalidation()
    {
        var path = Path.Combine(_directory, "photo.png");
        using (var img = new Image<Rgba32>(4, 4, new Rgba32(10, 20, 30)))
        {
            await img.SaveAsPngAsync(path);
        }

        var first = CreateFileController();
        var firstResult = await first.Play(path);
        var bytes = await ReadStreamResultAsync(firstResult);
        Assert.IsTrue(bytes.Length > 0);

        var etag = first.Response.Headers.ETag.ToString();
        Assert.IsTrue(etag.StartsWith("W/\"play-1-"));
        Assert.AreEqual("private, no-cache", first.Response.Headers.CacheControl.ToString());
        Assert.IsFalse(string.IsNullOrEmpty(first.Response.Headers.LastModified));

        var second = CreateFileController(ifNoneMatch: etag);
        var secondResult = await second.Play(path);
        Assert.IsInstanceOfType<StatusCodeResult>(secondResult);
        Assert.AreEqual(StatusCodes.Status304NotModified, ((StatusCodeResult) secondResult).StatusCode);

        // Missing file returns clean 404 instead of throwing.
        File.Delete(path);
        var missing = CreateFileController(ifNoneMatch: etag);
        Assert.IsInstanceOfType<NotFoundResult>(await missing.Play(path));
    }

    [TestMethod]
    public async Task PlayImage_SupportsAvifAndTranscodesTiffToWebp()
    {
        var avifPath = Path.Combine(_directory, "sample.avif");
        await File.WriteAllBytesAsync(avifPath, [0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70]);

        var avifController = CreateFileController();
        var avifResult = await avifController.Play(avifPath);
        Assert.IsInstanceOfType<FileStreamResult>(avifResult);
        Assert.AreEqual("image/avif", ((FileStreamResult) avifResult).ContentType);
        await ((FileStreamResult) avifResult).FileStream.DisposeAsync();

        var tiffPath = Path.Combine(_directory, "scan.tif");
        using (var img = new Image<Rgba32>(8, 6, new Rgba32(200, 100, 50)))
        {
            await img.SaveAsTiffAsync(tiffPath);
        }

        var tiffController = CreateFileController();
        var tiffResult = await tiffController.Play(tiffPath);
        Assert.IsInstanceOfType<FileStreamResult>(tiffResult);
        Assert.AreEqual("image/webp", ((FileStreamResult) tiffResult).ContentType);
        var webpBytes = await ReadStreamResultAsync(tiffResult);
        Assert.IsTrue(webpBytes.Length > 12);
        Assert.AreEqual((byte) 'R', webpBytes[0]);
        Assert.AreEqual((byte) 'I', webpBytes[1]);
        Assert.AreEqual((byte) 'F', webpBytes[2]);
        Assert.AreEqual((byte) 'F', webpBytes[3]);
    }

    [TestMethod]
    public async Task StandardZipArchive_ExtractsInProcessWithout7z_AndHonors304OnPlayAndThumbnail()
    {
        var zipPath = Path.Combine(_directory, "album.zip");
        byte[] pngBytes;
        using (var img = new Image<Rgba32>(320, 240, new Rgba32(40, 120, 220)))
        using (var ms = new MemoryStream())
        {
            await img.SaveAsPngAsync(ms);
            pngBytes = ms.ToArray();
        }

        using (var archive = ZipFile.Open(zipPath, ZipArchiveMode.Create))
        {
            var entry = archive.CreateEntry("chapter1/01.png");
            await using var entryStream = entry.Open();
            await entryStream.WriteAsync(pngBytes);
        }

        // Passing null for 7z path proves extraction runs strictly in-process.
        var service = new CountingCompressedFileService(sevenZipPath: null);
        var archiveImagePath = $"{zipPath}!chapter1/01.png";

        var playFirst = CreateFileController(service);
        var extracted = await ReadStreamResultAsync(await playFirst.Play(archiveImagePath));
        CollectionAssert.AreEqual(pngBytes, extracted);

        var playTag = playFirst.Response.Headers.ETag.ToString();
        Assert.IsTrue(playTag.StartsWith("W/\"play-1-"));

        var playCached = CreateFileController(service, ifNoneMatch: playTag);
        var playNotModified = await playCached.Play(archiveImagePath);
        Assert.IsInstanceOfType<StatusCodeResult>(playNotModified);
        Assert.AreEqual(StatusCodes.Status304NotModified, ((StatusCodeResult) playNotModified).StatusCode);

        var thumbFirst = CreateToolController(service);
        var thumbBytes = await ReadStreamResultAsync(await thumbFirst.GetThumbnail(archiveImagePath, 96, 96));
        Assert.IsTrue(thumbBytes.Length > 0);
        var thumbTag = thumbFirst.Response.Headers.ETag.ToString();

        // Second request with a null service proves 304 short-circuits BEFORE extraction!
        var thumbRevalidated = CreateToolController(compressedFileService: null, ifNoneMatch: thumbTag);
        var thumb304 = await thumbRevalidated.GetThumbnail(archiveImagePath, 96, 96);
        Assert.IsInstanceOfType<StatusCodeResult>(thumb304);
        Assert.AreEqual(StatusCodes.Status304NotModified, ((StatusCodeResult) thumb304).StatusCode);
    }

    [TestMethod]
    public async Task ResizedThumbnail_CachesAndInvalidatesWhenSourceFileChanges()
    {
        var path = Path.Combine(_directory, "big.png");
        using (var img = new Image<Rgba32>(400, 300, new Rgba32(255, 0, 0)))
        {
            await img.SaveAsPngAsync(path);
        }

        var first = CreateToolController();
        var bytes1 = await ReadStreamResultAsync(await first.GetThumbnail(path, 96, 96));

        var second = CreateToolController();
        var bytes2 = await ReadStreamResultAsync(await second.GetThumbnail(path, 96, 96));
        CollectionAssert.AreEqual(bytes1, bytes2);

        // Replace file with different color and timestamp; cache key must invalidate immediately.
        using (var img = new Image<Rgba32>(400, 300, new Rgba32(0, 255, 0)))
        {
            await img.SaveAsPngAsync(path);
        }
        File.SetLastWriteTimeUtc(path, File.GetLastWriteTimeUtc(path).AddSeconds(2));

        var third = CreateToolController();
        var bytes3 = await ReadStreamResultAsync(await third.GetThumbnail(path, 96, 96));
        CollectionAssert.AreNotEqual(bytes1, bytes3);
    }
}
