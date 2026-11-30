using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.TestKit.Utils;
using Bakabase.InsideWorld.Business.Services;
using Bootstrap.Components.Tasks;
using Bakabase.Abstractions.Models.Db;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public sealed class QuickImportTests
{
    [TestMethod]
    public async Task ARepairOrConcurrentRetryAddsOnlyTheMissingOrdinaryMarks()
    {
        var root = Path.Combine(Path.GetTempPath(), "BakabaseTests_QuickImport_" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var services = await TestServiceBuilder.BuildServiceProvider(root);
            using var disposable = services as IDisposable;
            var libraries = services.GetRequiredService<IMediaLibraryV2Service>();
            var library = await libraries.Add(new MediaLibraryV2AddOrPutInputModel("Movies", []));
            var config = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer, Layer = 1, FsTypeFilter = PathFilterFsType.Directory
            });
            // DB files stay in the fixture root. Match only the two movie folders.
            var movies = Directory.CreateDirectory(Path.Combine(root, "Movies")).FullName;
            var existing = Directory.CreateDirectory(Path.Combine(movies, "Arrival")).FullName.Replace('\\','/');
            Directory.CreateDirectory(Path.Combine(movies, "Interstellar"));
            await services.GetRequiredService<IResourceService>().AddAll([
                new ResourceDbModel {Path = existing, IsFile = false}
            ]);
            var input = new QuickImportInputModel(config, library.Id);
            using var a = services.CreateScope();
            using var b = services.CreateScope();
            var marks = a.ServiceProvider.GetRequiredService<IPathMarkService>();
            var second = b.ServiceProvider.GetRequiredService<IPathMarkService>();
            var independent = Directory.CreateDirectory(Path.Combine(movies, "Independent")).FullName;
            await marks.Add(new PathMark { Path = independent, Type = PathMarkType.Resource,
                ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
                {
                    MatchMode = PathMatchMode.Layer, Layer = 0, IsResourceBoundary = true
                }) });
            var preview = await marks.PreviewMatchedPaths(new PathMarkPreviewRequest
                { Path = movies, Type = PathMarkType.Resource, ConfigJson = config });
            CollectionAssert.AreEquivalent(new[] { "Arrival", "Interstellar" },
                preview.Select(item => Path.GetFileName(item.Path)).ToArray());
            var ancestor = await marks.PreviewMatchedPaths(new PathMarkPreviewRequest
                { Path = independent, Type = PathMarkType.Resource, ConfigJson = JsonConvert.SerializeObject(
                    new ResourceMarkConfig { MatchMode = PathMatchMode.Layer, Layer = -1 }) });
            Assert.AreEqual(movies.Replace('\\', '/'), ancestor.Single().Path);
            Assert.AreEqual("Movies", ancestor.Single().ResourceSegmentName);
            var unfiled = await marks.EnsureQuickImport(movies, input with {MediaLibraryId = null}, CancellationToken.None);
            Assert.AreEqual(2, unfiled.MatchedPathCount);
            Assert.AreEqual(1, unfiled.AlreadyCollectedCount);
            var attempts = await Task.WhenAll(
                marks.EnsureQuickImport(movies, input, CancellationToken.None),
                second.EnsureQuickImport(movies, input, CancellationToken.None));
            CollectionAssert.AreEqual(attempts[0].Marks.Select(m => m.Id).ToArray(), attempts[1].Marks.Select(m => m.Id).ToArray());
            Assert.AreEqual(unfiled.Marks.Single().Id, attempts[0].Marks.Single(m => m.Type == PathMarkType.Resource).Id);
            var saved = await marks.GetByPath(movies);
            Assert.AreEqual(2, saved.Count);
            var mapping = saved.Single(m => m.Type == PathMarkType.MediaLibrary);
            Assert.AreEqual(PathMarkSyncStatus.Pending, mapping.SyncStatus);
            Assert.AreEqual(library.Id, JsonConvert.DeserializeObject<MediaLibraryMarkConfig>(mapping.ConfigJson)!.MediaLibraryId);
            await Assert.ThrowsExceptionAsync<ArgumentException>(() => marks.EnsureQuickImport(movies,
                new QuickImportInputModel(config.Replace("\"Layer\":1", "\"Layer\":2"), int.MaxValue), CancellationToken.None));
            Assert.AreEqual(2, (await marks.GetByPath(movies)).Count);
            var videos = await marks.EnsureQuickImport(movies, new QuickImportInputModel(JsonConvert.SerializeObject(
                new ResourceMarkConfig {MatchMode = PathMatchMode.Layer, Layer = 2, FsTypeFilter = PathFilterFsType.File,
                    Extensions = [".mkv", ".mp4"]}), library.Id), CancellationToken.None);
            var fileMapping = JsonConvert.DeserializeObject<MediaLibraryMarkConfig>(
                videos.Marks.Single(m => m.Type == PathMarkType.MediaLibrary).ConfigJson)!;
            Assert.AreEqual(PathMatchMode.Regex, fileMapping.MatchMode);
            var names = new[] { "Arrival/Feature.MKV", "Arrival/subtitle.srt", "Arrival/extras/interview.mkv" };
            var fileRows = names.Select(name => new ResourceDbModel
                {Path = Path.Combine(movies, name).Replace('\\', '/'), IsFile = true}).ToArray();
            foreach (var row in fileRows)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(row.Path!)!);
                await File.WriteAllTextAsync(row.Path!, "");
            }
            var resources = (await services.GetRequiredService<IResourceService>().AddAll(fileRows)).ToList();
            var sync = await services.GetRequiredService<PathMarkSyncService>()
                .SyncMarks(null, null, new PauseToken(), CancellationToken.None);
            Assert.AreEqual(0, sync.FailedMarks);
            var mappings = services.GetRequiredService<IMediaLibraryResourceMappingService>();
            foreach (var row in resources)
            {
                var assigned = await mappings.GetMediaLibraryIdsByResourceId(row.Id);
                Assert.AreEqual(row.Path!.EndsWith("/Feature.MKV", StringComparison.Ordinal), assigned.Contains(library.Id), row.Path);
            }
        }
        finally { Directory.Delete(root, true); }
    }
}
