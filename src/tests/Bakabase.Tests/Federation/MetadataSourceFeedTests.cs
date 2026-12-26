using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.CollectionMemo.Models.Db;
using Bakabase.Modules.Acquisition.Abstractions.Models.Db;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Federation;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Property.Abstractions.Models.Db;
using Bakabase.Modules.StandardValue.Extensions;
using Bakabase.Service.Components.Federation.MetadataReplicas;
using Bakabase.TestKit.Utils;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json.Linq;

namespace Bakabase.Tests.Federation;

[TestClass]
[DoNotParallelize]
public sealed class MetadataSourceFeedTests
{
    [TestMethod]
    public async Task New_tags_and_renames_during_scan_keep_resource_cursor_and_refresh_catalog_before_completion()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider(services =>
        {
            services.AddSingleton<INodeIdentityProvider>(new Identity());
            services.AddSingleton<MetadataSourceJournalGate>();
            services.AddScoped<MetadataSourceJournal>();
            services.AddScoped<MetadataReplicaProjection>();
            services.AddScoped<MetadataSourceFeed>();
        });
        try
        {
            await using var scope = provider.CreateAsyncScope(); var sp = scope.ServiceProvider;
            var db = sp.GetRequiredService<BakabaseDbContext>();
            db.ResourcesV2.AddRange(Enumerable.Range(1, 5).Select(id => new ResourceDbModel {Id = id, Path = "/resource/" + id}));
            db.CustomProperties.Add(new CustomPropertyDbModel {Id = 73, Name = "Tags", Type = PropertyType.Tags,
                CreatedAt = DateTime.Now, Options = "{\"Tags\":[]}"});
            await db.SaveChangesAsync();
            var feed = sp.GetRequiredService<MetadataSourceFeed>();
            var checkpoint = (await feed.ManifestAsync(default)).Start;
            var catalog = new Dictionary<string, string>();
            var scanned = new List<int>();
            var updated = false;
            for (var page = 0; page < 150 && !checkpoint.Complete; page++)
            {
                var batch = await feed.PageAsync(new(checkpoint, 2), default);
                Assert.AreEqual(checkpoint.Generation, batch.Next.Generation);
                foreach (var row in batch.CatalogUpserts) catalog[row.Kind + ":" + row.Key] = row.Json;
                scanned.AddRange(batch.Upserts.Select(row => row.ResourceId));
                checkpoint = batch.Next;
                if (!updated && scanned.Count == 2)
                {
                    updated = true;
                    await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE CustomProperties SET Name={"Renamed"},Options={"{\"Tags\":[{\"Value\":\"new-tag\",\"Name\":\"New tag\"}]}"} WHERE Id=73");
                }
            }
            Assert.IsTrue(updated);
            Assert.IsTrue(checkpoint.Complete);
            Assert.IsNull(checkpoint.Cursor);
            CollectionAssert.AreEqual(new[] {1,2,3,4,5}, scanned,
                "A catalog-only edit must not repeat or discard already scanned resources.");
            var property = JObject.Parse(catalog["customProperties:73"]);
            Assert.AreEqual("Renamed", (string?)property["name"]);
            StringAssert.Contains(property.ToString(), "new-tag");
            Assert.AreEqual((await feed.ManifestAsync(default)).Start.CatalogRevision, checkpoint.CatalogRevision);

            // A completed replica refreshes the same small catalog without replaying resources.
            await db.Database.ExecuteSqlRawAsync("UPDATE CustomProperties SET Name='Renamed again' WHERE Id=73");
            var refreshed = false;
            for (var page = 0; page < 100; page++)
            {
                var batch = await feed.PageAsync(new(checkpoint, 2), default);
                Assert.AreEqual(0, batch.Upserts.Count);
                Assert.IsTrue(batch.Next.Complete);
                refreshed |= batch.CatalogUpserts.Any(c => c.Kind == "customProperties" && c.Json.Contains("Renamed again"));
                checkpoint = batch.Next;
                if (checkpoint.Cursor == null) break;
            }
            Assert.IsTrue(refreshed);
            Assert.IsNull(checkpoint.Cursor);
            Assert.AreEqual((await feed.ManifestAsync(default)).Start.CatalogRevision, checkpoint.CatalogRevision);
        }
        finally { if (provider is IAsyncDisposable disposable) await disposable.DisposeAsync(); }
    }
    [TestMethod]
    public async Task Readonly_summaries_follow_snapshots_updates_and_tombstones_without_exporting_task_internals()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider(services =>
        {
            services.AddSingleton<INodeIdentityProvider>(new Identity());
            services.AddSingleton<MetadataSourceJournalGate>();
            services.AddScoped<MetadataSourceJournal>();
            services.AddScoped<MetadataReplicaProjection>();
            services.AddScoped<MetadataSourceFeed>();
        });
        var root = TestServiceBuilder.NewTestDirectory();
        try
        {
            using var scope = provider.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
            var task = new AcquisitionTaskDbModel {Id = 2, Title = "Alpha", Status = AcquisitionStatus.Waiting,
                CreatedAt = DateTime.Now, UpdatedAt = DateTime.Now, WaitReason = AcquisitionWaitReason.NoLinks, PlanJson = "private-plan", LeadValue = "private-link"};
            db.AcquisitionTasks.Add(task);
            db.CollectionMemoTargets.Add(new() {Id = 2, Name = "Book", NormalizedName = "BOOK"});
            var range = new CollectionMemoRangeDbModel {Id = 2, TargetId = 2, EndAt = DateTime.UtcNow, Note = "Read"};
            db.CollectionMemoRanges.Add(range);
            db.CollectionMemoSettings.Add(new() {Id = 1, StartAt = range.EndAt.AddDays(-2), Reverse = false});
            await db.SaveChangesAsync();
            var feed = scope.ServiceProvider.GetRequiredService<MetadataSourceFeed>();
            var head = await feed.ManifestAsync(default);
            var store = new MetadataReplicaStore(root);
            var cursor = await store.BeginSnapshotAsync(head.Identity, head.Start.Generation, head.Start.Sequence, head.Start.Cursor);
            async Task CatchUp()
            {
                for (var i = 0; i < 300; i++)
                {
                    var batch = await feed.PageAsync(new(cursor, 1), default);
                    await store.ApplyBatchAsync(head.Identity, batch);
                    cursor = batch.Next;
                    if (cursor.Complete && cursor.Cursor == null) return;
                }
                Assert.Fail("The summary scan did not finish.");
            }
            async Task<JObject> Page(string op) => JObject.FromObject(await MetadataReplicaSummaries.ReadAsync(store,
                head.Identity, new(head.Identity.LibraryEpoch, op), default));

            await CatchUp();
            var tasks = await Page("acquisitionTaskSummaries");
            var row = (JObject)tasks["data"]![0]!;
            Assert.AreEqual(task.CreatedAt.ToUniversalTime().ToString("O"), (string?)row["createdAt"]);
            Assert.AreEqual((int)AcquisitionWaitReason.NoLinks, (int)row["waitReason"]!);
            Assert.AreEqual("Alpha", (string?)row["title"]);
            Assert.AreEqual("attention", (string?)row["stage"]);
            CollectionAssert.AreEquivalent(new[] {"id", "title", "status", "stage", "waitReason", "createdAt", "updatedAt"},
                row.Properties().Select(property => property.Name).ToArray());
            var memos = await Page("collectionMemoSummaries");
            Assert.AreEqual(false, (bool?)memos["settings"]!["reverse"]);
            Assert.AreEqual("Read", (string?)memos["data"]![0]!["ranges"]![0]!["note"]);

            task.Title = "Beta";
            task.BuilderId = "draft";
            task.PlanJson = null;
            task.Phase = "preparing";
            task.PlanRevision = 7;
            range.Note = "Finished";
            await db.SaveChangesAsync();
            await CatchUp();
            var draft = (await Page("acquisitionTaskSummaries"))["data"]![0]!;
            Assert.AreEqual("Beta", (string?)draft["title"]);
            Assert.AreEqual("preparing", (string?)draft["stage"]);
            Assert.AreEqual(7, (int?)draft["editableTitleRevision"]);
            Assert.AreEqual("Finished", (string?)(await Page("collectionMemoSummaries"))["data"]![0]!["ranges"]![0]!["note"]);

            task.DeletedAt = DateTime.UtcNow;
            await db.CollectionMemoTargets.Where(x => x.Id == 2).ExecuteDeleteAsync();
            await db.SaveChangesAsync();
            await CatchUp();
            Assert.AreEqual(0, (int)(await Page("acquisitionTaskSummaries"))["totalCount"]!);
            Assert.AreEqual(0, (int)(await Page("collectionMemoSummaries"))["totalCount"]!);
            Assert.AreEqual(0, (await store.ReadCatalogAllAsync(head.Identity, MetadataSummaryProjection.Ranges)).Count);
        }
        finally
        {
            if (provider is IAsyncDisposable disposable) await disposable.DisposeAsync();
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    [TestMethod]
    public async Task Preference_catalog_scores_and_feedback_sync_into_replica_and_support_recommended_query()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider(services =>
        {
            services.AddSingleton<INodeIdentityProvider>(new Identity());
            services.AddSingleton<MetadataSourceJournalGate>();
            services.AddScoped<MetadataSourceJournal>();
            services.AddScoped<MetadataReplicaProjection>();
            services.AddScoped<MetadataSourceFeed>();
        });
        var root = TestServiceBuilder.NewTestDirectory();
        try
        {
            await using var scope = provider.CreateAsyncScope();
            var sp = scope.ServiceProvider;
            var db = sp.GetRequiredService<BakabaseDbContext>();
            db.ResourcesV2.AddRange(
                new ResourceDbModel {Id = 1, Path = "/r/1"},
                new ResourceDbModel {Id = 2, Path = "/r/2"},
                new ResourceDbModel {Id = 3, Path = "/r/3", PlayedAt = DateTime.UtcNow},
                new ResourceDbModel {Id = 4, Path = "/r/4"});
            var profile = new Bakabase.Modules.Preference.Models.Db.PreferenceProfileDbModel
            {
                Name = "Default", Enabled = true, Priority = 10, CreatedAt = DateTime.Now
            };
            db.PreferenceProfiles.Add(profile);
            await db.SaveChangesAsync();

            db.ResourcePreferenceScores.AddRange(
                new Bakabase.Modules.Preference.Models.Db.ResourcePreferenceScoreDbModel
                {
                    ResourceId = 1, ProfileId = profile.Id, Score = 82m,
                    Tier = Bakabase.InsideWorld.Models.Constants.PreferenceTier.StronglyRecommended,
                    EvaluatedAt = DateTime.Now
                },
                new Bakabase.Modules.Preference.Models.Db.ResourcePreferenceScoreDbModel
                {
                    ResourceId = 2, ProfileId = profile.Id, Score = 61m,
                    Tier = Bakabase.InsideWorld.Models.Constants.PreferenceTier.Recommended,
                    EvaluatedAt = DateTime.Now
                },
                new Bakabase.Modules.Preference.Models.Db.ResourcePreferenceScoreDbModel
                {
                    ResourceId = 3, ProfileId = profile.Id, Score = 95m,
                    Tier = Bakabase.InsideWorld.Models.Constants.PreferenceTier.StronglyRecommended,
                    EvaluatedAt = DateTime.Now
                });
            // Resource 4 has no computed score row yet, only explicit Like feedback.
            db.PreferenceFeedbacks.Add(new Bakabase.Modules.Preference.Models.Db.PreferenceFeedbackDbModel
            {
                ResourceId = 4,
                Verdict = Bakabase.InsideWorld.Models.Constants.PreferenceFeedbackVerdict.Like,
                CreatedAt = DateTime.Now
            });
            await db.SaveChangesAsync();

            var feed = sp.GetRequiredService<MetadataSourceFeed>();
            var head = await feed.ManifestAsync(default);
            var store = new MetadataReplicaStore(root);
            var cursor = await store.BeginSnapshotAsync(head.Identity, head.Start.Generation, head.Start.Sequence, head.Start.Cursor);
            async Task CatchUp()
            {
                for (var i = 0; i < 300; i++)
                {
                    var batch = await feed.PageAsync(new(cursor, 20), default);
                    await store.ApplyBatchAsync(head.Identity, batch);
                    cursor = batch.Next;
                    if (cursor.Complete && cursor.Cursor == null) return;
                }
                Assert.Fail("Metadata replica catch-up did not finish.");
            }

            await CatchUp();

            var query = new MetadataReplicaQuery(store);
            var recommendedQuery = new Bakabase.Service.Models.Input.ResourceSearchInputModel
            {
                Page = 1,
                PageSize = 12,
                Orders =
                [
                    new Bakabase.Abstractions.Models.Input.ResourceSearchOrderInputModel
                    {
                        Property = Bakabase.InsideWorld.Models.Constants.Aos.ResourceSearchSortableProperty.PreferenceScore,
                        Asc = false
                    }
                ],
                Group = new Bakabase.Service.Models.Input.ResourceSearchFilterGroupInputModel
                {
                    Combinator = SearchCombinator.And,
                    Filters =
                    [
                        new Bakabase.Service.Models.Input.ResourceSearchFilterInputModel
                        {
                            PropertyPool = PropertyPool.Internal,
                            PropertyId = (int)Bakabase.InsideWorld.Models.Constants.ResourceProperty.PlayedAt,
                            Operation = SearchOperation.IsNull
                        },
                        new Bakabase.Service.Models.Input.ResourceSearchFilterInputModel
                        {
                            PropertyPool = PropertyPool.Internal,
                            PropertyId = (int)Bakabase.InsideWorld.Models.Constants.ResourceProperty.PreferenceTier,
                            Operation = SearchOperation.In,
                            DbValue = new List<string>
                            {
                                ((int)Bakabase.InsideWorld.Models.Constants.PreferenceTier.StronglyRecommended).ToString(),
                                ((int)Bakabase.InsideWorld.Models.Constants.PreferenceTier.Recommended).ToString()
                            }.SerializeAsStandardValue(StandardValueType.ListString)
                        }
                    ]
                }
            };

            var initialResult = await query.SearchAsync(head.Identity, recommendedQuery);
            var initialIds = initialResult.ResourceJson.Select(j => (int)JObject.Parse(j)["id"]!).ToArray();
            CollectionAssert.AreEqual(new[] {4, 1, 2}, initialIds);

            // Disliking resource 1 should emit a journal delta and demote it out of Recommended in the replica.
            db.PreferenceFeedbacks.Add(new Bakabase.Modules.Preference.Models.Db.PreferenceFeedbackDbModel
            {
                ResourceId = 1,
                Verdict = Bakabase.InsideWorld.Models.Constants.PreferenceFeedbackVerdict.Dislike,
                CreatedAt = DateTime.Now
            });
            await db.SaveChangesAsync();
            await CatchUp();

            var afterDislike = await query.SearchAsync(head.Identity, recommendedQuery);
            var afterIds = afterDislike.ResourceJson.Select(j => (int)JObject.Parse(j)["id"]!).ToArray();
            CollectionAssert.AreEqual(new[] {4, 2}, afterIds);
        }
        finally
        {
            if (provider is IAsyncDisposable disposable) await disposable.DisposeAsync();
            if (Directory.Exists(root)) Directory.Delete(root, true);
        }
    }

    private sealed class Identity : INodeIdentityProvider
    { public Task<NodeIdentity> GetAsync(CancellationToken cancellationToken = default) => Task.FromResult(new NodeIdentity("owner", "epoch", "Owner")); }
}
