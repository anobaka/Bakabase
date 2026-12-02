using Bakabase.Abstractions.Models.Db;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Comparison.Abstractions.Services;
using Bakabase.Modules.Comparison.Models.Db;
using Bakabase.Modules.Comparison.Models.Input;
using Bakabase.Modules.Comparison.Services;
using Bakabase.TestKit.Utils;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.Comparison.Tests;

[TestClass]
public class ComparisonSnapshotTests
{
    private const string Evidence = """[{"ruleId":7,"order":1,"score":1,"weight":2,"value1":"left","value2":"right"}]""";
    private IServiceProvider _provider = null!;
    private BakabaseDbContext _db = null!;
    private IComparisonService _service = null!;

    [TestInitialize]
    public async Task Initialize()
    {
        _provider = await TestServiceBuilder.BuildServiceProvider();
        _db = _provider.GetRequiredService<BakabaseDbContext>();
        _service = _provider.GetRequiredService<IComparisonService>();
    }

    [TestCleanup]
    public void Dispose()
    {
        (_provider as IDisposable)?.Dispose();
    }

    private static ComparisonResultPairDbModel Edge(int groupId, int left, int right, double score) =>
        new() { GroupId = groupId, Resource1Id = left, Resource2Id = right, TotalScore = score, RuleScoresJson = Evidence };

    private async Task<ComparisonResultGroupDbModel> SeedGroup(int planId, int[] ids, bool hidden = false)
    {
        var group = new ComparisonResultGroupDbModel { PlanId = planId, MemberCount = ids.Length, IsHidden = hidden };
        _db.ComparisonResultGroups.Add(group);
        await _db.SaveChangesAsync();
        _db.ComparisonResultGroupMembers.AddRange(ids.Select(id => new ComparisonResultGroupMemberDbModel
        {
            GroupId = group.Id, ResourceId = id, IsSuggestedPrimary = id == ids[0], PreferenceScore = id, SizeBytes = id
        }));
        await _db.SaveChangesAsync();
        return group;
    }

    private async Task<int[]> AddResources(int count)
    {
        var resources = Enumerable.Range(1, count).Select(i => new ResourceDbModel {Path = "/media/" + i}).ToArray();
        _db.ResourcesV2.AddRange(resources);
        await _db.SaveChangesAsync();
        return resources.Select(r => r.Id).ToArray();
    }

    [TestMethod]
    public async Task DirectNeighborsIgnoreDiagramLimitAndRejectUnrelatedPlanGroupOrIndirectMember()
    {
        var ids = await AddResources(1004);
        var group = await SeedGroup(91, ids);
        var keeper = ids[0];
        var indirect = ids[^1];
        var lowScore = ids[^2];
        _db.ComparisonResultPairs.AddRange(ids.Skip(1).SkipLast(1).Select(id =>
            id == lowScore ? Edge(group.Id, id, keeper, 70) : Edge(group.Id, keeper, id, 99)));
        _db.ComparisonResultPairs.Add(Edge(group.Id, lowScore, indirect, 95));
        await _db.SaveChangesAsync();
        var graph = await _service.GetResultGroupPairsAsync(group.Id);
        Assert.IsTrue(graph.IsTruncated);
        Assert.IsFalse(graph.Pairs.Any(p => p.Resource1Id == lowScore && p.Resource2Id == keeper));

        var ct = CancellationToken.None;
        var result = await _service.GetDirectMatchesAsync(91, [
            new(group.Id, keeper), new(group.Id, lowScore), new(group.Id, keeper), new(group.Id, -1)
        ], ct);
        Assert.AreEqual(2, result.Count);
        var matches = result.Single(r => r.KeeperResourceId == keeper).Matches;
        Assert.AreEqual(1002, matches.Count);
        Assert.IsFalse(matches.Any(m => m.ResourceId == indirect || m.ResourceId == keeper));
        Assert.AreEqual(70d, matches.Single(m => m.ResourceId == lowScore).TotalScore);
        CollectionAssert.AreEquivalent(new[]{keeper, indirect}, result.Single(r => r.KeeperResourceId == lowScore)
            .Matches.Select(m => m.ResourceId).ToArray());
        var pair = await _service.GetDirectPairAsync(91, group.Id, keeper, lowScore, ct);
        Assert.AreEqual(lowScore, pair!.Resource1Id);
        Assert.AreEqual("left", pair.RuleScores!.Single().Value1);
        Assert.IsNull(await _service.GetDirectPairAsync(91, group.Id, keeper, indirect, ct));
        Assert.IsNull(await _service.GetDirectPairAsync(92, group.Id, keeper, lowScore, ct));
        Assert.AreEqual(0, (await _service.GetDirectMatchesAsync(92, [new(group.Id, keeper)], ct)).Count);
    }

