using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Domain.Options;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Modules.RemoteAccess.Services;
using Bakabase.Service.Components;
using Bakabase.Service.Components.Access;
using Bakabase.Service.Components.Playback;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Controllers;
using Bakabase.TestKit.Implementations;
using Bakabase.TestKit.Utils;
using Bakabase.Tests.RemoteAccess.Service;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public sealed class MobilePhase1ApiTests
{
    private IServiceProvider _sp = null!;
    private string _tempDir = null!;

    [TestInitialize]
    public async Task Setup()
    {
        _sp = await TestServiceBuilder.BuildServiceProvider();
        _tempDir = TestServiceBuilder.NewTestDirectory();
        Directory.CreateDirectory(_tempDir);
    }

    [TestCleanup]
    public void Cleanup()
    {
        try
        {
            if (Directory.Exists(_tempDir)) Directory.Delete(_tempDir, true);
        }
        catch
        {
            // Ignore cleanup errors on temp fixtures.
        }
    }

    [TestMethod]
    public async Task ConsumptionProgress_Upsert_InProgress_And_Delete_Work()
    {
        var svc = _sp.GetRequiredService<IResourceConsumptionProgressService>();

        var saved = await svc.Upsert(new ResourceConsumptionProgressDbModel
        {
            ResourceId = 42,
            ItemKey = "/anime/ep01.mkv",
            MediaType = MediaType.Video,
            PositionSeconds = 320.5,
            DurationSeconds = 1440,
            Completed = false
        });
        Assert.AreEqual(42, saved.ResourceId);
        Assert.AreEqual(320.5, saved.PositionSeconds);

        // Upsert updates existing row without duplicating.
        await svc.Upsert(new ResourceConsumptionProgressDbModel
        {
            ResourceId = 42,
            ItemKey = "/anime/ep02.mkv",
            MediaType = MediaType.Video,
            PositionSeconds = 600,
            DurationSeconds = 1440,
            Completed = false
        });
        await svc.Upsert(new ResourceConsumptionProgressDbModel
        {
            ResourceId = 43,
            ItemKey = "/comic/vol1.cbz",
            MediaType = MediaType.Image,
            PageIndex = 12,
            TotalPages = 32,
            ReadingMode = "rtl",
            Completed = true
        });

        var inProgress = await svc.GetInProgress(10, includeCompleted: false);
        Assert.AreEqual(1, inProgress.Count);
        Assert.AreEqual(42, inProgress[0].ResourceId);
        Assert.AreEqual("/anime/ep02.mkv", inProgress[0].ItemKey);

        var all = await svc.GetInProgress(10, includeCompleted: true);
        Assert.AreEqual(2, all.Count);

        var byIds = await svc.GetByResourceIds([42, 43, 999]);
        Assert.AreEqual(2, byIds.Count);

        await svc.DeleteByResourceId(42);
        Assert.IsNull(await svc.GetByResourceId(42));
    }

    [TestMethod]
    public async Task MediaManifest_Classifies_NestedZipChapters_And_Matches_SidecarSubtitles()
    {
        var resourceDir = Path.Combine(_tempDir, "mixed-work");
        Directory.CreateDirectory(resourceDir);
        await File.WriteAllBytesAsync(Path.Combine(resourceDir, "ep01.mkv"), [0, 1, 2, 3]);
        await File.WriteAllTextAsync(Path.Combine(resourceDir, "ep01.zh.srt"), "1\n00:00:01,000 --> 00:00:02,000\nHi");
        await File.WriteAllBytesAsync(Path.Combine(resourceDir, "track01.flac"), [4, 5, 6]);
        await File.WriteAllBytesAsync(Path.Combine(resourceDir, "page10.jpg"), [0xFF, 0xD8, 0xFF]);
        await File.WriteAllBytesAsync(Path.Combine(resourceDir, "page2.jpg"), [0xFF, 0xD8, 0xFF]);

        // Nested comic archive inside the directory resource.
        var zipPath = Path.Combine(resourceDir, "vol1.cbz");
        using (var archive = ZipFile.Open(zipPath, ZipArchiveMode.Create))
        {
            AddZipEntry(archive, "img10.png", [0x89, 0x50, 0x4E, 0x47]);
            AddZipEntry(archive, "img2.png", [0x89, 0x50, 0x4E, 0x47]);
        }

        var resourceSvc = _sp.GetRequiredService<IResourceService>();
        await resourceSvc.AddOrPutRange([new Resource { Path = resourceDir, IsFile = false }]);
        var resourceId = (await resourceSvc.GetAll()).First().Id;

        var manifestSvc = _sp.GetRequiredService<ResourceMediaManifestService>();
        var manifest = await manifestSvc.BuildAsync(resourceId, CancellationToken.None);
        Assert.IsNotNull(manifest);
        Assert.IsTrue(manifest.HasLocalPath);

        // Loose images chapter + nested cbz chapter, both naturally sorted.
        Assert.AreEqual(2, manifest.ImageChapters.Count);
        Assert.IsNull(manifest.ImageChapters[0].ArchivePath);
        CollectionAssert.AreEqual(
            new[] { "page2.jpg", "page10.jpg" },
            manifest.ImageChapters[0].Pages.Select(p => p.DisplayName).ToArray());

        Assert.IsNotNull(manifest.ImageChapters[1].ArchivePath);
        CollectionAssert.AreEqual(
            new[] { "img2.png", "img10.png" },
            manifest.ImageChapters[1].Pages.Select(p => p.DisplayName).ToArray());
        Assert.IsTrue(manifest.ImageChapters[1].Pages.All(p => p.IsArchiveEntry && p.Delivery == "play" && !p.Seekable));

        // Video with matched sidecar subtitle.
        Assert.AreEqual(1, manifest.Videos.Count);
        Assert.AreEqual("raw", manifest.Videos[0].Delivery);
        Assert.IsTrue(manifest.Videos[0].Seekable);
        Assert.AreEqual(1, manifest.Videos[0].Subtitles.Count);
        Assert.AreEqual("ep01.zh.srt", manifest.Videos[0].Subtitles[0].DisplayName);
        Assert.AreEqual("zh", manifest.Videos[0].Subtitles[0].LanguageHint);

        // Audio detected cleanly.
        Assert.AreEqual(1, manifest.Audios.Count);
        Assert.AreEqual("track01.flac", manifest.Audios[0].DisplayName);
    }

    [TestMethod]
    public async Task DirectZipFastPath_ListsAndExtractsUnencryptedCbzWithoutSevenZip()
    {
        var cbzPath = Path.Combine(_tempDir, "chapter.cbz");
        var payload = Encoding.UTF8.GetBytes("hello-comic-page");
        using (var archive = ZipFile.Open(cbzPath, ZipArchiveMode.Create))
        {
            AddZipEntry(archive, "sub/01.jpg", payload);
        }

        // Construct with null SevenZipService so only the direct ZipFile fast path can succeed.
        var compressed = new CompressedFileService(null!, NullLogger<CompressedFileService>.Instance);
        var entries = await compressed.GetCompressFileEntries(cbzPath, CancellationToken.None);
        Assert.AreEqual(0, entries.Code);
        Assert.AreEqual(1, entries.Data!.Count);
        Assert.AreEqual("sub/01.jpg", entries.Data[0].Path);

        using var extracted = await compressed.ExtractOneEntry(cbzPath, "sub/01.jpg", CancellationToken.None);
        Assert.IsNotNull(extracted);
        CollectionAssert.AreEqual(payload, extracted.ToArray());
    }

    [TestMethod]
    public async Task ServerInfo_And_PairingCode_IncludePasswordFlag_And_QrPayload()
    {
        var sessions = new InstanceAccessSessions(_tempDir, TimeProvider.System);
        var httpContext = new DefaultHttpContext();
        var setResult = sessions.ChangePassword(httpContext, null, "secret123", disable: false);
        Assert.AreEqual(InstanceAccessSessions.Result.Success, setResult);

        var options = new TestBOptionsManager<RemoteAccessOptions>(new RemoteAccessOptions
        {
            ServerId = "srv-qr-test",
            Mode = RemoteAccessMode.Enabled,
            RequirePairing = true
        });
        var access = new RemoteAccessService(
            options,
            new RemoteAccessDefaults(RemoteAccessMode.Enabled),
            new RemoteAccessHostInfo("2.5.0"),
            new FakeListeningAddresses("http://0.0.0.0:34567"),
            NullLogger<RemoteAccessService>.Instance);
        var devices = new RemoteDeviceService(
            new RemoteDeviceStore(new FakeDataDirectory(_tempDir)));
        var controller = new RemoteAccessController(
            access, devices, new RemoteConnectionRegistry(),
            new NoOpNotificationService(), new PairingRequestRateLimiter())
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };

        var infoRsp = await controller.GetServerInfo(sessions);
        Assert.IsTrue(infoRsp.Data!.RequirePairing);
        Assert.IsTrue(infoRsp.Data.PasswordProtected);

        var codeRsp = await controller.IssuePairingCode();
        Assert.AreEqual("srv-qr-test", codeRsp.Data!.ServerId);
        Assert.IsFalse(string.IsNullOrWhiteSpace(codeRsp.Data.QrPayload));
        StringAssert.StartsWith(codeRsp.Data.QrPayload!, "bakabase://pair?");
        StringAssert.Contains(codeRsp.Data.QrPayload!, $"code={codeRsp.Data.Code}");
    }

    [TestMethod]
    public void DartConstantsGenerator_EmitsExpectedEnumClasses()
    {
        var dart = BakabaseDartConstantsGenerator.Generate();
        StringAssert.Contains(dart, "abstract final class ResourceAdditionalItem");
        StringAssert.Contains(dart, "abstract final class PropertyPool");
        StringAssert.Contains(dart, "abstract final class ResourceSearchSortableProperty");
        StringAssert.Contains(dart, "abstract final class MediaType");
        StringAssert.Contains(dart, "abstract final class ServerProtocolConstants");
    }

    private static void AddZipEntry(ZipArchive archive, string path, byte[] bytes)
    {
        var entry = archive.CreateEntry(path);
        using var stream = entry.Open();
        stream.Write(bytes, 0, bytes.Length);
    }

    private sealed class FakeListeningAddresses(params string[] addresses) : Bakabase.Modules.RemoteAccess.Abstractions.Components.IListeningAddressProvider
    {
        public System.Collections.Generic.IReadOnlyList<string> GetListeningAddresses() => addresses;
    }

    private sealed class FakeDataDirectory(string path) : Bakabase.Modules.RemoteAccess.Abstractions.Components.IRemoteAccessDataDirectory
    {
        public string Path => path;
        public string Ensure()
        {
            Directory.CreateDirectory(path);
            return path;
        }
    }

    private sealed class NoOpNotificationService : Bakabase.Modules.Notification.Abstractions.Services.INotificationService
    {
        public Task<Bakabase.Modules.Notification.Abstractions.Models.Domain.NotificationRecord> CreateAsync(
            Bakabase.Modules.Notification.Abstractions.Models.Input.NotificationCreationInputModel input) =>
            throw new NotImplementedException();
        public Task<Bootstrap.Models.ResponseModels.SearchResponse<Bakabase.Modules.Notification.Abstractions.Models.Domain.NotificationRecord>> SearchAsync(
            Bakabase.Modules.Notification.Abstractions.Models.Input.NotificationSearchInputModel model) =>
            throw new NotImplementedException();
        public Task<int> GetUnreadCountAsync() => Task.FromResult(0);
        public Task MarkAsReadAsync(int[]? ids) => Task.CompletedTask;
        public Task DeleteAsync(int[] ids) => Task.CompletedTask;
        public Task ClearReadAsync() => Task.CompletedTask;
    }
}
