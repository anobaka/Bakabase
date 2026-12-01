using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.Tests;

/// <summary>
/// Coverage for the <c>HasLocalPath</c> internal property — the searchable form of
/// "this resource is known to Bakabase but has no local files yet" (an uninstalled Steam
/// game, a work the user intends to acquire). Two things must hold: the property tells the
/// two kinds of resource apart, and it says the same thing whether the inverted index is
/// ready or the search falls back to a full scan.
/// </summary>
[TestClass]
public sealed class ResourceHasLocalPathSearchTests
{
    private string _testRoot = null!;
    private IServiceProvider _sp = null!;
    private Property _hasLocalPathProperty = null!;

    [TestInitialize]
    public async Task Setup()
    {
        _sp = await TestServiceBuilder.BuildServiceProvider();
        _testRoot = Path.Combine(
            Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)!,
            $"ResourceHasLocalPathSearchTests.{DateTime.Now:yyyyMMddHHmmssfff}.{Guid.NewGuid():N}");
        Directory.CreateDirectory(_testRoot);
    }

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_testRoot))
        {
            try { Directory.Delete(_testRoot, true); } catch { }
        }
    }

    /// <summary>
    /// Creates <paramref name="materializedNames"/> as on-disk directory resources, then adds one
    /// resource with no path at all — the shape <see cref="ResourceSyncService"/> already persists
    /// for an external source entry whose files are not downloaded yet.
    /// </summary>
    private async Task Seed(params string[] materializedNames)
    {
        foreach (var n in materializedNames)
        {
            Directory.CreateDirectory(Path.Combine(_testRoot, n));
        }

        await _sp.GetRequiredService<IPathMarkService>().Add(new PathMark
        {
            Path = _testRoot,
            Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer,
                Layer = 1,
                FsTypeFilter = PathFilterFsType.Directory
            }),
            Priority = 100
        });
        await _sp.GetRequiredService<ResourceSyncService>().SyncResources(
            ResourceSource.PathMark, null, null, new PauseToken(), CancellationToken.None);

        await _sp.GetRequiredService<IResourceService>().AddOrPutRange([
            new Resource
            {
                Path = null,
                IsFile = false,
                Status = ResourceStatus.Active,
                DisplayName = "unmaterialized-work",
                FileCreatedAt = DateTime.Now,
                FileModifiedAt = DateTime.Now,
                SourceLinks =
                [
                    new ResourceSourceLink
                    {
                        Source = ResourceSource.DLsite,
                        SourceKey = "RJ00000001"
                    }
                ]
            }
        ]);

        var internalProps = await _sp.GetRequiredService<IPropertyService>().GetProperties(PropertyPool.Internal);
        _hasLocalPathProperty = internalProps.First(p => p.Id == (int)InternalProperty.HasLocalPath);
    }

    private ResourceSearchFilter HasLocalPathFilter(SearchOperation op, object? value = null)
        => new()
        {
            PropertyPool = PropertyPool.Internal,
            PropertyId = (int)InternalProperty.HasLocalPath,
            Operation = op,
            DbValue = value,
            Property = _hasLocalPathProperty
        };

    private static ResourceSearch SearchWith(ResourceSearchFilter filter)
        => new()
        {
            PageSize = 100,
            Group = new ResourceSearchFilterGroup
            {
                Combinator = SearchCombinator.And,
                Filters = [filter]
            }
        };

    private async Task<List<int>> SearchIds(ResourceSearchFilter filter)
    {
        var resp = await _sp.GetRequiredService<IResourceService>().Search(SearchWith(filter));
        return resp.Data!.Select(r => r.Id).OrderBy(i => i).ToList();
    }

    private async Task RebuildIndex()
    {
        var index = _sp.GetRequiredService<IResourceSearchIndexService>();
        await index.RebuildAllAsync(CancellationToken.None);
        await index.WaitForReadyAsync(TimeSpan.FromSeconds(10));
    }

    [TestMethod]
    public async Task ConfirmedMissingFilesCanBeFoundBeforeAndAfterIndexing()
    {
        await Seed("still-here", "gone");
        Directory.Delete(Path.Combine(_testRoot, "gone"));
        var mark = (await _sp.GetRequiredService<IPathMarkService>().GetAll()).Single();
        await _sp.GetRequiredService<IPathMarkService>().MarkAsPending(mark.Id);
        await _sp.GetRequiredService<ResourceSyncService>().SyncResources(ResourceSource.PathMark,
            null, null, new PauseToken(), CancellationToken.None);
        var missing = (await _sp.GetRequiredService<IResourceService>().GetAll()).Single(r => r.FilesMissing);
        var props = await _sp.GetRequiredService<IPropertyService>().GetProperties(PropertyPool.Internal);
        var filter = new ResourceSearchFilter { PropertyId = (int) InternalProperty.FilesMissing,
            PropertyPool = PropertyPool.Internal, Operation = SearchOperation.Equals, DbValue = true,
            Property = props.Single(p => p.Id == (int) InternalProperty.FilesMissing) };
        CollectionAssert.AreEqual(new[] {missing.Id}, await SearchIds(filter));
        await RebuildIndex();
        CollectionAssert.AreEqual(new[] {missing.Id}, await SearchIds(filter));
    }

    [TestMethod]
    public async Task MarkCoverageUsesCurrentRulesWithAndWithoutAnIndexAndAcrossPages()
    {
        await Seed("alpha", "beta");
        var resources = _sp.GetRequiredService<IResourceService>();
        var marks = _sp.GetRequiredService<IPathMarkService>();
        var original = (await marks.GetAll()).Single();
        var rows = await resources.GetAll();
        var alpha = rows.Single(r => r.FileName == "alpha").Id;
        var beta = rows.Single(r => r.FileName == "beta").Id;
        var external = rows.Single(r => !r.HasLocalPath).Id;
        var markProperty = (await _sp.GetRequiredService<IPropertyService>().GetProperties(PropertyPool.Internal))
            .Single(p => p.Id == (int) InternalProperty.HasResourceMark);
        var noMark = new ResourceSearchFilter
        {
            PropertyPool = PropertyPool.Internal, PropertyId = markProperty.Id, Property = markProperty,
            Operation = SearchOperation.Equals, DbValue = false
        };
        CollectionAssert.AreEquivalent(new[] {external}, await SearchIds(noMark));
        await RebuildIndex();
        CollectionAssert.AreEquivalent(new[] {external}, await SearchIds(noMark));

        await marks.Add(new PathMark { Path = Path.Combine(_testRoot, "beta"), Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig { MatchMode = PathMatchMode.Layer, Layer = 0 }) });
        await marks.SoftDelete(original.Id);
        // No resource has been removed or reindexed, and both still have a PathMark source link.
        // The remaining mark covers only beta; the original's stale effects must not claim alpha.
        var search = SearchWith(noMark);
        search.PageSize = 1;
        var first = await resources.Search(search);
        Assert.AreEqual(2, first.TotalCount);
        search.PageIndex = 2;
        var second = await resources.Search(search);
        CollectionAssert.AreEquivalent(new[] {alpha, external}, first.Data.Concat(second.Data).Select(r => r.Id).ToArray());
        CollectionAssert.AreEquivalent(new[] {alpha, external}, await resources.GetAllIds(search));

        search.Group!.Groups = [new ResourceSearchFilterGroup
        {
            Combinator = SearchCombinator.Or, Filters = [HasLocalPathFilter(SearchOperation.Equals, true)]
        }];
        CollectionAssert.AreEquivalent(new[] {alpha}, await resources.GetAllIds(search));
        var exporter = (IResourceSearchIndexExportService)_sp.GetRequiredService<IResourceSearchIndexService>();
        var exported = await exporter.ReadIndexEntriesAsync([alpha, beta]);
        Assert.AreEqual("false", exported[alpha].Single(p => p.Pool == PropertyPool.Internal && p.PropertyId == markProperty.Id).ValueKey);
        Assert.AreEqual("true", exported[beta].Single(p => p.Pool == PropertyPool.Internal && p.PropertyId == markProperty.Id).ValueKey);
    }

    [TestMethod]
    public async Task CoverageTracksExtensionGroupAndNestedBoundaryChangesWithoutScanningFiles()
    {
        var marks = _sp.GetRequiredService<IPathMarkService>();
        var groups = _sp.GetRequiredService<IExtensionGroupService>();
        var resources = _sp.GetRequiredService<IResourceService>();
        var extension = await groups.Add(new("Video", [".mp4"]));
        var dir = Path.Combine(_testRoot, "season");
        await resources.AddOrPutRange(new[] {"video.mp4", "notes.txt"}.Select(name => new Resource
        {
            Path = Path.Combine(dir, name), IsFile = true, FileCreatedAt = DateTime.Now, FileModifiedAt = DateTime.Now
        }).ToList());
        await marks.Add(new PathMark { Path = _testRoot, Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer, Layer = 2, FsTypeFilter = PathFilterFsType.File,
                ExtensionGroupIds = [extension.Id]
            })});
        var markProperty = (await _sp.GetRequiredService<IPropertyService>().GetProperties(PropertyPool.Internal))
            .Single(p => p.Id == (int)InternalProperty.HasResourceMark);
        var filter = new ResourceSearchFilter { Property = markProperty, PropertyPool = markProperty.Pool,
            PropertyId = markProperty.Id, Operation = SearchOperation.Equals, DbValue = true };
        var rows = await resources.GetAll();
        var video = rows.Single(r => r.FileName == "video.mp4").Id;
        var note = rows.Single(r => r.FileName == "notes.txt").Id;
        await RebuildIndex();
        CollectionAssert.AreEquivalent(new[] {video}, await SearchIds(filter));
        await groups.Put(extension.Id, new("Video", [".txt"]));
        CollectionAssert.AreEquivalent(new[] {note}, await SearchIds(filter));

        var boundary = await marks.Add(new PathMark {Path = dir, Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer, Layer = 1, IsResourceBoundary = true,
                FsTypeFilter = PathFilterFsType.File, Extensions = [".mp4"]
            })});
        CollectionAssert.AreEquivalent(new[] {video}, await SearchIds(filter));
        using (ResourceMetadataReadScope.Enter([video, note]))
        {
            var exported = await ((IResourceSearchIndexExportService)_sp.GetRequiredService<IResourceSearchIndexService>())
                .ReadIndexEntriesAsync([video, note]);
            Assert.AreEqual("false", exported[note].Single(p => p.Pool == PropertyPool.Internal && p.PropertyId == markProperty.Id).ValueKey);
        }
        await marks.HardDelete(boundary.Id);
        CollectionAssert.AreEquivalent(new[] {note}, await SearchIds(filter));
    }

    [TestMethod]
    public async Task PathLessResource_IsPersistedWithoutPath()
    {
        await Seed("alpha", "beta");

        var all = await _sp.GetRequiredService<IResourceService>().GetAll();
        var unmaterialized = all.Where(r => !r.HasLocalPath).ToList();

        Assert.AreEqual(1, unmaterialized.Count, "the path-less resource should survive a round trip");
        Assert.IsNull(unmaterialized[0].Path);
        Assert.AreEqual(2, all.Count(r => r.HasLocalPath));
    }

    [TestMethod]
    public async Task EqualsFalse_ReturnsOnlyUnmaterializedResources_OnIndex()
    {
        await Seed("alpha", "beta");
        await RebuildIndex();

        var resp = await _sp.GetRequiredService<IResourceService>()
            .Search(SearchWith(HasLocalPathFilter(SearchOperation.Equals, false)));

        Assert.AreEqual(1, resp.Data!.Count);
        Assert.IsFalse(resp.Data![0].HasLocalPath);
    }

    [TestMethod]
    public async Task EqualsTrue_ReturnsOnlyMaterializedResources_OnIndex()
    {
        await Seed("alpha", "beta");
        await RebuildIndex();

        var resp = await _sp.GetRequiredService<IResourceService>()
            .Search(SearchWith(HasLocalPathFilter(SearchOperation.Equals, true)));

        Assert.AreEqual(2, resp.Data!.Count);
        Assert.IsTrue(resp.Data!.All(r => r.HasLocalPath));
    }

    [TestMethod]
    public async Task IndexAndFullScan_ProduceIdenticalResults()
    {
        await Seed("alpha", "beta");

        var cases = new[]
        {
            HasLocalPathFilter(SearchOperation.Equals, false),
            HasLocalPathFilter(SearchOperation.Equals, true),
            HasLocalPathFilter(SearchOperation.NotEquals, false),
        };

        // The index has not been built yet, so every search takes the full-scan fallback.
        var fullScan = new List<List<int>>();
        foreach (var c in cases)
        {
            fullScan.Add(await SearchIds(c));
        }

        await RebuildIndex();

        for (var i = 0; i < cases.Length; i++)
        {
            var indexed = await SearchIds(cases[i]);
            CollectionAssert.AreEqual(fullScan[i], indexed,
                $"Index and full-scan disagree for {cases[i].Operation} {cases[i].DbValue}");
        }
    }
}