    [TestMethod]
    public async Task ReadingLegacySnapshotDropsMembersWhoseResourcesAreAlreadyGone()
    {
        var ids = await AddResources(3);
        var group = await SeedGroup(1, ids);
        _db.ComparisonResultPairs.AddRange(Edge(group.Id, ids[0], ids[1], 81), Edge(group.Id, ids[1], ids[2], 86));
        await _db.SaveChangesAsync();
        // Recreate an old database where resource deletion did not maintain ComparisonResult tables.
        await _db.ResourcesV2.Where(r => r.Id == ids[1]).ExecuteDeleteAsync();

        var result = await _service.SearchResultGroupsAsync(1, new());
        Assert.AreEqual(0, result.Data!.Count);
        Assert.AreEqual(0, await _db.ComparisonResultGroupMembers.CountAsync());
        Assert.AreEqual(0, await _db.ComparisonResultPairs.CountAsync());
    }

    [TestMethod]
    public async Task RemovingBridgeSplitsAllAffectedPlansPreservingVisibilityEvidenceAndPreference()
    {
        var ids = await AddResources(7);
        var (a, b, bridge, d, e, leaf, outsider) = (ids[0], ids[1], ids[2], ids[3], ids[4], ids[5], ids[6]);
        var group = await SeedGroup(1, [a, b, bridge, d, e, leaf], hidden: true);
        var other = await SeedGroup(2, [outsider, bridge]);
        _db.ComparisonResultPairs.AddRange(Edge(group.Id, a, b, 90), Edge(group.Id, b, bridge, 91),
            Edge(group.Id, bridge, d, 92), Edge(group.Id, d, e, 93), Edge(group.Id, bridge, leaf, 94),
            Edge(other.Id, outsider, bridge, 95));
        await _db.SaveChangesAsync();

        // The reviewed deletion path owns this outer transaction. Its rollback must restore the exact snapshot.
        await using (var outer = await _db.Database.BeginTransactionAsync())
        {
            await ComparisonResultCleanup.RemoveResourcesAsync(_db, [bridge]);
            await outer.RollbackAsync();
        }
        Assert.AreEqual(6, (await _service.GetResultGroupAsync(group.Id))!.MemberCount);
        Assert.AreEqual(6, await _db.ComparisonResultPairs.CountAsync());

        await ComparisonResultCleanup.RemoveResourcesAsync(_db, [bridge]);
        await ComparisonResultCleanup.RemoveResourcesAsync(_db, [bridge]);
        var groups = await _service.SearchResultGroupsAsync(1, new() { IncludeHidden = true });
        Assert.AreEqual(2, groups.HiddenCount);
        Assert.AreEqual(2, groups.Data!.Count);
        Assert.IsTrue(groups.Data.All(g => g.MemberCount == 2 && g.IsHidden));
        var first = groups.Data.Single(g => g.Id == group.Id);
        Assert.AreEqual(a, first.Members!.Single(m => m.IsSuggestedPrimary).ResourceId);
        var split = groups.Data.Single(g => g.Id != group.Id);
        Assert.AreEqual(e, split.Members!.Single(m => m.IsSuggestedPrimary).ResourceId);
        var pair = await _service.GetDirectPairAsync(1, split.Id, e, d, CancellationToken.None);
        Assert.AreEqual(93d, pair!.TotalScore);
        Assert.AreEqual("right", pair.RuleScores!.Single().Value2);
        Assert.AreEqual(2, await _db.ComparisonResultPairs.CountAsync());
        Assert.IsFalse(await _db.ComparisonResultGroupMembers.AnyAsync(m => m.ResourceId == leaf || m.ResourceId == bridge));
        Assert.IsNull(await _service.GetResultGroupAsync(other.Id));
        Assert.AreEqual(0, (await _service.SearchResultGroupsAsync(1, new())).Data!.Count);
    }
}
