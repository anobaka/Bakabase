using System.Reflection;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.App.SingleInstance;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Federation.Security;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Components.Federation.MetadataReplicas;
using Bakabase.Service.Components.ServerData;
using Bakabase.TestKit.Utils;
using Bakabase.Tests.Federation;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Tests;

[TestClass]
public sealed class CacheManagementTests
{
    private const string Epoch = "library-one";

    private readonly string _dataDir = Path.Combine(Path.GetTempPath(),
        "bakabase-cache-data-" + Guid.NewGuid().ToString("N"));

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_dataDir)) Directory.Delete(_dataDir, true);
    }

    [TestMethod]
    public async Task Managed_cache_operations_are_allowlisted_validated_and_exempt_from_metadata_refresh_barrier()
    {
        var api = DispatchProxy.Create<IManagedServerService, ManagedLibraryTests.ManagementWire>();
        var wire = (ManagedLibraryTests.ManagementWire)(object)api;
        var tempDir = Path.Combine(Path.GetTempPath(), "bakabase-cache-mgmt-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);
        try
        {
            var store = new MetadataReplicaStore(tempDir);
            var registry = new MetadataReplicaRegistry(new TestFederationDataDir(tempDir));
            var replicas = new MetadataReplicaCoordinator(api, store, registry);
            var manager = new ManagedLibraryService(api, new ManagedLibraryTests.Identity(), replicas);

            // Invalid cache type (including vestigial ResourceMarkers = 4) must be rejected.
            foreach (var invalid in new[]
                     {
                         new ManagedLibraryRequest(Epoch, "deleteAllResourceCache", Query: new() { ["type"] = ["4"] }),
                         new ManagedLibraryRequest(Epoch, "deleteAllResourceCache", Query: new() { ["type"] = ["0"] }),
                         new ManagedLibraryRequest(Epoch, "deleteResourceCacheByMediaLibrary", Id: 0,
                             Query: new() { ["type"] = ["1"] }),
                         new ManagedLibraryRequest(Epoch, "getCacheOverview", Query: new() { ["bad"] = ["1"] })
                     })
            {
                await Assert.ThrowsExactlyAsync<FederationAccessException>(() =>
                    manager.ExecuteAsync("source-a", invalid, default));
            }
            Assert.IsTrue(wire.Calls.IsEmpty);

            // Valid overview read + maintenance operations must execute cleanly and NOT mark metadataPending.
            var overviewResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "getCacheOverview", Query: new() { ["forceStorageRefresh"] = ["true"] }),
                default);
            Assert.AreEqual(200, overviewResp.StatusCode);
            Assert.AreEqual("/cache?forceStorageRefresh=true&managedLibraryEpoch=library-one",
                wire.Calls.Last().Path);

            var clearLibResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "deleteResourceCacheByMediaLibrary", Id: 5,
                    Query: new() { ["type"] = ["1"] }), default);
            Assert.AreEqual("/cache/media-library/5/type/1?managedLibraryEpoch=library-one",
                wire.Calls.Last().Path);
            Assert.IsFalse(clearLibResp.Body.Contains("metadataPending", StringComparison.Ordinal));

            var clearAllResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "deleteAllResourceCache", Query: new() { ["type"] = ["2"] }),
                default);
            Assert.AreEqual("/cache/type/2?managedLibraryEpoch=library-one", wire.Calls.Last().Path);
            Assert.IsFalse(clearAllResp.Body.Contains("metadataPending", StringComparison.Ordinal));

            var rebuildResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "rebuildResourceCache"), default);
            Assert.AreEqual("/cache/rebuild?managedLibraryEpoch=library-one", wire.Calls.Last().Path);
            Assert.AreEqual(HttpMethod.Post, wire.Calls.Last().Method);
            Assert.IsFalse(rebuildResp.Body.Contains("metadataPending", StringComparison.Ordinal));

            var clearTempResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "clearTemporaryCache"), default);
            Assert.AreEqual("/cache/temporary?managedLibraryEpoch=library-one", wire.Calls.Last().Path);
            Assert.IsFalse(clearTempResp.Body.Contains("metadataPending", StringComparison.Ordinal));

            var clearAiResp = await manager.ExecuteAsync("source-a",
                new ManagedLibraryRequest(Epoch, "clearExpiredAiCache"), default);
            Assert.AreEqual("/cache/ai/expired?managedLibraryEpoch=library-one", wire.Calls.Last().Path);
            Assert.IsFalse(clearAiResp.Body.Contains("metadataPending", StringComparison.Ordinal));

            // Older server returning 404 on new maintenance route maps to ManagementUpdateRequired (409).
            wire.WriteResponse = new(404, "application/json", "{}");
            var upgrade = await Assert.ThrowsExactlyAsync<FederationAccessException>(() =>
                manager.ExecuteAsync("source-a", new ManagedLibraryRequest(Epoch, "clearTemporaryCache"), default));
            Assert.AreEqual("ManagementUpdateRequired", upgrade.ErrorCode);
        }
        finally
        {
            Directory.Delete(tempDir, true);
        }
    }

    [TestMethod]
    public async Task Cache_overview_excludes_vestigial_markers_deduplicates_totals_and_delete_removes_disk_thumbnails()
    {
        // Thumbnails are named after resource ids. In the data directory all tests share, a test that deletes
        // its own resource 11 would also remove the file checked here.
        var provider = await TestServiceBuilder.BuildServiceProvider(services =>
            services.AddSingleton<IFileManager>(new ImageDisposalTests.TestFileManager(_dataDir)));
        await using var lifetime = (IAsyncDisposable)provider;
        using var scope = provider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
        var resources = scope.ServiceProvider.GetRequiredService<IResourceService>();
        var fileManager = scope.ServiceProvider.GetRequiredService<IFileManager>();

        db.MediaLibrariesV2.AddRange(
            new() { Id = 1, Name = "LibA", Paths = "[]" },
            new() { Id = 2, Name = "LibB", Paths = "[]" });
        db.ResourcesV2.AddRange(
            new() { Id = 10, Path = "/media/shared", IsFile = false },
            new() { Id = 11, Path = "/media/unfiled", IsFile = false });
        db.MediaLibraryResourceMappings.AddRange(
            new() { MediaLibraryId = 1, ResourceId = 10 },
            new() { MediaLibraryId = 2, ResourceId = 10 });
        db.ResourceCaches.AddRange(
            new ResourceCacheDbModel
            {
                ResourceId = 10,
                CoverPaths = "data/covers/local/10.jpg",
                PlayableFilePaths = "/media/shared/ep1.mp4",
                CachedTypes = ResourceCacheType.Covers | ResourceCacheType.PlayableFiles | ResourceCacheType.ResourceMarkers
            },
            new ResourceCacheDbModel
            {
                ResourceId = 11,
                CoverPaths = "data/covers/local/11.jpg",
                CachedTypes = ResourceCacheType.Covers
            });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        var thumb10 = fileManager.GetLocalCoverPathWithoutExtension(10) + ".jpg";
        var thumb11 = fileManager.GetLocalCoverPathWithoutExtension(11) + ".jpg";
        Directory.CreateDirectory(Path.GetDirectoryName(thumb10)!);
        await File.WriteAllBytesAsync(thumb10, [1, 2, 3]);
        await File.WriteAllBytesAsync(thumb11, [4, 5, 6]);

        var overview = await resources.GetCacheOverview();
        // Resource 10 belongs to both LibA and LibB, but TotalResourceCount must be deduplicated (2, not 3).
        Assert.AreEqual(2, overview.TotalResourceCount);
        Assert.AreEqual(2, overview.TotalResourceCacheCountMap[(int)ResourceCacheType.Covers]);
        Assert.AreEqual(1, overview.TotalResourceCacheCountMap[(int)ResourceCacheType.PlayableFiles]);
        Assert.IsFalse(overview.TotalResourceCacheCountMap.ContainsKey((int)ResourceCacheType.ResourceMarkers));
        Assert.IsTrue(overview.MediaLibraryCaches.All(m =>
            !m.ResourceCacheCountMap.ContainsKey((int)ResourceCacheType.ResourceMarkers)));
        Assert.IsNotNull(overview.UnassociatedCaches);
        Assert.IsFalse(overview.UnassociatedCaches!.ResourceCacheCountMap.ContainsKey((int)ResourceCacheType.ResourceMarkers));

        // Clearing cover cache for LibA deletes resource 10's thumbnail on disk and clears CoverPaths.
        await resources.DeleteResourceCacheByMediaLibraryIdAndCacheType(1, ResourceCacheType.Covers);
        Assert.IsFalse(File.Exists(thumb10));
        Assert.IsTrue(File.Exists(thumb11));

        // Clearing all cover cache deletes remaining thumbnail 11 on disk.
        await resources.DeleteAllResourceCacheByCacheType(ResourceCacheType.Covers);
        Assert.IsFalse(File.Exists(thumb11));
        var after = await resources.GetCacheOverview();
        Assert.AreEqual(0, after.TotalResourceCacheCountMap[(int)ResourceCacheType.Covers]);
        Assert.AreEqual(1, after.TotalResourceCacheCountMap[(int)ResourceCacheType.PlayableFiles]);
    }

    [TestMethod]
    public void First_run_setup_persists_selected_language_for_initial_app_boot()
    {
        var root = ServerSetupSession.Canonical(Path.Combine(Path.GetTempPath(),
            "bakabase-setup-lang-" + Guid.NewGuid().ToString("N")));
        var anchor = Path.Combine(root, "anchor");
        Directory.CreateDirectory(anchor);
        try
        {
            var attempt = DataDirectoryLock.TryAcquire(anchor);
            Assert.IsTrue(attempt.Acquired);
            using var dataLock = attempt.Lock!;
            using var session = new ServerSetupSession(anchor, anchor, false, dataLock);

            var result = session.Commit(new ServerSetupSession.SetupRequest
            {
                Operation = "initialize",
                TargetPath = anchor,
                Language = "en"
            }, session.Token);

            Assert.IsFalse(result.RequiresRestart);
            var languageFile = Path.Combine(anchor, ServerSetupSession.PendingLanguageFileName);
            Assert.IsTrue(File.Exists(languageFile));
            Assert.AreEqual("en-US", File.ReadAllText(languageFile).Trim());
            session.Monitoring?.Dispose();
        }
        finally
        {
            Directory.Delete(root, true);
        }
    }

    private sealed class TestFederationDataDir(string root) : IFederationDataDirectory
    {
        public string Path => root;
        public string Ensure() { Directory.CreateDirectory(root); return root; }
    }
}
