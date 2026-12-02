using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bakabase.InsideWorld.Business.Services;

public partial class PathMarkService<TDbContext>
{
    public async Task<PathMarkTransferResult> Transfer(int id, string sourcePath, string destinationPath, bool copy,
        CancellationToken ct)
    {
        storage.EnsurePathAllowed(sourcePath);
        storage.EnsurePathAllowed(destinationPath);
        var from = NormalizeTransferPath(sourcePath);
        var to = NormalizeTransferPath(destinationPath);
        var db = serviceProvider.GetRequiredService<TDbContext>();
        var marks = db.Set<PathMarkDbModel>();
        var type = await marks.AsNoTracking().Where(m => m.Id == id).Select(m => (PathMarkType?)m.Type)
            .SingleOrDefaultAsync(ct);
        if (type == null) return PathMarkTransferResult.SourceChanged;

        // An in-flight sync must finish its old-path snapshot before the moved mark can become pending.
        SemaphoreSlim gate;
        if (type == PathMarkType.Resource)
        {
            gate = ResourceSyncService.ResourceMarkEditGate;
            await gate.WaitAsync(ct);
        }
        else gate = await MediaLibraryMutationGate.Acquire(serviceProvider.GetRequiredService<GlobalCacheVault>());

        PathMarkDbModel saved;
        try
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var mark = await marks.AsNoTracking().SingleOrDefaultAsync(m => m.Id == id, ct);
            if (mark == null || mark.Type != type || mark.IsDeleted || mark.SyncStatus == PathMarkSyncStatus.PendingDelete ||
                !SameTransferPath(mark.Path, from)) return PathMarkTransferResult.SourceChanged;
            if (SameTransferPath(from, to)) return PathMarkTransferResult.AlreadyPresent;

            var candidates = marks.AsNoTracking().Where(m => m.Type == mark.Type && !m.IsDeleted &&
                m.SyncStatus != PathMarkSyncStatus.PendingDelete && m.Priority == mark.Priority &&
                m.ExpiresInSeconds == mark.ExpiresInSeconds);
            if (!IsWindowsPath(to)) candidates = candidates.Where(m => m.Path == to);
            var existing = await candidates.Select(m => new {m.Path, m.ConfigJson}).ToListAsync(ct);
            if (existing.Any(m => SameTransferPath(m.Path, to) && SameDefinition(m.ConfigJson, mark.ConfigJson)))
                return PathMarkTransferResult.AlreadyPresent;

            var now = DateTime.UtcNow;
            saved = mark with {Path = to, UpdatedAt = now, SyncStatus = PathMarkSyncStatus.Pending,
                SyncedAt = null, SyncError = null};
            if (copy)
            {
                saved.Id = 0;
                saved.CreatedAt = now;
                marks.Add(saved);
                await db.SaveChangesAsync(ct);
                db.Entry(saved).State = EntityState.Detached;
            }
            else
            {
                // Retain the ID and its effect ledger so sync can reconcile the old and new locations.
                await marks.Where(m => m.Id == id).ExecuteUpdateAsync(set => set
                    .SetProperty(m => m.Path, to).SetProperty(m => m.UpdatedAt, now)
                    .SetProperty(m => m.SyncStatus, PathMarkSyncStatus.Pending)
                    .SetProperty(m => m.SyncedAt, (DateTime?)null).SetProperty(m => m.SyncError, (string?)null), ct);
            }
            await transaction.CommitAsync(ct);
            orm.ClearCache();
        }
        finally { gate.Release(); }

        await NotifyPathMarkStatusChange(saved);
        await TriggerImmediateSyncIfEnabled(saved.Id);
        return PathMarkTransferResult.Applied;
    }

    private static string NormalizeTransferPath(string path)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        if (path.StartsWith('/') && !path.StartsWith("//", StringComparison.Ordinal))
            return "/" + string.Join('/', path.Split('/', StringSplitOptions.RemoveEmptyEntries));
        return path.StandardizePath()!;
    }

    private static bool IsWindowsPath(string path) =>
        path.StartsWith("//", StringComparison.Ordinal) || (path.Length >= 2 && path[1] == ':');

    private static bool SameTransferPath(string left, string right) =>
        string.Equals(left, right, IsWindowsPath(right) ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal);

    private static bool SameDefinition(string left, string right)
    {
        if (left == right) return true;
        try { return JToken.DeepEquals(JToken.Parse(left), JToken.Parse(right)); }
        catch (JsonException) { return false; }
    }
}
