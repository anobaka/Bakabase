using Bakabase.Modules.Comparison.Components;
using Bakabase.Modules.Comparison.Models.Db;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.Modules.Comparison.Services;

public static class ComparisonResultCleanup
{
    /// <summary>Remove deleted vertices from every stored plan. Preserve scores and rule evidence on surviving edges.</summary>
    public static async Task RemoveResourcesAsync<TDbContext>(TDbContext db, int[] ids, CancellationToken ct = default)
        where TDbContext : DbContext, IComparisonDbContext
    {
        if (ids.Length == 0) return;
        await using var transaction = db.Database.CurrentTransaction == null
            ? await db.Database.BeginTransactionAsync(ct) : null;
        var affectedIds = await db.ComparisonResultGroupMembers.Where(m => ids.Contains(m.ResourceId)).Select(m => m.GroupId)
            .Union(db.ComparisonResultPairs.Where(p => ids.Contains(p.Resource1Id) || ids.Contains(p.Resource2Id)).Select(p => p.GroupId))
            .ToArrayAsync(ct);
        if (affectedIds.Length > 0)
        {
            await db.ComparisonResultPairs.Where(p => ids.Contains(p.Resource1Id) || ids.Contains(p.Resource2Id)).ExecuteDeleteAsync(ct);
            await db.ComparisonResultGroupMembers.Where(m => ids.Contains(m.ResourceId)).ExecuteDeleteAsync(ct);
            var groups = await db.ComparisonResultGroups.AsNoTracking().Where(g => affectedIds.Contains(g.Id)).ToListAsync(ct);
            var members = await db.ComparisonResultGroupMembers.AsNoTracking().Where(m => affectedIds.Contains(m.GroupId)).ToListAsync(ct);
            var edges = await db.ComparisonResultPairs.AsNoTracking().Where(p => affectedIds.Contains(p.GroupId))
                .Select(p => new {p.GroupId, p.Resource1Id, p.Resource2Id}).ToListAsync(ct);
            var membersByGroup = members.ToLookup(m => m.GroupId);
            var edgesByGroup = edges.ToLookup(e => e.GroupId, e => (e.Resource1Id, e.Resource2Id));
            foreach (var group in groups)
                await RepairGroup(db, group, membersByGroup[group.Id], edgesByGroup[group.Id], ct);
        }
        if (transaction != null) await transaction.CommitAsync(ct);
    }

    private static async Task RepairGroup<TDbContext>(TDbContext db, ComparisonResultGroupDbModel group,
        IEnumerable<ComparisonResultGroupMemberDbModel> groupMembers, IEnumerable<(int, int)> edges, CancellationToken ct)
        where TDbContext : DbContext, IComparisonDbContext
    {
        var members = groupMembers.ToDictionary(m => m.ResourceId);
        var components = ConnectedGroups(members.Keys, edges)
            .OrderByDescending(c => c.Any(id => members[id].IsSuggestedPrimary))
            .ThenByDescending(c => c.Count)
            .ThenBy(c => c.Min()).ToList();
        var oldMembers = db.ComparisonResultGroupMembers.Where(m => m.GroupId == group.Id);
        var oldPairs = db.ComparisonResultPairs.Where(p => p.GroupId == group.Id);
        var original = db.ComparisonResultGroups.Where(g => g.Id == group.Id);
        if (components.Count == 0)
        {
            await oldPairs.ExecuteDeleteAsync(ct);
            await oldMembers.ExecuteDeleteAsync(ct);
            await original.ExecuteDeleteAsync(ct);
            return;
        }

        // The old group keeps its id for the component containing its recommendation, or the largest surviving one.
        // Split groups inherit the original review visibility and comparison timestamp.
        foreach (var component in components.Skip(1))
        {
            var split = group with { Id = 0, MemberCount = component.Count };
            db.ComparisonResultGroups.Add(split);
            await db.SaveChangesAsync(ct);
            db.Entry(split).State = EntityState.Detached;
            var primary = ChoosePrimary(component);
            await oldMembers.Where(m => component.Contains(m.ResourceId)).ExecuteUpdateAsync(s => s
                .SetProperty(m => m.GroupId, split.Id).SetProperty(m => m.IsSuggestedPrimary, m => m.ResourceId == primary), ct);
            await oldPairs.Where(p => component.Contains(p.Resource1Id) && component.Contains(p.Resource2Id))
                .ExecuteUpdateAsync(s => s.SetProperty(p => p.GroupId, split.Id), ct);
        }
        var first = components[0];
        var firstPrimary = ChoosePrimary(first);
        await oldPairs.Where(p => !first.Contains(p.Resource1Id) || !first.Contains(p.Resource2Id)).ExecuteDeleteAsync(ct);
        await oldMembers.Where(m => !first.Contains(m.ResourceId)).ExecuteDeleteAsync(ct);
        await oldMembers.Where(m => m.IsSuggestedPrimary != (m.ResourceId == firstPrimary))
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.IsSuggestedPrimary, m => m.ResourceId == firstPrimary), ct);
        await original.ExecuteUpdateAsync(s => s.SetProperty(g => g.MemberCount, first.Count), ct);

        int ChoosePrimary(List<int> ids) => ids.Select(id => members[id])
            .OrderByDescending(m => m.IsSuggestedPrimary).ThenByDescending(m => m.PreferenceScore)
            .ThenBy(m => m.ResourceId).First().ResourceId;
    }

    internal static List<List<int>> ConnectedGroups(IEnumerable<int> resourceIds, IEnumerable<(int, int)> pairs)
    {
        var parent = resourceIds.ToDictionary(id => id);
        int Find(int id)
        {
            while (id != parent[id])
            {
                parent[id] = parent[parent[id]];
                id = parent[id];
            }
            return id;
        }
        foreach (var (left, right) in pairs)
        {
            if (left != right && parent.ContainsKey(left) && parent.ContainsKey(right))
                parent[Find(left)] = Find(right);
        }
        return parent.Keys.ToArray().GroupBy(Find).Where(g => g.Count() > 1).Select(g => g.ToList()).ToList();
    }
}
