using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Resolvers;
using Bootstrap.Components.Orm;
using Bootstrap.Extensions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.InsideWorld.Business.Services;

public partial class PathMarkService<TDbContext>
{
    public async Task<ResourceMarkChangePreview> PreviewResourceChange(int id, string? configJson, CancellationToken ct)
    {
        var db = serviceProvider.GetRequiredService<BakabaseDbContext>();
        return (await InspectResourceChange(db, id, configJson, ct)).Preview;
    }

    public async Task<bool> ApplyResourceChange(int id, ResourceMarkChangeRequest request, CancellationToken ct)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(request.ConfigJson);
        var db = serviceProvider.GetRequiredService<BakabaseDbContext>();
        var ids = request.RemoveResourceIds?.Distinct().ToArray() ?? [];
        var moveGuard = serviceProvider.GetRequiredService<ResourceMoveGuard>();
        var reservation = $"edit-mark-{Guid.NewGuid():N}";
        var reserved = false;
        await ResourceSyncService.ResourceMarkEditGate.WaitAsync(ct);
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var (mark, preview) = await InspectResourceChange(db, id, request.ConfigJson, ct);
            if (preview.Revision != request.Revision)
            {
                // A repeated request after a lost response is safe only if every requested
                // deletion already happened and the saved definition is exactly the requested one.
                return mark.ConfigJson == request.ConfigJson && mark.Priority == request.Priority &&
                       mark.ExpiresInSeconds == request.ExpiresInSeconds &&
                       !await db.ResourcesV2.AnyAsync(row => ids.Contains(row.Id), ct);
            }

            var selectedIds = ids.ToHashSet();
            var chosen = preview.Retired.Where(r => !r.Protected && selectedIds.Contains(r.Id)).ToArray();
            if (chosen.Length != ids.Length) return false;
            if (ids.Length > 0)
            {
                reserved = moveGuard.TryReserve(reservation, ids, chosen.Select(r => r.Path), out _);
                if (!reserved) return false;
                await ResourceRecordCleanup.DeleteWithinTransaction(db, ids, ct);
            }

            // Historical ownership entries must stop claiming paths that the user chose to keep.
            // Delete the precise ledger rows read in the transaction, independent of path casing.
            var retiredPaths = preview.Retired.Select(r => r.Path.StandardizePath()!).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var effects = await db.ResourceMarkEffects.AsNoTracking().Where(e => e.MarkId == id).ToListAsync(ct);
            var obsolete = effects.Where(e => retiredPaths.Contains(e.Path.StandardizePath()!)).Select(e => e.Id).ToArray();
            if (obsolete.Length > 0) await db.ResourceMarkEffects.Where(e => obsolete.Contains(e.Id)).ExecuteDeleteAsync(ct);

