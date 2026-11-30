using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Components.Resolvers;
using Bootstrap.Models.ResponseModels;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json;

namespace Bakabase.InsideWorld.Business.Services;

public record ResourceReviewItem(int Id, string Path, bool IsFile)
{
    public string DisplayName => System.IO.Path.GetFileName(Path.TrimEnd('/', '\\'));
}

public class ResourceReviewService(BakabaseDbContext db, IUserStoragePolicy storage,
    ResourceMoveGuard moveGuard, IServiceProvider services)
{
    private IQueryable<ResourceDbModel> MissingRecords() => db.ResourcesV2.AsNoTracking().Where(row =>
        row.Status == ResourceStatus.Absent && row.Path != null && row.Path != "" &&
        db.ResourceSourceLinks.Any(link => link.ResourceId == row.Id && link.Source == ResourceSource.PathMark) &&
        !db.ResourceSourceLinks.Any(link => link.ResourceId == row.Id && link.Source != ResourceSource.PathMark));

    public async Task<SearchResponse<ResourceReviewItem>> GetMissing(int page, int pageSize, CancellationToken ct)
    {
        var query = MissingRecords();
        var total = await query.CountAsync(ct);
        var rows = await query.OrderBy(row => row.Path).ThenBy(row => row.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(row => new ResourceReviewItem(row.Id, row.Path!, row.IsFile)).ToListAsync(ct);
        return new(rows, total, page, pageSize);
    }

    public Task<int[]> GetMissingIds(CancellationToken ct) =>
        MissingRecords().OrderBy(row => row.Id).Select(row => row.Id).ToArrayAsync(ct);

    public async Task<int> RemoveMissing(int[] selectedIds, CancellationToken ct)
    {
        var ids = selectedIds.Distinct().ToArray();
        if (ids.Length == 0) return 0;
        var reservation = $"cleanup-missing-{Guid.NewGuid():N}";
        await ResourceSyncService.ResourceMarkEditGate.WaitAsync(ct);
        try
        {
            var candidates = await MissingRecords().Where(row => ids.Contains(row.Id)).ToListAsync(ct);
            var entriesByParent = new Dictionary<string, HashSet<string>?>(StringComparer.OrdinalIgnoreCase);
            var verified = new List<ResourceDbModel>();
            foreach (var row in candidates)
            {
                ct.ThrowIfCancellationRequested();
                var path = row.Path!.StandardizePath()!;
                var parent = Path.GetDirectoryName(path);
                if (parent == null || !storage.IsPathAllowed(path) || moveGuard.IsResourceLocked(row.Id)) continue;
                if (!entriesByParent.TryGetValue(parent, out var entries))
                    entriesByParent[parent] = entries = ResourceSyncService.ReadDirectoryEntries(parent, storage, ct);
                // Reappeared paths (including a different entry type) and unreachable disks need review.
                if (entries != null && !entries.Contains(path)) verified.Add(row);
            }
            if (verified.Count == 0) return 0;
            if (!moveGuard.TryReserve(reservation, verified.Select(r => r.Id), verified.Select(r => r.Path), out _))
                return 0;
            var byId = verified.ToDictionary(r => r.Id);
            var keys = byId.Keys.ToArray();
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var current = await MissingRecords().Where(r => keys.Contains(r.Id)).ToListAsync(ct);
            var remove = current.Where(r => r.Path == byId[r.Id].Path && r.IsFile == byId[r.Id].IsFile)
                .Select(r => r.Id).ToArray();
            await ResourceRecordCleanup.DeleteWithinTransaction(db, remove, ct);
            await transaction.CommitAsync(ct);
            ResourceRecordCleanup.PublishCommitted(services, remove);
            return remove.Length;
        }
        finally
        {
            moveGuard.Release(reservation);
            ResourceSyncService.ResourceMarkEditGate.Release();
        }
    }

    public async Task<SearchResponse<ResourceReviewItem>?> GetMarkResources(int id, int page, int pageSize, CancellationToken ct)
    {
        var marks = await db.PathMarks.AsNoTracking().Where(m => m.Type == PathMarkType.Resource &&
            !m.IsDeleted && m.SyncStatus != PathMarkSyncStatus.PendingDelete).ToListAsync(ct);
        var mark = marks.Find(m => m.Id == id);
        if (mark == null) return null;
        storage.EnsurePathAllowed(mark.Path);
        var groups = (await db.ExtensionGroups.AsNoTracking().ToListAsync(ct)).ToDictionary(g => g.Id, g => g.ToDomainModel());
        var config = ResourceMarkRules.Resolve(id, mark.ConfigJson, groups);
        var boundaries = marks.Where(m => m.Path.IsPathUnder(mark.Path) &&
            JsonConvert.DeserializeObject<ResourceMarkConfig>(m.ConfigJson)?.IsResourceBoundary == true)
            .Select(m => m.Path);
        var matches = ResourceMarkPathMatcher.Create(mark.Path, config, boundaries);

        // Older imports can predate source links. A persisted effect on the current path
        // also identifies a discovered resource, but the current rule must still match it.
        var rows = db.ResourcesV2.AsNoTracking().Where(row => row.Path != null && row.Status == ResourceStatus.Active &&
            (db.ResourceSourceLinks.Any(link => link.ResourceId == row.Id && link.Source == ResourceSource.PathMark) ||
             db.ResourceMarkEffects.Any(effect => effect.MarkId == id && effect.Path == row.Path)))
            .OrderBy(row => row.Path).ThenBy(row => row.Id)
            .Select(row => new ResourceReviewItem(row.Id, row.Path!, row.IsFile));
        var total = 0;
        var items = new List<ResourceReviewItem>();
        var skip = (page - 1) * pageSize;
        await foreach (var row in rows.AsAsyncEnumerable().WithCancellation(ct))
        {
            if (!matches(row.Path, row.IsFile)) continue;
            if (total >= skip && items.Count < pageSize) items.Add(row);
            total++;
        }
        return new(items, total, page, pageSize);
    }
}
