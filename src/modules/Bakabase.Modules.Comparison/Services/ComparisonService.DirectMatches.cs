using Bakabase.Abstractions.Models.Db;
using Bakabase.Modules.Comparison.Extensions;
using Bakabase.Modules.Comparison.Models.Input;
using Bakabase.Modules.Comparison.Models.View;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.Modules.Comparison.Services;

public partial class ComparisonService<TDbContext>
{
    // Older snapshots can outlive a resource that was removed before snapshot repair existed.
    private async Task RepairMissingMembersAsync(int planId, CancellationToken ct)
    {
        var missing = await (from member in DbContext.ComparisonResultGroupMembers
            join groupRow in DbContext.ComparisonResultGroups on member.GroupId equals groupRow.Id
            where groupRow.PlanId == planId && !DbContext.Set<ResourceDbModel>().Any(r => r.Id == member.ResourceId)
            select member.ResourceId).Distinct().ToArrayAsync(ct);
        if (missing.Length > 0) await ComparisonResultCleanup.RemoveResourcesAsync(DbContext, missing, ct);
    }

    public async Task<List<ComparisonDirectMatchesViewModel>> GetDirectMatchesAsync(int planId,
        ComparisonKeeperInputModel[] keepers, CancellationToken ct)
    {
        if (keepers is not { Length: > 0 }) return [];
        var requested = keepers.Distinct().ToArray();
        var groupIds = requested.Select(x => x.GroupId).Distinct().ToArray();
        var keeperIds = requested.Select(x => x.KeeperResourceId).Distinct().ToArray();
        var liveMembers = from member in DbContext.ComparisonResultGroupMembers
            join groupRow in DbContext.ComparisonResultGroups on member.GroupId equals groupRow.Id
            join resource in DbContext.Set<ResourceDbModel>() on member.ResourceId equals resource.Id
            where groupRow.PlanId == planId && groupIds.Contains(member.GroupId)
            select new { member.GroupId, member.ResourceId };
        var membership = await liveMembers.ToListAsync(ct);
        var live = membership.Select(m => (m.GroupId, m.ResourceId)).ToHashSet();
        var groups = requested.Where(k => live.Contains((k.GroupId, k.KeeperResourceId)))
            .ToDictionary(k => (k.GroupId, k.KeeperResourceId),
                k => new ComparisonDirectMatchesViewModel(k.GroupId, k.KeeperResourceId, []));
        if (groups.Count == 0) return [];

        // Do not read rule JSON or apply the network diagram's display limit to a bulk selection.
        var edges = await DbContext.ComparisonResultPairs.AsNoTracking()
            .Where(p => groupIds.Contains(p.GroupId) && (keeperIds.Contains(p.Resource1Id) || keeperIds.Contains(p.Resource2Id)))
            .OrderByDescending(p => p.TotalScore).ThenBy(p => p.Id)
            .Select(p => new { p.GroupId, p.Resource1Id, p.Resource2Id, p.TotalScore }).ToListAsync(ct);
        foreach (var edge in edges)
        {
            if (edge.Resource1Id == edge.Resource2Id || !live.Contains((edge.GroupId, edge.Resource1Id)) ||
                !live.Contains((edge.GroupId, edge.Resource2Id))) continue;
            if (groups.TryGetValue((edge.GroupId, edge.Resource1Id), out var first))
                first.Matches.Add(new(edge.Resource2Id, edge.TotalScore));
            if (groups.TryGetValue((edge.GroupId, edge.Resource2Id), out var second))
                second.Matches.Add(new(edge.Resource1Id, edge.TotalScore));
        }
        return groups.Values.ToList();
    }

    public async Task<ComparisonResultPairViewModel?> GetDirectPairAsync(int planId, int groupId,
        int keeperResourceId, int resourceId, CancellationToken ct)
    {
        if (keeperResourceId == resourceId) return null;
        var row = await (from edge in DbContext.ComparisonResultPairs.AsNoTracking()
            join groupRow in DbContext.ComparisonResultGroups on edge.GroupId equals groupRow.Id
            join first in DbContext.Set<ResourceDbModel>() on edge.Resource1Id equals first.Id
            join second in DbContext.Set<ResourceDbModel>() on edge.Resource2Id equals second.Id
            where groupRow.Id == groupId && groupRow.PlanId == planId &&
                ((edge.Resource1Id == keeperResourceId && edge.Resource2Id == resourceId) ||
                 (edge.Resource1Id == resourceId && edge.Resource2Id == keeperResourceId))
            select edge).FirstOrDefaultAsync(ct);
        return row?.ToViewModel();
    }
}
