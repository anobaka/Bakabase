using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Infrastructures.Components.App;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>Confirm the selected database records. Only an explicitly requested file removal touches user storage.</summary>
public sealed class ReviewedResourceDeletion(BakabaseDbContext db, IUserStoragePolicy storage,
    ResourceMoveGuard moves, IServiceProvider services)
{
    private sealed record Row(int Id, string? Path, bool IsFile);
    private const string DirectPrefix = "files-v1:";

    public Task<ResourceDeletionReview> PreviewAsync(ReviewedResourceDeletionInput input, CancellationToken ct) =>
        SelectAsync(input, ct);

    private async Task<bool> StillInReviewedGroups(ResourceDeletionComparisonGroup[] groups,
        HashSet<int> selected, CancellationToken ct)
    {
        if (groups.Length == 0 || !selected.SetEquals(groups.SelectMany(g => g.ResourceIds))) return false;
        var groupIds = groups.Select(g => g.GroupId).Distinct().ToArray();
        var plans = await db.ComparisonResultGroups.AsNoTracking()
            .Where(g => groupIds.Contains(g.Id) && !g.IsHidden).ToDictionaryAsync(g => g.Id, g => g.PlanId, ct);
        // The keeper anchors the reviewed group and may also be an explicit deletion target.
        var relevant = selected.Concat(groups.Select(g => g.KeeperResourceId)).Distinct().ToArray();
        var membership = (await (from m in db.ComparisonResultGroupMembers.AsNoTracking()
            join r in db.ResourcesV2.AsNoTracking() on m.ResourceId equals r.Id
            where groupIds.Contains(m.GroupId) && relevant.Contains(m.ResourceId)
            select new { m.GroupId, m.ResourceId }).ToListAsync(ct)).Select(m => (m.GroupId,m.ResourceId)).ToHashSet();
        return groups.All(g => plans.TryGetValue(g.GroupId, out var planId) && planId == g.PlanId && membership.Contains((g.GroupId,g.KeeperResourceId)) &&
            g.ResourceIds.All(id => membership.Contains((g.GroupId,id))));
    }

    private async Task<ResourceDeletionReview> SelectAsync(ReviewedResourceDeletionInput input, CancellationToken ct)
    {
        var ids = input.Ids.Distinct().Order().ToArray();
        var selected = ids.ToHashSet();
        if (input.ComparisonGroups is { } groups && !await StillInReviewedGroups(groups, selected, ct))
            return new("", [], SelectionChanged: true);
        var rows = await db.ResourcesV2.AsNoTracking().Where(r => ids.Contains(r.Id))
            .Select(r => new Row(r.Id, r.Path, r.IsFile)).ToDictionaryAsync(r => r.Id, ct);
        var locked = moves.GetLockedResourceIds();
        var lockedPaths = moves.GetLockedPaths();
        if (lockedPaths.Length != 0)
            foreach (var row in rows.Values)
                if (row.Path != null && lockedPaths.Any(p => ResourceDeletionPaths.Within(row.Path, p) || ResourceDeletionPaths.Within(p, row.Path)))
                    locked.Add(row.Id);
        var records = ids.Select(id => rows.TryGetValue(id, out var row)
            ? new ResourceDeletionReviewItem(id, row.Path, locked.Contains(id) ? "locked" : "record")
            : new ResourceDeletionReviewItem(id, null, "absent")).ToList();
        var recordRevision = Revision(false, input.ComparisonGroups, records);
        // This separately named protocol binds the on-screen paths and recorded file/directory types.
        // Older clients' tokens for removing records alone can never authorize removal of files.
        var direct = DirectPrefix + Hash(new { input.ComparisonGroups, records, fileTypes = ids.Select(id => rows.GetValueOrDefault(id)?.IsFile) });
        if (!input.DeleteFiles) return new(recordRevision, records, DirectFileRevision: direct);

        var items = records.ToList();
        var candidates = records.Where(r => r.Action == "record" && !string.IsNullOrWhiteSpace(r.Path)).ToArray();
        if (candidates.Length > 0)
        {
            // Retained references are database paths. Reading physical objects from unrelated drives here can stall a library on NAS.
            var protectedPaths = new ResourceDeletionPaths();
            protectedPaths.Add(services.GetService<AppService>()?.AppDataDirectory);
            await foreach (var path in db.ResourcesV2.AsNoTracking()
                .Where(r => !ids.Contains(r.Id) && r.Path != null && r.Path != "").Select(r => r.Path!).Distinct().AsAsyncEnumerable().WithCancellation(ct))
                protectedPaths.Add(path);
            foreach (var row in rows.Values.Where(r => locked.Contains(r.Id))) protectedPaths.Add(row.Path);

            var named = candidates.Select(item => (Item: item, Path: ResourceDeletionPaths.DeletionName(item.Path!))).ToArray();
            var conflicts = named.Where(entry => entry.Path != null)
                .GroupBy(entry => entry.Path!, ResourceDeletionPaths.Comparer)
                .Where(group => group.Select(entry => rows[entry.Item.Id].IsFile).Distinct().Skip(1).Any())
                .Select(group => group.Key).ToHashSet(ResourceDeletionPaths.Comparer);
            var actions = new Dictionary<int, ResourceDeletionReviewItem>();
            foreach (var (item, path) in named)
            {
                if (path != null && !conflicts.Contains(path)) continue;
                actions[item.Id] = item with { Action = "keep", Reason = path == null ? "unsafe" : "conflictingTypes" };
                protectedPaths.Add(item.Path);
            }
            // Parents precede descendants even when stored paths use different separator spellings.
            foreach (var (item, path) in named.Where(entry => !actions.ContainsKey(entry.Item.Id)).OrderBy(entry => entry.Path!.Length))
            {
                var reason = protectedPaths.Protection(path!);
                actions[item.Id] = item with {
                    Action = reason == null ? (rows[item.Id].IsFile ? "file" : "directory") : "keep", Reason = reason
                };
                if (reason != null) protectedPaths.Add(path);
            }
            items = records.Select(r => actions.GetValueOrDefault(r.Id, r)).ToList();
        }
        return new(Revision(true, input.ComparisonGroups, items), items, RecordOnlyRevision: recordRevision, DirectFileRevision: direct);
    }

    // Preserve the existing record-only token format; older disk clients receive a mode-specific DB intent token.
    private static string Revision(bool deleteFiles, ResourceDeletionComparisonGroup[]? groups, List<ResourceDeletionReviewItem> items) =>
        Hash(new { DeleteFiles = deleteFiles, ComparisonGroups = groups, items, stamps = items.Select(_ => (string?)null) });

    private static string Hash<T>(T value) => Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));

    public Task<ResourceDeletionOutcome> ApplyAsync(ReviewedResourceDeletionInput input, CancellationToken ct) =>
        DeleteAsync(input, requireRevision: true, ct);

    // The original single-call bulk endpoint must refuse a protected selection as a whole.
    public Task<ResourceDeletionOutcome> DeleteBulkFilesAsync(int[] ids, CancellationToken ct) =>
        DeleteAsync(new() { Ids = ids, DeleteFiles = true }, requireRevision: false, ct);

    private async Task<ResourceDeletionOutcome> DeleteAsync(ReviewedResourceDeletionInput input, bool requireRevision, CancellationToken ct)
    {
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var review = await SelectAsync(input, ct);
        if (review.SelectionChanged) return new([], [], false, SelectionChanged: true);
        if (requireRevision)
        {
            var expected = input.DeleteFiles && input.Revision?.StartsWith(DirectPrefix, StringComparison.Ordinal) == true
                ? review.DirectFileRevision : review.Revision;
            if (string.IsNullOrEmpty(input.Revision) || input.Revision != expected) return new([], [], true);
        }
        var kept = review.Items.Where(i => i.Action == "keep").ToArray();
        var failures = review.Items.Where(i => i.Action == "locked")
            .ToDictionary(i => i.Id, i => new ResourceDeletionFailure(i.Id, "locked"));
        if (!requireRevision && (kept.Length > 0 || failures.Count > 0))
            return new([], failures.Keys.ToArray(), false, KeptFiles: kept, FailedItems: failures.Values.ToArray());

        var reservation = $"resource-delete-{Guid.NewGuid():N}";
        var affected = review.Items.Where(i => i.Action is not ("locked" or "absent")).ToList();
        if (!moves.TryReserve(reservation, affected.Select(i => i.Id), affected.Select(i => i.Path), out _))
            return new([], [], true);
        try
        {
            ct.ThrowIfCancellationRequested();
            var targets = review.Items.Where(i => i.Action is "file" or "directory").ToArray();
            // Coalesce only exact spellings: distinct names can coexist on a case-sensitive volume.
            var completed = new Dictionary<string, (bool Directory, ResourceDeletionFailure? Failure)>(StringComparer.Ordinal);
            var loggedNativeFailure = false;
            foreach (var item in targets.OrderBy(i => i.Path!.Length))
            {
                var path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(item.Path!));
                ResourceDeletionFailure? failure = null;
                if (completed.TryGetValue(path, out var previous)) failure = previous.Failure;
                else
                {
                    var parent = Path.GetDirectoryName(path);
                    while (parent != null && !(completed.TryGetValue(parent, out previous) && previous.Directory))
                        parent = Path.GetDirectoryName(parent);
                    if (parent != null) failure = previous.Failure;
                    else
                    {
                        try
                        {
                            ResourcePathDeletion.Delete(path, item.Action == "file", storage);
                        }
                        catch (Exception error) when (ResourceDeletionPaths.IsPathError(error) || error is Win32Exception)
                        {
                            failure = ResourceDeletionErrors.Describe(item.Id, error);
                        }
                        catch (Exception error) when (error is EntryPointNotFoundException or DllNotFoundException or BadImageFormatException)
                        {
                            // A missing native operation can be specific to directories. Keep this record and
                            // still commit the records for any other paths actually removed in the batch.
                            failure = ResourceDeletionErrors.Describe(item.Id, error);
                            if (!loggedNativeFailure)
                            {
                                services.GetService<ILogger<ReviewedResourceDeletion>>()?.LogError(error,
                                    "Native resource deletion is unavailable on .NET {Runtime} for resource {ResourceId}.", Environment.Version, item.Id);
                                loggedNativeFailure = true;
                            }
                        }
                    }
                    completed[path] = (item.Action == "directory", failure);
                }
                if (failure != null) failures[item.Id] = failure with { Id = item.Id };
            }

            // A client disconnect after a file removal must not interrupt the corresponding database cleanup.
            var deleted = review.Items.Select(i => i.Id).Except(failures.Keys).ToArray();
            await ResourceRecordCleanup.DeleteWithinTransaction(db, deleted, CancellationToken.None);
            await transaction.CommitAsync(CancellationToken.None);
            ResourceRecordCleanup.PublishCommitted(services, deleted);
            var failedItems = failures.Values.OrderBy(f => f.Id).ToArray();
            if (failedItems.Length != 0)
            {
                var logger = services.GetService<ILogger<ReviewedResourceDeletion>>();
                foreach (var group in failedItems.GroupBy(f => (f.Reason, f.Operation, f.NativeDomain, f.NativeCode)))
                    logger?.LogWarning(
                        "Resource deletion retained {Count} records. Reason {Reason}, operation {Operation}, native {Domain} {Code}; first resource {ResourceId}.",
                        group.Count(), group.Key.Reason, group.Key.Operation, group.Key.NativeDomain, group.Key.NativeCode, group.First().Id);
            }
            return new(deleted, failedItems.Select(f => f.Id).ToArray(), false, KeptFiles: kept.Length > 0 ? kept : null,
                FailedItems: failedItems.Length > 0 ? failedItems : null);
        }
        finally { moves.Release(reservation); }
    }
}

