using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class PathMarkTransferTests
{
    [TestMethod]
    public async Task ConcurrentCopiesKeepOneDefinitionAndMovesRetainIdentityAndUserSettings()
    {
        var root = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "BakabaseTests_Transfer_" + Guid.NewGuid().ToString("N"))).FullName;
        try
        {
            var provider = await TestServiceBuilder.BuildServiceProvider(root);
            using var disposable = provider as IDisposable;
            using var scope = provider.CreateScope();
            var marks = scope.ServiceProvider.GetRequiredService<IPathMarkService>();
            var source = Directory.CreateDirectory(Path.Combine(root, "First")).FullName;
            var target = Directory.CreateDirectory(Path.Combine(root, "Second")).FullName;
            var final = Directory.CreateDirectory(Path.Combine(root, "Third")).FullName;
            var mark = await marks.Add(new PathMark
            {
                Path = source, Type = PathMarkType.Resource, ConfigJson = """{"matchMode":1,"layer":0}""",
                Priority = 7, ExpiresInSeconds = 3600
            });
            var ct = CancellationToken.None;
            async Task<PathMarkTransferResult> Copy()
            {
                using var other = provider.CreateScope();
                return await other.ServiceProvider.GetRequiredService<IPathMarkService>().Transfer(mark.Id, source, target, true, ct);
            }
            var results = await Task.WhenAll(Copy(), Copy());
            CollectionAssert.AreEquivalent(new[] { PathMarkTransferResult.Applied, PathMarkTransferResult.AlreadyPresent }, results);
            var copy = (await marks.GetByPath(target)).Single();
            Assert.AreNotEqual(mark.Id, copy.Id);
            Assert.AreEqual(7, copy.Priority);
            Assert.AreEqual(3600, copy.ExpiresInSeconds);
            Assert.AreEqual(mark.ConfigJson, copy.ConfigJson);
            Assert.AreEqual(PathMarkTransferResult.AlreadyPresent, await marks.Transfer(mark.Id, source, target, false, ct));
            Assert.AreEqual(mark.Id, (await marks.GetByPath(source)).Single().Id);
            await marks.MarkAsSynced(mark.Id);
            Assert.AreEqual(PathMarkTransferResult.Applied, await marks.Transfer(mark.Id, source, final, false, ct));
            Assert.AreEqual(0, (await marks.GetByPath(source)).Count);
            var moved = (await marks.GetByPath(final)).Single();
            Assert.AreEqual(mark.Id, moved.Id);
            Assert.AreEqual(PathMarkSyncStatus.Pending, moved.SyncStatus);
            Assert.IsNull(moved.SyncedAt);
            Assert.AreEqual(7, moved.Priority);
            Assert.AreEqual(PathMarkTransferResult.SourceChanged, await marks.Transfer(mark.Id, source, target, true, ct));
            Assert.AreEqual(PathMarkTransferResult.AlreadyPresent, await marks.Transfer(mark.Id, final, final, false, ct));
            if (!OperatingSystem.IsWindows())
            {
                var literal = Directory.CreateDirectory(Path.Combine(root, @"Album\Cover")).FullName;
                Assert.AreEqual(PathMarkTransferResult.Applied, await marks.Transfer(mark.Id, final, literal, false, ct));
                Assert.AreEqual(literal, (await marks.Get(mark.Id))!.Path);
            }
        }
        finally { Directory.Delete(root, true); }
    }

    [TestMethod]
    [DataRow(PathMarkType.Property, """{"matchMode":1,"layer":0,"pool":4,"propertyId":42,"valueType":1,"fixedValue":"Blue"}""")]
    [DataRow(PathMarkType.MediaLibrary, """{"matchMode":1,"layer":0,"valueType":1,"mediaLibraryIds":[17,23]}""")]
    public async Task ValueMarkTransferPreservesExistingEffectsAndCopiesOnlyTheDefinition(PathMarkType type, string config)
    {
        var root = Directory.CreateDirectory(Path.Combine(Path.GetTempPath(), "BakabaseTests_ValueTransfer_" + Guid.NewGuid().ToString("N"))).FullName;
        try
        {
            var provider = await TestServiceBuilder.BuildServiceProvider(root);
            using var disposable = provider as IDisposable;
            using var scope = provider.CreateScope();
            var marks = scope.ServiceProvider.GetRequiredService<IPathMarkService>();
            var effects = scope.ServiceProvider.GetRequiredService<IPathMarkEffectService>();
            var source = Directory.CreateDirectory(Path.Combine(root, "Album")).FullName;
            var target = Directory.CreateDirectory(Path.Combine(root, "Copy")).FullName;
            var destination = Directory.CreateDirectory(Path.Combine(root, "Move")).FullName;
            var mark = await marks.Add(new PathMark { Path = source, Type = type, ConfigJson = config, Priority = 9 });
            var effect = new PropertyMarkEffect
            {
                MarkId = mark.Id, ResourceId = 34, Priority = 9,
                PropertyPool = type == PathMarkType.Property ? PropertyPool.Custom : PropertyPool.Internal,
                PropertyId = type == PathMarkType.Property ? 42 : 25,
                Value = type == PathMarkType.Property ? "Blue" : "[17,23]"
            };
            await effects.AddPropertyEffects([effect]);
            await marks.MarkAsSynced(mark.Id);
            var originalEffect = (await effects.GetPropertyEffectsByMarkId(mark.Id)).Single();
            Assert.AreEqual(PathMarkSyncStatus.Synced, (await marks.Get(mark.Id))!.SyncStatus);

            // Mutate in another request after the reader populated the shared ORM cache.
            using var writer = provider.CreateScope();
            var transfer = writer.ServiceProvider.GetRequiredService<IPathMarkService>();
            var ct = CancellationToken.None;
            Assert.AreEqual(PathMarkTransferResult.Applied, await transfer.Transfer(mark.Id, source, target, true, ct));
            var copy = (await marks.GetByPath(target)).Single();
            Assert.AreNotEqual(mark.Id, copy.Id);
            Assert.AreEqual(type, copy.Type);
            Assert.AreEqual(config, copy.ConfigJson);
            Assert.AreEqual(PathMarkSyncStatus.Pending, copy.SyncStatus);
            Assert.AreEqual(PathMarkSyncStatus.Synced, (await marks.Get(mark.Id))!.SyncStatus);
            Assert.AreEqual(0, (await effects.GetPropertyEffectsByMarkId(copy.Id)).Count);

            Assert.AreEqual(PathMarkTransferResult.Applied, await transfer.Transfer(mark.Id, source, destination, false, ct));
            var moved = (await marks.GetByPath(destination)).Single();
            Assert.AreEqual(mark.Id, moved.Id);
            Assert.AreEqual(type, moved.Type);
            Assert.AreEqual(config, moved.ConfigJson);
            Assert.AreEqual(PathMarkSyncStatus.Pending, moved.SyncStatus);
            Assert.IsNull(moved.SyncedAt);
            Assert.AreEqual(0, (await marks.GetByPath(source)).Count);
            var retained = (await effects.GetPropertyEffectsByMarkId(mark.Id)).Single();
            Assert.AreEqual(originalEffect.Id, retained.Id);
            Assert.AreEqual(originalEffect.ResourceId, retained.ResourceId);
            Assert.AreEqual(originalEffect.Value, retained.Value);
            Assert.AreEqual(originalEffect.UpdatedAt, retained.UpdatedAt);
        }
        finally { Directory.Delete(root, true); }
    }
}