            var updated = await db.PathMarks.Where(m => m.Id == id && !m.IsDeleted && m.ConfigJson == mark.ConfigJson &&
                m.UpdatedAt == mark.UpdatedAt).ExecuteUpdateAsync(update => update
                .SetProperty(m => m.ConfigJson, request.ConfigJson)
                .SetProperty(m => m.Priority, request.Priority)
                .SetProperty(m => m.ExpiresInSeconds, request.ExpiresInSeconds)
                .SetProperty(m => m.SyncStatus, PathMarkSyncStatus.Pending)
                .SetProperty(m => m.SyncError, (string?)null)
                .SetProperty(m => m.UpdatedAt, DateTime.UtcNow), ct);
            if (updated != 1) return false;
            await transaction.CommitAsync(ct);
            orm.ClearCache();
            serviceProvider.GetRequiredService<FullMemoryCacheResourceService<TDbContext, ResourceMarkEffectDbModel,int>>().ClearCache();
            ResourceRecordCleanup.PublishCommitted(serviceProvider, ids);
        }
        finally
        {
            if (reserved) moveGuard.Release(reservation);
            ResourceSyncService.ResourceMarkEditGate.Release();
        }

        var current = await orm.GetByKey(id);
        if (current != null) await NotifyPathMarkStatusChange(current);
        await TriggerImmediateSyncIfEnabled(id);
        return true;
    }

    private async Task<(PathMarkDbModel Mark, ResourceMarkChangePreview Preview)> InspectResourceChange(
        BakabaseDbContext db, int id, string? nextJson, CancellationToken ct)
    {
        var marks = await db.PathMarks.AsNoTracking().Where(m => m.Type == PathMarkType.Resource && !m.IsDeleted &&
            m.SyncStatus != PathMarkSyncStatus.PendingDelete).ToListAsync(ct);
        var mark = marks.SingleOrDefault(m => m.Id == id) ?? throw new InvalidOperationException("Resource mark no longer exists.");
        storage.EnsurePathAllowed(mark.Path);
        var groups = (await db.ExtensionGroups.AsNoTracking().ToListAsync(ct)).ToDictionary(g => g.Id, g => g.ToDomainModel());
        // Reject an invalid new definition. Historical definitions may be malformed or refer to
        // removed extension groups; their owner must still be able to repair a rule without deleting data.
        var next = nextJson == null ? null : ResourceMarkRules.Resolve(id, nextJson, groups);
        if (next != null) _ = ResourceMarkPathMatcher.Create(mark.Path, next);
        var otherMarks = marks.Where(m => m.Id != id).ToArray();
        string[] oldBoundaries;
        Func<string, bool, bool> oldRule;
        Func<string, bool, bool>? newRule;
        Func<string, bool, bool>[] otherRules;
        try
        {
            var configs = marks.ToDictionary(m => m.Id, m => ResourceMarkRules.Resolve(m.Id, m.ConfigJson, groups));
            oldBoundaries = marks.Where(m => configs[m.Id].IsResourceBoundary).Select(m => m.Path).ToArray();
            oldRule = ResourceMarkPathMatcher.Create(mark.Path, configs[id], oldBoundaries);
            var boundaries = otherMarks.Where(m => configs[m.Id].IsResourceBoundary).Select(m => m.Path).ToList();
            if (next?.IsResourceBoundary == true) boundaries.Add(mark.Path);
            newRule = next == null ? null : ResourceMarkPathMatcher.Create(mark.Path, next, boundaries);
            otherRules = otherMarks.Select(m => ResourceMarkPathMatcher.Create(m.Path, configs[m.Id], boundaries)).ToArray();
        }
        catch (Exception e) when (e is JsonException or ArgumentException or InvalidOperationException)
        {
            return (mark, BuildPreview(mark, nextJson, [], false));
        }
        var otherIds = otherMarks.Select(m => m.Id).ToHashSet();
        var effects = await db.ResourceMarkEffects.AsNoTracking().Select(e => new {e.MarkId, e.Path}).ToListAsync(ct);
        var ownPaths = effects.Where(e => e.MarkId == id).Select(e => e.Path.StandardizePath()!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var otherPaths = effects.Where(e => otherIds.Contains(e.MarkId)).Select(e => e.Path.StandardizePath()!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var rows = await db.ResourcesV2.AsNoTracking().Where(r => r.Path != null && r.Path != "")
            .OrderBy(r => r.Id).Select(r => new
            {
                r.Id, r.Path, r.IsFile,
                PathSource = db.ResourceSourceLinks.Any(l => l.ResourceId == r.Id && l.Source == ResourceSource.PathMark),
                OtherSource = db.ResourceSourceLinks.Any(l => l.ResourceId == r.Id && l.Source != ResourceSource.PathMark),
            }).ToListAsync(ct);
        var oldRoot = mark.Path.StandardizePath()!;
        var childBoundaries = oldBoundaries.Select(b => b.StandardizePath()!).Where(b => b.IsPathUnder(oldRoot)).ToArray();
        var guard = serviceProvider.GetRequiredService<ResourceMoveGuard>();
        var retired = new List<RetiredResourceRecord>();
        foreach (var row in rows)
        {
            ct.ThrowIfCancellationRequested();
            var path = row.Path!.StandardizePath()!;
            if (!ownPaths.Contains(path) && !(row.PathSource && oldRule(path, row.IsFile))) continue;
            if (newRule?.Invoke(path, row.IsFile) == true || !storage.IsPathAllowed(path)) continue;
            // An ancestor's ledger cannot claim a resource below a different boundary.
            if (childBoundaries.Any(b => path.IsPathEqualOrUnder(b))) continue;
            var shared = row.OtherSource || otherPaths.Contains(path) ||
                         otherRules.Any(matches => matches(path, row.IsFile)) || guard.IsResourceLocked(row.Id);
            retired.Add(new(row.Id,row.Path!,shared));
        }
        return (mark, BuildPreview(mark, nextJson, retired, true));
    }

    private static ResourceMarkChangePreview BuildPreview(PathMarkDbModel mark, string? nextJson,
        IReadOnlyList<RetiredResourceRecord> retired, bool coverageKnown)
    {
        var revisionData = JsonConvert.SerializeObject(new
        {
            mark.Id, mark.Path, mark.UpdatedAt, mark.ConfigJson, mark.Priority, mark.ExpiresInSeconds,
            Next = nextJson, Retired = retired, CoverageKnown = coverageKnown
        });
        var revision = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(revisionData)));
        return new(revision, retired, coverageKnown);
    }
}