internal sealed class ResourceDeletionPaths
{
    internal static StringComparer Comparer => OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;
    private readonly SortedSet<string> paths = new(Comparer);
    private bool uncertain;

    internal static bool IsPathError(Exception e) => e is IOException or InvalidDataException or UnauthorizedAccessException or
        ArgumentException or NotSupportedException or System.Security.SecurityException;

    internal static bool Within(string path, string parent)
    {
        path = Path.TrimEndingDirectorySeparator(path.Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
        parent = Path.TrimEndingDirectorySeparator(parent.Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
        return Comparer.Equals(path, parent) || path.StartsWith(Path.EndsInDirectorySeparator(parent) ? parent : parent + Path.DirectorySeparatorChar,
            OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase);
    }

    internal void Add(string? path)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path)) return;
        try { paths.Add(Path.TrimEndingDirectorySeparator(Path.GetFullPath(path))); }
        catch (Exception e) when (IsPathError(e)) { uncertain = true; }
    }

    internal static string? DeletionName(string path)
    {
        if (!Path.IsPathFullyQualified(path) || path.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Contains("..")) return null;
        try
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            return Path.GetDirectoryName(full) == null ? null : full;
        }
        catch (Exception e) when (IsPathError(e)) { return null; }
    }

    internal string? Protection(string full)
    {
        if (uncertain) return "unsafe";
        for (var ancestor = full; ancestor != null; ancestor = Path.GetDirectoryName(ancestor))
            if (paths.Contains(ancestor)) return "shared";
        var prefix = full + Path.DirectorySeparatorChar;
        return paths.GetViewBetween(prefix, prefix + char.MaxValue).Min != null ? "shared" : null;
    }
}
