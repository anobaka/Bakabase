using System;
using System.Collections.Generic;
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

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>A confirmation covers these database rows, physical objects and protection decisions only.</summary>
public sealed class ReviewedResourceDeletion(BakabaseDbContext db, IUserStoragePolicy storage,
    ResourceMoveGuard moves, IServiceProvider services)
{
    private sealed record Row(int Id, string? Path, bool IsFile);
    private sealed record Plan(ResourceDeletionReview Review, Dictionary<string, ReviewedDeletionTree> Trees);

    public async Task<ResourceDeletionReview> PreviewAsync(ReviewedResourceDeletionInput input, CancellationToken ct)
    {
        var plan = await PlanAsync(input, ct);
        var review = plan.Review;
        if (!input.DeleteFiles || review.SelectionChanged) return review;

        // The checkbox changes only the action. The same snapshot already contains the paths and move locks.
        var records = review.Items.Select(item => item.Action is "absent" or "locked"
            ? item : item with { Action = "record", Reason = null }).ToList();
        return review with { RecordOnlyRevision = Revision(false, input.ComparisonGroups, records, plan.Trees) };
    }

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

    private async Task<Plan> PlanAsync(ReviewedResourceDeletionInput input, CancellationToken ct)
    {
        var ids = input.Ids.Distinct().Order().ToArray();
        var requested = ids.ToHashSet();
        if (input.ComparisonGroups is { } guards && !await StillInReviewedGroups(guards, requested, ct))
            return new(new("", [], SelectionChanged: true), new());
        var records = db.ResourcesV2.AsNoTracking();
        // Metadata-only confirmations never enumerate or stat user files.
        if (!input.DeleteFiles) records = records.Where(r => ids.Contains(r.Id));
        var rows = await records.Select(r => new Row(r.Id, r.Path, r.IsFile)).ToListAsync(ct);
        var selected = rows.Where(r => requested.Contains(r.Id)).ToDictionary(r => r.Id);
        var locked = moves.GetLockedResourceIds();
        var lockedPaths = moves.GetLockedPaths();
        foreach (var row in rows.Where(r => r.Path != null && lockedPaths.Any(p =>
                     ReviewedDeletionPaths.Within(r.Path!, p) || ReviewedDeletionPaths.Within(p, r.Path!))))
            locked.Add(row.Id);
        var retained = new ReviewedDeletionPaths();
        if (input.DeleteFiles) retained.Add(services.GetService<AppService>()?.AppDataDirectory);
        if (input.DeleteFiles)
            foreach (var row in rows.Where(r => !requested.Contains(r.Id) || locked.Contains(r.Id)))
                retained.Add(row.Path);
        var items = new List<ResourceDeletionReviewItem>();
        var trees = new Dictionary<string, ReviewedDeletionTree>(StringComparer.Ordinal);
        foreach (var id in ids)
        {
            ct.ThrowIfCancellationRequested();
            if (!selected.TryGetValue(id, out var row))
            {
                items.Add(new(id, null, "absent"));
                continue;
            }
            string action = "record";
            string? reason = null;
            if (locked.Contains(id)) action = "locked";
            else if (input.DeleteFiles && row.Path is { Length: > 0 } path)
            {
                if (retained.ProtectionReason(path) is { } protection) (action, reason) = ("keep", protection);
                else
                {
                    try
                    {
                        if (!trees.TryGetValue(path, out var tree))
                            trees[path] = tree = ReviewedDeletionTree.Capture(path, storage, ct);
                        if (tree.Nodes.Count == 0) action = "missing";
                        else if (tree.Nodes[0].Directory != row.IsFile) action = row.IsFile ? "file" : "directory";
                        else (action, reason) = ("keep", "typeChanged");
                    }
                    catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
                    {
                        (action, reason) = ("keep", error is ReviewedDeletionIdentityUnavailableException ? "identityUnavailable" : "unsafe");
                    }
                }
            }
            items.Add(new(id, row.Path, action, reason));
        }
        // A selected, unverified alias or a mismatched record may refer to another selected
        // path. Honor every promise to keep disk contents even when both rows were selected.
        foreach (var item in items.Where(i => i.Action == "keep")) retained.Add(item.Path);
        for (var i = 0; i < items.Count; i++)
            if (items[i].Action is "file" or "directory" && retained.ProtectionReason(items[i].Path!) is { } reason)
                items[i] = items[i] with { Action = "keep", Reason = reason };
        return new(new(Revision(input.DeleteFiles, input.ComparisonGroups, items, trees), items), trees);
    }

    // Keep the serialized property names and ordering stable for existing one-mode clients.
    private static string Revision(bool deleteFiles, ResourceDeletionComparisonGroup[]? groups,
        List<ResourceDeletionReviewItem> items, Dictionary<string, ReviewedDeletionTree> trees) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new
        {
            DeleteFiles = deleteFiles, ComparisonGroups = groups, items,
            stamps = items.Select(i => i.Action is "file" or "directory" ? trees[i.Path!].Stamp : null)
        })));

    public async Task<ResourceDeletionOutcome> ApplyAsync(ReviewedResourceDeletionInput input, CancellationToken ct)
    {
        // SQLite's immediate write transaction prevents concurrent changes to the set of retained records.
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var plan = await PlanAsync(input, ct);
        if (plan.Review.SelectionChanged) return new([], [], false, SelectionChanged: true);
        if (string.IsNullOrEmpty(input.Revision) || input.Revision != plan.Review.Revision)
            return new([], [], true);
        var items = plan.Review.Items;
        var targets = items.Where(i => i.Action is "file" or "directory")
            .Select(i => i.Path!).Distinct(StringComparer.Ordinal).OrderBy(p => p.Length).ToList();
        var roots = new List<string>();
        bool CoveredBy(string root, string path) =>
            plan.Trees[root].Nodes.Contains(plan.Trees[path].Nodes[0]);
        foreach (var target in targets)
            if (!roots.Any(p => CoveredBy(p, target))) roots.Add(target);

        var reservation = $"review-delete-{Guid.NewGuid():N}";
        var affected = items.Where(i => i.Action is not ("locked" or "absent")).ToList();
        if (!moves.TryReserve(reservation, affected.Select(i => i.Id),
                affected.Select(i => i.Path).Where(p => !string.IsNullOrWhiteSpace(p)), out _))
            return new([], [], true);
        try
        {
            ct.ThrowIfCancellationRequested();
            // After disk mutation starts, finish bookkeeping even if the HTTP client disconnects.
            var recoveryPaths = new List<string>();
            var failures = new HashSet<int>(items.Where(i => i.Action == "locked").Select(i => i.Id));
            foreach (var root in roots)
            {
                try { plan.Trees[root].Delete(storage); }
                catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
                {
                    if (error is ReviewedDeletionRecoveryException recovery) recoveryPaths.Add(recovery.RecoveryPath);
                    foreach (var item in items.Where(i => i.Action is "file" or "directory" &&
                                 CoveredBy(root, i.Path!))) failures.Add(item.Id);
                }
            }
            var deleted = items.Select(i => i.Id).Except(failures).ToArray();
            await ResourceRecordCleanup.DeleteWithinTransaction(db, deleted, CancellationToken.None);
            await transaction.CommitAsync(CancellationToken.None);
            ResourceRecordCleanup.PublishCommitted(services, deleted);
            return new(deleted, failures.Order().ToArray(), false, RecoveryPaths: recoveryPaths.ToArray());
        }
        finally { moves.Release(reservation); }
    }
}

