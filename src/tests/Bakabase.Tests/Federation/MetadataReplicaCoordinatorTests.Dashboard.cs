using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Service.Components.Federation.MetadataReplicas;
using Bakabase.Service.Models.View;
using Bakabase.Service.Services;
using Newtonsoft.Json;

namespace Bakabase.Tests.Federation;

public sealed partial class MetadataReplicaCoordinatorTests
{
    private static readonly DateTime DashboardMonday = new(2026, 9, 14);
    private static readonly DateTime DashboardNow = DashboardMonday.AddDays(2);

    private Task<List<DashboardSourceOverviewViewModel>> DashboardSources() =>
        new DashboardManagedSources(Service(), _coordinator, new(_store))
            .GetAsync(new() {TotalResourceCount = 5}, DashboardMonday, DashboardNow, default);

    [TestMethod]
    public async Task Dashboard_keeps_owners_and_uses_membership_and_source_creation_dates_from_a_complete_offline_replica()
    {
        await _registry.PutAsync(new(Owner.ServerId, Owner.LibraryEpoch, "NAS"), default);
        var start = await _store.BeginSnapshotAsync(Owner, "snapshot");
        var membership = new ReplicaPosting(PropertyPool.Internal, (int)InternalProperty.MediaLibraryV2Multi, "7");
        var dates = new[] {DashboardMonday.AddTicks(-1), DashboardMonday, DashboardNow, DashboardNow.AddTicks(1)};
        var resources = dates.Select((date, i) => new ReplicaResource(i + 1, 1, JsonConvert.SerializeObject(new {id = i + 1}),
            new() {CreateDt = date, Path = i == 0 ? "/on-owner" : i == 1 ? "" : null},
            i < 2 ? [membership, membership] : [])).ToArray();
        var catalog = Enumerable.Range(1, 7).Select(id => new ReplicaCatalog("mediaLibraries", id.ToString(),
            JsonConvert.SerializeObject(new {name = $"Library {id}", resourceCount = 999})))
            .Append(new("collections", "1", "{}")).ToArray();
        // Start with a partial initial snapshot. Its rows cannot be reported as complete.
        var partial = start with {Cursor = "next"};
        await _store.ApplyBatchAsync(Owner, new(start, partial, resources, [], catalog, []));
        Assert.IsNull((await DashboardSources()).Single(row => !row.Source.IsLocal).Overview);
        await _store.ApplyBatchAsync(Owner, new(partial, partial with {Cursor = null, Complete = true}, [], [], [], []));
        await _store.BeginSnapshotAsync(Owner, "rebuild");
        var lastSynced = new DateTimeOffset(2026, 9, 15, 8, 0, 0, TimeSpan.Zero);
        await _store.SetSyncStateAsync(Owner, new(IsOffline: true, LastSyncedAtUtc: lastSynced));
        _wire.Connections = [_wire.Connections.Single() with {State = ManagedServerState.Offline}];

        var sources = await DashboardSources();
        Assert.AreEqual(5, sources.Single(row => row.Source.IsLocal).Overview!.TotalResourceCount);
        var nas = sources.Single(row => !row.Source.IsLocal);
        Assert.AreEqual(Owner.LibraryEpoch, nas.Source.LibraryEpoch);
        Assert.AreEqual(lastSynced, nas.Source.Metadata!.Sync.LastSyncedAtUtc);
        Assert.AreEqual(4, nas.Overview!.TotalResourceCount);
        Assert.AreEqual(1, nas.Overview.LocalResourceCount);
        Assert.AreEqual(3, nas.Overview.PendingResourceCount);
        Assert.AreEqual(2, nas.Overview.ThisWeekAddedCount);
        Assert.AreEqual(1, nas.Overview.CollectionCount);
        Assert.AreEqual(7, nas.Overview.MediaLibraryCount);
        CollectionAssert.AreEqual(new[] {7, 1, 2, 3, 4, 5}, nas.Overview.MediaLibraries.Select(l => l.Id).ToArray());
        CollectionAssert.AreEqual(new[] {2, 0, 0, 0, 0, 0}, nas.Overview.MediaLibraries.Select(l => l.ResourceCount).ToArray());
        Assert.IsEmpty(_wire.Calls);
    }

    [TestMethod]
    public async Task Dashboard_omits_stale_read_after_write_and_drops_revoked_replaced_and_forgotten_copies()
    {
        await SeedAsync();
        _wire.Calls.Clear();
        await using (await _coordinator.BeginWriteAsync(Owner.ServerId, Owner.LibraryEpoch, default)) { }
        var source = (await DashboardSources()).Single(row => !row.Source.IsLocal);
        Assert.IsNull(source.Overview);
        Assert.AreEqual("MetadataRefreshPending", source.Source.ErrorCode);
        await _registry.PutAsync(new(Owner.ServerId, "replaced-epoch", "NAS"), default);
        source = (await DashboardSources()).Single(row => !row.Source.IsLocal);
        Assert.IsNull(source.Overview);
        Assert.AreEqual("replaced-epoch", source.Source.LibraryEpoch);

        foreach (var state in new[] {ManagedServerState.Revoked, ManagedServerState.WrongServer})
        {
            _wire.Connections = [_wire.Connections.Single() with {State = state}];
            Assert.IsTrue((await DashboardSources()).Single().Source.IsLocal);
        }
        _wire.Connections = [];
        Assert.IsTrue((await DashboardSources()).Single().Source.IsLocal);
        Assert.IsEmpty(_wire.Calls);
    }
}
