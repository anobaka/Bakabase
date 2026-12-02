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
    private sealed record DatabaseSnapshot(List<Row> Rows, HashSet<int> Locked, string? AppDataRoot);
    private sealed record Plan(ResourceDeletionReview Review, Dictionary<string, ReviewedDeletionTree> Trees, DatabaseSnapshot? Database = null);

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

    private async Task<DatabaseSnapshot> ReadSnapshot(int[] ids, bool disk, CancellationToken ct)
    {
        var records = db.ResourcesV2.AsNoTracking();
        records = disk ? records.Where(r => ids.Contains(r.Id) || (r.Path != null && r.Path != ""))
            : records.Where(r => ids.Contains(r.Id));
        var rows = await records.OrderBy(r => r.Id).Select(r => new Row(r.Id, r.Path, r.IsFile)).ToListAsync(ct);
        var requested = ids.ToHashSet();
        var locked = moves.GetLockedResourceIds();
        locked.IntersectWith(requested);
        var lockedPaths = moves.GetLockedPaths();
        if (lockedPaths.Length != 0)
            foreach (var row in rows.Where(r => requested.Contains(r.Id) && r.Path != null))
                if (lockedPaths.Any(p => ReviewedDeletionPaths.Within(row.Path!, p) || ReviewedDeletionPaths.Within(p, row.Path!)))
                    locked.Add(row.Id);
        return new(rows, locked, disk ? services.GetService<AppService>()?.AppDataDirectory : null);
    }

    private async Task<Plan> PlanAsync(ReviewedResourceDeletionInput input, CancellationToken ct)
    {
        var ids = input.Ids.Distinct().Order().ToArray();
        var requested = ids.ToHashSet();
        if (input.ComparisonGroups is { } guards && !await StillInReviewedGroups(guards, requested, ct))
            return new(new("", [], SelectionChanged: true), new());
        var snapshot = await ReadSnapshot(ids, input.DeleteFiles, ct);
        var selected = snapshot.Rows.Where(row => requested.Contains(row.Id)).ToDictionary(row => row.Id);
        var items = ids.Select(id => selected.TryGetValue(id, out var row)
            ? new ResourceDeletionReviewItem(id, row.Path, snapshot.Locked.Contains(id) ? "locked" : "record")
            : new ResourceDeletionReviewItem(id, null, "absent")).ToList();
        var trees = new Dictionary<string, ReviewedDeletionTree>(StringComparer.Ordinal);
        if (input.DeleteFiles && items.Any(i => i.Action == "record" && !string.IsNullOrEmpty(i.Path)))
        {
            var retained = new ReviewedDeletionPaths(ct);
            retained.Add(snapshot.AppDataRoot);
            foreach (var row in snapshot.Rows)
            {
                ct.ThrowIfCancellationRequested();
                if (!requested.Contains(row.Id) || snapshot.Locked.Contains(row.Id)) retained.Add(row.Path);
            }

            // Check the selected roots before inspecting any unrelated retained path or enumerating a tree.
            var roots = new Dictionary<string, ReviewedDeletionNode?>(StringComparer.Ordinal);
            for (var i = 0; i < items.Count; i++)
            {
                ct.ThrowIfCancellationRequested();
                var item = items[i];
                if (item.Action != "record" || item.Path is not {Length: > 0} path) continue;
                try
                {
                    if (retained.KnownProtection(path) is { } reason)
                        items[i] = item with { Action = "keep", Reason = reason };
                    else
                    {
                        if (!roots.TryGetValue(path, out var root))
                            roots[path] = root = ReviewedDeletionTree.InspectRoot(path, storage, ct);
                        items[i] = root == null ? item with {Action = "missing"} :
                            root.Directory == selected[item.Id].IsFile ? item with {Action = "keep", Reason = "typeChanged"} :
                            item with {Action = root.Directory ? "directory" : "file"};
                    }
                }
                catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
                {
                    items[i] = item with { Action = "keep", Reason = ReviewedDeletionPaths.UnverifiedReason(error) };
                }
                if (items[i].Action == "keep") retained.Add(path);
            }

            // A selected unverified child also protects its parent and siblings nested beneath a protected folder.
            // Only prospective disk targets need physical alias proof and a contents inventory.
            bool addedProtection;
            do
            {
                addedProtection = false;
                for (var i = 0; i < items.Count; i++)
                {
                    ct.ThrowIfCancellationRequested();
                    var item = items[i];
                    if (item.Action is not ("file" or "directory")) continue;
                    var path = item.Path!;
                    var reason = retained.ProtectionReason(path);
                    if (reason == null)
                    {
                        try
                        {
                            if (!trees.TryGetValue(path, out var tree))
                                trees[path] = tree = ReviewedDeletionTree.Capture(roots[path]!, storage, ct);
                            if (!retained.IncludesSharedEntry(tree)) continue;
                            reason = "shared";
                        }
                        catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
                        { reason = ReviewedDeletionPaths.UnverifiedReason(error); }
                    }
                    items[i] = item with { Action = "keep", Reason = reason };
                    retained.Add(path);
                    addedProtection = true;
                }
            } while (addedProtection);
        }
        return new(new(Revision(input.DeleteFiles, input.ComparisonGroups, items, trees), items), trees, snapshot);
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
        // Prepare the physical evidence without blocking writers on slow storage. The final write transaction
        // compares the complete ownership snapshot before using it. The trees also recheck disk identity at removal.
        var diskPlan = input.DeleteFiles ? await PlanAsync(input, ct) : null;
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var plan = diskPlan ?? await PlanAsync(input, ct);
        if (plan.Review.SelectionChanged) return new([], [], false, SelectionChanged: true);
        if (string.IsNullOrEmpty(input.Revision) || input.Revision != plan.Review.Revision)
            return new([], [], true);
        if (diskPlan != null)
        {
            var ids = input.Ids.Distinct().ToArray();
            if (input.ComparisonGroups is { } groups && !await StillInReviewedGroups(groups, ids.ToHashSet(), ct))
                return new([], [], false, SelectionChanged: true);
            var current = await ReadSnapshot(ids, true, ct);
            var approved = diskPlan.Database!;
            if (current.AppDataRoot != approved.AppDataRoot || !current.Rows.SequenceEqual(approved.Rows) || !current.Locked.SetEquals(approved.Locked))
                return new([], [], true);
        }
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
internal sealed class ReviewedDeletionPaths(CancellationToken ct, Func<string, ReviewedDeletionNode?>? readEntry = null)
{
    internal static StringComparer Comparer => OperatingSystem.IsLinux() ? StringComparer.Ordinal : StringComparer.OrdinalIgnoreCase;
    private readonly SortedSet<string> paths = new(Comparer);
    private readonly Queue<string> pending = new();
    // Physical lookups must preserve case on case-sensitive APFS volumes and Windows directories.
    private readonly HashSet<string> scheduled = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> resolved = new(StringComparer.Ordinal);
    private readonly HashSet<string> retainedObjects = [];
    private readonly HashSet<string> retainedAncestors = [];
    private readonly HashSet<string> indexedParents = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string?> identities = new(StringComparer.Ordinal);
    private readonly Func<string, ReviewedDeletionNode?> read = readEntry ?? ReviewedDeletionNode.TryRead;
    private string? uncertainReason;

    private string? Identity(string path)
    {
        ct.ThrowIfCancellationRequested();
        if (identities.TryGetValue(path, out var known)) return known;
        return identities[path] = read(path)?.Version;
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
        ct.ThrowIfCancellationRequested();
        if (resolved.TryGetValue(path, out var known)) return known;
        var parent = Path.GetDirectoryName(path);
        var physicalParent = parent == null ? null : Resolve(parent);
        var location = physicalParent == null ? path : Path.Combine(physicalParent, Path.GetFileName(path));
        // If a parent is absent, its descendants cannot be additional disk aliases in this pass.
        if (physicalParent != null && Identity(physicalParent) == null) identities[location] = null;
        else
        {
            try { _ = Identity(location); }
            catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
            {
                // The no-follow identity reader rejects links. Resolve them explicitly; never treat other errors as absence.
                var info = new FileInfo(location);
                if (info.LinkTarget == null) throw;
                location = info.ResolveLinkTarget(true)?.FullName ?? throw new IOException();
            }
        }
        return resolved[path] = location;
    }

    // Index the names of all retained records without opening any of them.
    internal void Add(string? path)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path)) return;
        try
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            paths.Add(full);
            if (scheduled.Add(full)) pending.Enqueue(full);
        }
        catch (Exception error) when (ReviewedDeletionTree.IsPathError(error)) { uncertainReason ??= UnverifiedReason(error); }
    }

    internal static string UnverifiedReason(Exception error) =>
        error is ReviewedDeletionIdentityUnavailableException ? "identityUnavailable" : "unsafe";

    internal string? KnownProtection(string path)
    {
        if (uncertainReason != null) return uncertainReason;
        if (!Path.IsPathFullyQualified(path)) return null;
        try
        {
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            for (var ancestor = full; ancestor != null; ancestor = Path.GetDirectoryName(ancestor))
                if (paths.Contains(ancestor)) return "shared";
            var prefix = Path.EndsInDirectorySeparator(full) ? full : full + Path.DirectorySeparatorChar;
            return paths.GetViewBetween(prefix, prefix + char.MaxValue).Min != null ? "shared" : null;
        }
        catch (Exception error) when (ReviewedDeletionTree.IsPathError(error)) { return UnverifiedReason(error); }
    }

    // A retained record can point to a hard link of a file inside the selected directory.
    internal bool IncludesSharedEntry(ReviewedDeletionTree tree)
    {
        foreach (var node in tree.Nodes)
        {
            ct.ThrowIfCancellationRequested();
            if (retainedObjects.Contains(node.Version) || (node.Directory && retainedAncestors.Contains(node.Version))) return true;
        }
        return false;
    }

    internal string? ProtectionReason(string path)
    {
        if (KnownProtection(path) is { } reason) return reason;
        try
        {
            var target = Resolve(Path.TrimEndingDirectorySeparator(Path.GetFullPath(path)));
            var ownId = Identity(target);
            var ancestorIds = new HashSet<string>();
            for (var ancestor = target; ancestor != null; ancestor = Path.GetDirectoryName(ancestor))
                if (Identity(ancestor) is { } id) ancestorIds.Add(id);

            // Stop as soon as an alias proves that the target must stay. Other candidates reuse
            // the facts already gathered and continue the same queue only if they still need proof.
            while (!ancestorIds.Overlaps(retainedObjects) && (ownId == null || !retainedAncestors.Contains(ownId)))
            {
                if (!pending.TryDequeue(out var retained)) return null;
                var physical = Resolve(retained);
                paths.Add(physical);
                if (Identity(physical) is { } direct) retainedObjects.Add(direct);
                for (var parent = Path.GetDirectoryName(physical); parent != null && indexedParents.Add(parent); parent = Path.GetDirectoryName(parent))
                    if (Identity(parent) is { } id) retainedAncestors.Add(id);
                if (Within(target, physical) || Within(physical, target)) return "shared";
            }
            return "shared";
        }
        catch (Exception error) when (ReviewedDeletionTree.IsPathError(error))
        {
            // While collecting facts about a retained path, uncertainty applies to the remaining targets too.
            return uncertainReason ??= UnverifiedReason(error);
        }
    }
}