/// <summary>Index both logical and resolved locations. A retained resource can own the target or live beneath it.</summary>
internal sealed class ReviewedDeletionPaths
{
    internal static StringComparer Comparer => OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;
    private readonly SortedSet<string> paths = new(Comparer);
    private readonly Dictionary<string, string> resolved = new(Comparer);
    private readonly HashSet<string> retainedObjects = [];
    private readonly HashSet<string> retainedAncestors = [];
    private readonly Dictionary<string,string?> identities = new(Comparer);
    private string? uncertainReason;

    private string? Identity(string path)
    {
        if (identities.TryGetValue(path, out var known)) return known;
        return identities[path] = File.Exists(path) || Directory.Exists(path) ? ReviewedDeletionNode.Read(path).Version : null;
    }

    internal static bool Within(string path, string parent)
    {
        path = Path.TrimEndingDirectorySeparator(path.Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
        parent = Path.TrimEndingDirectorySeparator(parent.Replace(Path.AltDirectorySeparatorChar, Path.DirectorySeparatorChar));
        return Comparer.Equals(path, parent) || path.StartsWith(Path.EndsInDirectorySeparator(parent) ? parent : parent + Path.DirectorySeparatorChar,
            OperatingSystem.IsLinux() ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase);
    }

    private string Resolve(string path)
    {
        if (resolved.TryGetValue(path, out var known)) return known;
        var parent = Path.GetDirectoryName(path);
        var location = parent == null ? path : Path.Combine(Resolve(parent), Path.GetFileName(path));
        var info = new FileInfo(location);
        if (info.LinkTarget != null) location = info.ResolveLinkTarget(true)?.FullName ?? throw new IOException();
        return resolved[path] = location;
    }

    internal void Add(string? path)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path)) return;
        try
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            paths.Add(full);
            var physical = Resolve(full);
            paths.Add(physical);
            if (Identity(physical) is { } direct) retainedObjects.Add(direct);
            for (var parent = Path.GetDirectoryName(physical); parent != null; parent = Path.GetDirectoryName(parent))
                if (Identity(parent) is { } ancestor) retainedAncestors.Add(ancestor);
        }
        catch (Exception e) when (ReviewedDeletionTree.IsPathError(e)) { uncertainReason ??= UnverifiedReason(e); }
    }

    private static string UnverifiedReason(Exception error) =>
        error is ReviewedDeletionIdentityUnavailableException ? "identityUnavailable" : "unsafe";

    internal string? ProtectionReason(string path)
    {
        if (uncertainReason != null) return uncertainReason;
        if (!Path.IsPathFullyQualified(path)) return null; // the tree capture rejects this as unsafe
        try
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            for (var ancestor = full; ancestor != null; ancestor = Path.GetDirectoryName(ancestor))
                if (paths.Contains(ancestor) || Identity(Resolve(ancestor)) is { } id && retainedObjects.Contains(id)) return "shared";
            if (Identity(Resolve(full)) is { } self && retainedAncestors.Contains(self)) return "shared";
            var prefix = full + Path.DirectorySeparatorChar;
            return paths.GetViewBetween(prefix, prefix + char.MaxValue).Min != null ? "shared" : null;
        }
        catch (Exception e) when (ReviewedDeletionTree.IsPathError(e)) { return UnverifiedReason(e); }
    }
}
