using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Property.Abstractions.Models.Db;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public sealed class PathMarkCopyTests
{
    private IServiceProvider _provider = null!;
    private IPathMarkService _marks = null!;
    private string _home = null!, _root = null!, _source = null!, _child = null!;
    private const string Pattern = """{"MatchMode":2,"Layer":0,"Regex":"^Chapter-[0-9]+$","FsTypeFilter":2}""";

    [TestInitialize]
    public async Task Start()
    {
        _home = TestServiceBuilder.NewTestDirectory();
        _provider = await TestServiceBuilder.BuildServiceProvider(_home);
        _marks = _provider.GetRequiredService<IPathMarkService>();
        _root = Directory.CreateDirectory(Path.Combine(_home, "New")).FullName;
        _child = Directory.CreateDirectory(Path.Combine(_root, "A", "New name")).FullName;
        _source = Directory.CreateDirectory(Path.Combine(_home, "Old")).FullName;
    }

    [TestCleanup]
    public async Task Stop()
    {
        if (_provider is IAsyncDisposable scope) await scope.DisposeAsync();
        if (Directory.Exists(_home)) Directory.Delete(_home, true);
    }

    private PathMarkCopyItem Saved(string path) => new(path, PathMarkType.Resource, Pattern, 37, 3600);

    [TestMethod]
    public async Task ReviewedBatchReusesPendingIdsAndKeepsSourceRulesAndRawMetadataIntact()
    {
        var src = await _marks.Add(new PathMark
            {Path = _source, Type = PathMarkType.Resource, ConfigJson = Pattern, Priority = 37, ExpiresInSeconds = 3600});
        var restored = await _marks.Add(new PathMark
            {Path = _root, Type = src.Type, ConfigJson = Pattern, Priority = 37, ExpiresInSeconds = 3600});
        await _marks.SoftDelete(restored.Id);
        var live = Saved(_root) with {SourceId = src.Id, SourcePath = _source};
        var draft = new PathMarkCopyInputModel([live, Saved(_child), Saved(_child)], true);
        var preview = await _marks.CopyMarks(_root, draft, default);
        CollectionAssert.AreEqual(new[] {"ready","ready","duplicate"}, preview.Rows.Select(x => x.Status).ToArray());
        Assert.AreEqual(0, (await _marks.GetByPath(_child)).Count);
        var request = draft with {PreviewOnly = false, Revision = preview.Revision};
        Assert.AreEqual(2, (await _marks.CopyMarks(_root, request, default)).CreatedCount);
        Assert.AreEqual(restored.Id, (await _marks.GetByPath(_root)).Single().Id);
        Assert.IsTrue((await _marks.CopyMarks(_root, request, default)).PreviewChanged);
        foreach (var path in new[] {_child, _root, _source})
        {
            var mark = (await _marks.GetByPath(path)).Single();
            Assert.AreEqual(Pattern, mark.ConfigJson);
            Assert.AreEqual(37, mark.Priority);
            Assert.AreEqual(3600, mark.ExpiresInSeconds);
        }
    }

    [TestMethod]
    public async Task ChangeOrMissingDirectoryInvalidatesWholePlanAndNeverCreatesDirectories()
    {
        var source = await _marks.Add(new PathMark
            {Path = _source, Type = PathMarkType.Resource, ConfigJson = Pattern, Priority = 37, ExpiresInSeconds = 3600});
        var draft = new PathMarkCopyInputModel([Saved(_root) with {SourceId = source.Id, SourcePath = _source}, Saved(_child)], true);
        var preview = await _marks.CopyMarks(_root, draft, default);
        Directory.Delete(_child);
        var request = draft with {PreviewOnly = false, Revision = preview.Revision};
        var changed = await _marks.CopyMarks(_root, request, default);
        Assert.IsTrue(changed.PreviewChanged);
        Assert.AreEqual("missing", changed.Rows[1].Status);
        Assert.IsFalse(Directory.Exists(_child));
        Directory.CreateDirectory(_child);
        source.Priority++;
        await _marks.Update(source);
        var outdated = await _marks.CopyMarks(_root, request, default);
        Assert.AreEqual("changed", outdated.Rows[0].Status);
        Assert.AreEqual(0, outdated.CreatedCount);
        Assert.AreEqual(0, (await _marks.GetByPath(_root)).Count);
    }

    [TestMethod]
    public async Task InvalidDestinationsAndMissingDefinitionReferencesBlockAllWrites()
    {
        var draft = new PathMarkCopyInputModel([
            Saved(_source), Saved(Path.Combine(_root, "..", "New")),
            Saved(_child) with {ConfigJson = """{"matchMode":1,"layer":0,"extensionGroupIds":[888888]}"""},
            new(_child, PathMarkType.MediaLibrary, """{"matchMode":1,"layer":0,"valueType":1,"mediaLibraryIds":[888888]}""", 1),
            new(_child, PathMarkType.Property, """{"matchMode":1,"layer":0,"pool":4,"propertyId":888888,"valueType":1,"fixedValue":"x"}""",1),
            Saved(_root) with {ConfigJson = """{"matchMode":2,"regex":"["}"""},
            Saved(_root)], true);
        var preview = await _marks.CopyMarks(_root, draft, default);
        Assert.IsTrue(preview.Rows.Take(6).All(r => r.Status=="invalid"));
        var applied = await _marks.CopyMarks(_root,draft with {PreviewOnly=false,Revision=preview.Revision}, default);
        Assert.AreEqual(0,applied.CreatedCount);
        Assert.AreEqual(0,(await _marks.GetAll()).Count);
    }

    [TestMethod]
    public async Task ConflictingPropertyValuesNeedExplicitReview()
    {
        var db = _provider.GetRequiredService<BakabaseDbContext>();
        db.CustomProperties.Add(new CustomPropertyDbModel {Id = 711, Name = "series", Type = PropertyType.SingleLineText});
        await db.SaveChangesAsync();
        PathMarkCopyItem Property(string value) => new(_child, PathMarkType.Property,
            JsonConvert.SerializeObject(new PropertyMarkConfig {Pool=PropertyPool.Custom, PropertyId=711,
                MatchMode=PathMatchMode.Layer, Layer=0, ValueType=PropertyValueType.Fixed, FixedValue=value}), 10);
        var draft = new PathMarkCopyInputModel([Property("A"),Property("B")],true);
        var preview = await _marks.CopyMarks(_root,draft,default);
        CollectionAssert.AreEqual(new[]{"ready","conflict"}, preview.Rows.Select(x=>x.Status).ToArray());
        var apply = draft with {PreviewOnly=false, Revision=preview.Revision};
        Assert.AreEqual(0,(await _marks.CopyMarks(_root,apply,default)).CreatedCount);
        Assert.AreEqual(2,(await _marks.CopyMarks(_root,apply with {ConfirmConflicts=true},default)).CreatedCount);
    }
}
