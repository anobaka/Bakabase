using System.Reflection;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.DataSync;
using Bakabase.Modules.DataSync.Abstractions;
using Bakabase.TestKit.Utils;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests.DataSync;

/// <summary>
/// Every table is classified for data sync (spec Appendix A, §13.5), including collection memo history.
/// </summary>
[TestClass]
public class DbSetClassificationTests
{
    private const string Rule = "Classify it in DataSyncDbSetClassification (see .claude/rules/data-sync.md, \"Adding a DbSet\").";

    private static readonly IReadOnlyList<string> DbSets = typeof(BakabaseDbContext)
        .GetProperties(BindingFlags.Public | BindingFlags.Instance)
        .Where(p => p.PropertyType.IsGenericType && p.PropertyType.GetGenericTypeDefinition() == typeof(DbSet<>))
        .Select(p => p.Name)
        .ToList();

    [TestMethod]
    public void Every_DbSet_is_classified_and_nothing_else()
    {
        var unclassified = DbSets.Where(d => DataSyncDbSetClassification.Get(d) is null).ToList();
        Assert.AreEqual(0, unclassified.Count, $"Unclassified DbSets: {string.Join(", ", unclassified)}. {Rule}");
        var stale = DataSyncDbSetClassification.All.Keys.Except(DbSets).ToList();
        Assert.AreEqual(0, stale.Count, $"Classified but not a DbSet: {string.Join(", ", stale)}.");
        Assert.AreEqual(107, DbSets.Count);
        Assert.AreEqual(DbSets.Count, DataSyncDbSetClassification.All.Count);
    }

    [TestMethod]
    public void The_classification_includes_device_local_management_state()
    {
        var byClass = DataSyncDbSetClassification.All.Values.GroupBy(c => c.Class)
            .ToDictionary(g => g.Key, g => g.Count());
        Assert.AreEqual(2, byClass[DataSyncTableClass.Synced]);
        Assert.AreEqual(36, byClass[DataSyncTableClass.LibraryData]);
        Assert.AreEqual(69, byClass[DataSyncTableClass.NeverSync]);
        Assert.AreEqual(DataSyncTableClass.LibraryData, DataSyncDbSetClassification.Get("PlatformHoldings")!.Class);
        Assert.AreEqual(DataSyncTableClass.NeverSync, DataSyncDbSetClassification.Get("AcquisitionHandoffs")!.Class);
        Assert.AreEqual(DataSyncTableClass.NeverSync, DataSyncDbSetClassification.Get("ProviderSlots")!.Class);
        Assert.IsTrue(DataSyncDbSetClassification.All.Values.All(c => !string.IsNullOrWhiteSpace(c.Reason)));
        Assert.IsTrue(DataSyncDbSetClassification.All.All(e => e.Key == e.Value.DbSetName));
    }

    [TestMethod]
    public void Every_kind_is_claimed_by_exactly_one_synced_table_and_only_synced_tables_name_a_kind()
    {
        CollectionAssert.AreEquivalent(DataSyncKindIds.All.ToList(), DataSyncDbSetClassification.SyncedKinds.ToList());
        Assert.AreEqual("customProperty", DataSyncDbSetClassification.Get("CustomProperties")!.Kind);
        Assert.AreEqual("extensionGroup", DataSyncDbSetClassification.Get("ExtensionGroups")!.Kind);
        Assert.IsTrue(DataSyncDbSetClassification.All.Values
            .Where(c => c.Class != DataSyncTableClass.Synced).All(c => c.Kind is null));
    }

    [TestMethod]
    public void The_data_sync_tables_never_sync()
    {
        var own = DbSets.Where(d => d.StartsWith("DataSync", StringComparison.Ordinal)).ToList();
        Assert.AreEqual(8, own.Count);
        foreach (var dbSet in own)
        {
            var classification = DataSyncDbSetClassification.Get(dbSet)!;
            Assert.AreEqual(DataSyncTableClass.NeverSync, classification.Class, dbSet);
            Assert.AreEqual(DataSyncDbSetClassification.SyncStateReason, classification.Reason, dbSet);
        }

        Assert.AreEqual(DataSyncTableClass.NeverSync, DataSyncDbSetClassification.Get("Passwords")!.Class);
        Assert.AreEqual(DataSyncTableClass.NeverSync, DataSyncDbSetClassification.Get("AiProviders")!.Class);
    }

    [TestMethod]
    public void Management_scopes_jobs_and_source_journal_never_enter_definition_sync()
    {
        foreach (var dbSet in new[]
                 {
                     nameof(BakabaseDbContext.ResourceScopes), nameof(BakabaseDbContext.ResourceProcessingJobs),
                     nameof(BakabaseDbContext.ManagedDownloadTasks), nameof(BakabaseDbContext.CloudDownloadOwnedCopies),
                     nameof(BakabaseDbContext.ArtifactOperations), nameof(BakabaseDbContext.Artifacts),
                     nameof(BakabaseDbContext.ArtifactConsumers), nameof(BakabaseDbContext.ArtifactLineage),
                     nameof(BakabaseDbContext.ArtifactOperationBindings),
                     nameof(BakabaseDbContext.WorkflowNodeExecutions),
                     nameof(BakabaseDbContext.ProcessingPlanRevisions),
                     nameof(BakabaseDbContext.MetadataSummaryChanges), nameof(BakabaseDbContext.MetadataSourceClocks), nameof(BakabaseDbContext.MetadataSourceChanges)
                 })
        {
            var classification = DataSyncDbSetClassification.Get(dbSet)!;
            Assert.AreEqual(DataSyncTableClass.NeverSync, classification.Class, dbSet);
            Assert.IsNull(classification.Kind, dbSet);
        }
    }

    [TestMethod]
    public void Collection_memo_history_and_global_settings_remain_local_library_data()
    {
        foreach (var dbSet in new[] {"CollectionMemoTargets", "CollectionMemoRanges", "CollectionMemoSettings"})
        {
            var classification = DataSyncDbSetClassification.Get(dbSet)!;
            Assert.AreEqual(DataSyncTableClass.LibraryData, classification.Class, dbSet);
            Assert.IsNull(classification.Kind, dbSet);
        }
    }

    [TestMethod]
    public async Task Every_known_kind_is_registered_once_and_claims_a_DbSet()
    {
        // The kind adapters register themselves next to the service that owns their table (the custom property kind in
        // the Property module, the extension group kind in AddDataSync): exactly the known kinds, each once, each with
        // a synced table.
        var sp = await TestServiceBuilder.BuildServiceProvider();
        using var scope = sp.CreateScope();
        var registered = scope.ServiceProvider.GetServices<IDataSyncKind>().Select(k => k.Codec.Descriptor.Kind).ToList();

        Assert.AreEqual(registered.Count, registered.Distinct().Count(), "a kind is registered twice");
        CollectionAssert.AreEquivalent(DataSyncKindIds.All.ToList(), registered);
        CollectionAssert.AreEquivalent(DataSyncKindIds.All.ToList(), DataSyncDbSetClassification.SyncedKinds.ToList());
    }
}
