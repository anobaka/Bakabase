using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public sealed class PathMarkExampleTests
{
    private string _root = null!;
    private string _sample = null!;
    private string[] _paths = null!;
    private IServiceProvider _provider = null!;
    private IPathMarkService _marks = null!;

    [TestInitialize]
    public async Task Initialize()
    {
        var data = TestServiceBuilder.NewTestDirectory();
        _provider = await TestServiceBuilder.BuildServiceProvider(data);
        _marks = _provider.GetRequiredService<IPathMarkService>();
        _root = Directory.CreateDirectory(Path.Combine(data, "Books")).FullName;
        _paths = Enumerable.Range(1, 7).Select(i => Directory.CreateDirectory(
            Path.Combine(_root, "Publisher-" + i, "Volume")).FullName).ToArray();
        _sample = _paths[0];
    }

    [TestCleanup]
    public async Task Cleanup()
    {
        if (_provider is IAsyncDisposable lifetime) await lifetime.DisposeAsync();
        if (_root != null) Directory.Delete(Path.GetDirectoryName(_root)!, true);
    }

    [TestMethod]
    public async Task CreatesDirectMarksAtAllMatchesAndKeepsTheDynamicRuleSeparate()
    {
        var input = new PathMarkExampleInputModel(_paths, false, []);
        var result = await _marks.ApplyExample(_root, _sample, input, CancellationToken.None);
        Assert.AreEqual(_paths.Length, result.CreatedCount);
        Assert.AreEqual(0, (await _marks.GetByPath(_root)).Count);
        foreach (var path in _paths)
        {
            var mark = (await _marks.GetByPath(path)).Single();
            var config = JsonConvert.DeserializeObject<ResourceMarkConfig>(mark.ConfigJson)!;
            Assert.AreEqual(0, config.Layer);
            Assert.AreEqual(PathFilterFsType.Directory, config.FsTypeFilter);
        }
        var preview = await _marks.PreviewExample(_root, _sample, default);
        Assert.IsTrue(preview.Matches.All(m => m.DirectExists));
        Assert.IsFalse(preview.LayerRuleExists);
        var retry = await _marks.ApplyExample(_root, _sample, input, CancellationToken.None);
        Assert.AreEqual(0, retry.CreatedCount);
        Assert.AreEqual(_paths.Length, retry.SkippedCount);

        var dynamicRule = await _marks.ApplyExample(_root, _sample, input with {CreateLayerRule = true}, CancellationToken.None);
        Assert.AreEqual(1, dynamicRule.CreatedCount);
        var layerMark = (await _marks.GetByPath(_root)).Single();
        Assert.AreEqual(2, JsonConvert.DeserializeObject<ResourceMarkConfig>(layerMark.ConfigJson)!.Layer);
    }

    [TestMethod]
    public async Task CopiesSelectedDefinitionsWithoutRewritingTheSampleOrExistingMarks()
    {
        const string regex = """{"MatchMode":2,"Layer":0,"Regex":"^Chapter-[0-9]+$","FsTypeFilter":2}""";
        var source = await _marks.Add(new PathMark
        {
            Type = PathMarkType.Resource, Path = _sample, ConfigJson = regex, Priority = 18, ExpiresInSeconds = 600
        });
        await _marks.Add(new PathMark
        {
            Type = PathMarkType.Resource, Path = _sample, ConfigJson = """{"matchMode":1,"layer":2}"""
        });
        await _marks.MarkAsSynced(source.Id);
        Assert.AreEqual(PathMarkTransferResult.Applied,
            await _marks.Transfer(source.Id, _sample, _paths[1], true, CancellationToken.None));
        var existing = (await _marks.GetByPath(_paths[1])).Single();
        Assert.AreEqual(regex, existing.ConfigJson);
        var snapshot = new PathMarkExampleSource(source.Id, source.Type, source.Priority, source.ExpiresInSeconds, source.ConfigJson);
        var input = new PathMarkExampleInputModel(_paths, false, [snapshot]);
        var stale = await _marks.ApplyExample(_root, _sample, input with {Sources = [snapshot with {Priority = 20}]}, default);
        Assert.IsTrue(stale.PreviewChanged);
        Assert.AreEqual(3, (await _marks.GetAll()).Count);

        var preview = await _marks.PreviewExample(_root, _sample, default);
        CollectionAssert.AreEqual(new[] {source.Id}, preview.Matches.Single(m => m.Path == _paths[1]).ExistingSourceIds);
        Assert.AreEqual(0, preview.Matches.Single(m => m.Path == _paths[2]).ExistingSourceIds.Length);
        var applied = await _marks.ApplyExample(_root, _sample, input, default);
        Assert.AreEqual(5, applied.CreatedCount);
        Assert.AreEqual(1, applied.SkippedCount);
        Assert.AreEqual(0, (await _marks.GetByPath(_root)).Count);
        Assert.AreEqual(2, (await _marks.GetByPath(_sample)).Count);
        Assert.AreEqual(PathMarkSyncStatus.Synced, (await _marks.Get(source.Id))!.SyncStatus);
        Assert.AreEqual(existing.Id, (await _marks.GetByPath(_paths[1])).Single().Id);
        foreach (var path in _paths.Skip(1))
        {
            var copied = (await _marks.GetByPath(path)).Single();
            Assert.AreEqual(regex, copied.ConfigJson);
            Assert.AreEqual(18, copied.Priority);
            Assert.AreEqual(600, copied.ExpiresInSeconds);
            Assert.AreEqual(PathMarkSyncStatus.Pending, copied.SyncStatus);
            Assert.IsNull(copied.SyncedAt);
        }
    }

    [TestMethod]
    public async Task RejectsNewSiblingsAndOutOfScopeTargetsWithoutPartialWrites()
    {
        var input = new PathMarkExampleInputModel(_paths, false, []);
        var injected = await _marks.ApplyExample(_root, _sample, input with {MatchedPaths = [.._paths, _root]}, default);
        Assert.IsTrue(injected.PreviewChanged);
        Directory.CreateDirectory(Path.Combine(_root, "Extra", "Volume"));
        Assert.IsTrue((await _marks.ApplyExample(_root, _sample, input, default)).PreviewChanged);
        Assert.AreEqual(0, (await _marks.GetAll()).Count);
    }

    [TestMethod]
    public async Task DoesNotCreateOnDirectoriesPreviouslyShownAsExistingWhenTheMarksChange()
    {
        var input = new PathMarkExampleInputModel(_paths, false, []);
        await _marks.ApplyExample(_root, _sample, input, default);
        var preview = await _marks.PreviewExample(_root, _sample, default);
        var existing = (await _marks.GetByPath(_paths[2])).Single();
        await _marks.SoftDelete(existing.Id);
        var result = await _marks.ApplyExample(_root, _sample, input with {Revision = preview.Revision}, default);
        Assert.IsTrue(result.PreviewChanged);
        Assert.IsTrue((await _marks.Get(existing.Id))!.IsDeleted);
        var reviewed = await _marks.PreviewExample(_root, _sample, default);
        var retry = await _marks.ApplyExample(_root, _sample, input with {Revision = reviewed.Revision}, default);
        Assert.AreEqual(1, retry.CreatedCount);
        Assert.IsFalse((await _marks.Get(existing.Id))!.IsDeleted);
    }

    [TestMethod]
    public async Task CreationRejectsEquivalentDefinitionsAtomicallyIncludingConcurrentWriters()
    {
        PathMark Draft(string path, int priority = 10) => new()
        {
            Type = PathMarkType.Resource, Path = path, Priority = priority,
            ConfigJson = """{"matchMode":2,"regex":"^Book","extensions":[],"extensionGroupIds":[]}"""
        };
        await _marks.Add(new PathMark
        {
            Type = PathMarkType.Resource, Path = _sample, Priority = 10,
            ConfigJson = """{"Regex":"^Book","Layer":0,"MatchMode":2}"""
        });
        await Assert.ThrowsExactlyAsync<DuplicatePathMarkException>(() => _marks.Add(Draft(_sample + "/")));
        await Assert.ThrowsExactlyAsync<DuplicatePathMarkException>(() =>
            _marks.AddRange([Draft(_paths[1]), Draft(_sample)]));
        await Assert.ThrowsExactlyAsync<DuplicatePathMarkException>(() =>
            _marks.AddRange([Draft(_paths[1]), Draft(_paths[1])]));
        Assert.AreEqual(1, (await _marks.GetAll()).Count);
        await _marks.Add(Draft(_sample, 20));
        async Task<bool> Create()
        {
            using var scope = _provider.CreateScope();
            try
            {
                await scope.ServiceProvider.GetRequiredService<IPathMarkService>().Add(Draft(_paths[1]));
                return true;
            }
            catch (DuplicatePathMarkException) { return false; }
        }
        var results = await Task.WhenAll(Task.Run(Create), Task.Run(Create));
        Assert.AreEqual(1, results.Count(success => success));
        Assert.AreEqual(1, (await _marks.GetByPath(_paths[1])).Count);
    }

    [TestMethod]
    [DataRow(PathMarkType.Property, """{"matchMode":1,"layer":0,"valueType":1,"propertyId":12,"fixedValue":"name"}""",
        """{"MatchMode":1,"Layer":0,"ValueType":1,"PropertyId":12,"FixedValue":"name","ValueMatchMode":1}""")]
    [DataRow(PathMarkType.MediaLibrary, """{"matchMode":1,"layer":0,"valueType":1,"mediaLibraryId":9}""",
        """{"matchMode":1,"layer":0,"valueType":1,"mediaLibraryIds":[9],"valueMatchMode":1}""")]
    public async Task DuplicateAndRestoreAlsoApplyToValueMarks(PathMarkType type, string json, string equivalent)
    {
        PathMark Draft(string config) => new() {Path = _sample, Type = type, ConfigJson = config};
        var saved = await _marks.Add(Draft(json));
        await Assert.ThrowsExactlyAsync<DuplicatePathMarkException>(() => _marks.Add(Draft(equivalent)));
        await _marks.SoftDelete(saved.Id);
        var restored = await _marks.Add(Draft(equivalent));
        Assert.AreEqual(saved.Id, restored.Id);
        Assert.AreEqual(PathMarkSyncStatus.Pending, (await _marks.Get(saved.Id))!.SyncStatus);
        Assert.AreEqual(1, (await _marks.GetAll()).Count);
    }
}
