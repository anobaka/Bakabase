using Bakabase.Abstractions.Components.FileSystem;

namespace Bakabase.Modules.Acquisition.Renaming;

public sealed partial class ResourceNamingService
{
    private sealed record Change(NamingGroup Group, string Target, string? Stage, IReadOnlyList<NamingMove> Moves);

    public async Task<ResourceNamingResult> ApplyAsync(ResourceNamingApplyInput input, CancellationToken ct)
    {
        await store.ApplyGate.WaitAsync(ct);
        var reservation = "resource-naming-" + Guid.NewGuid().ToString("N");
        try
        {
            var root = _inventory.Root(input.RootPath);
            var plan = store.Get(input.PlanId);
            if (root != plan.Root) throw new ArgumentException("RN_PLAN");
            if (input.Items == null || input.Items.Count == 0) throw new ArgumentException("RN_SELECTION");
            var ids = new HashSet<string>();
            var names = OccupiedNames(root);
            var selectedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var changes = new List<Change>();
            foreach (var selection in input.Items)
            {
                if (selection == null || selection.Id == null || !ids.Add(selection.Id) ||
                    !plan.Groups.TryGetValue(selection.Id, out var group) || group.View.Status is "blocked")
                    throw new ArgumentException("RN_SELECTION");
                if (!ValidName(selection.TargetName)) throw new ArgumentException("RN_NAME");
                if (group.Sources is [{Directory: true} single] && single.Path.Normalize() == selection.TargetName.Normalize())
                    throw new ArgumentException("RN_UNCHANGED");
                var key = ResourceNamingBindings.Key(selection.TargetName);
                if (!selectedNames.Add(key) || (group.ExistingTarget == selection.TargetName
                    ? !IsOnlyExistingDirectory(root, selection.TargetName) : names.Contains(key))) throw new ArgumentException("RN_COLLISION");
                var change = Prepare(group, selection.TargetName);
                if (change.Moves.Count == 0) throw new ArgumentException("RN_UNCHANGED");
                changes.Add(change);
            }

            var affected = changes.Where(c => c.Group.ManagedId == null).SelectMany(c => c.Group.Sources.Select(s => s.Path)
                .Concat(c.Group.AuthorityPaths ?? []).Append(c.Target)).Distinct().Select(p => Path.Combine(root, p)).ToArray();
            if (!reservations.TryReserve(reservation, [], affected, out _)) throw new InvalidOperationException("RN_BUSY");
            var bound = await BindingsAsync(ct);
            if (affected.Any(bound.Overlaps) || changes.Any(c => bound.Overlaps(Path.Combine(root, c.Target)) ||
                c.Group.ManagedId != bound.SingleDirectory(root, c.Group.Sources)))
                throw new InvalidOperationException("RN_MANAGED");

            var volume = StorageVolumes.Measure(root).VolumePath;
            foreach (var source in changes.SelectMany(c => c.Group.Sources))
            {
                var full = Path.Combine(root, source.Path);
                storage.EnsureTreeMutationAllowed(full);
                ResourceNamingInventory.RejectLinks(full);
                if (StorageVolumes.Measure(full).VolumePath != volume) throw new IOException("RN_VOLUME");
            }
            foreach (var change in changes)
                storage.EnsurePathAllowed(Path.Combine(root, change.Target));
            var topEntries = changes.SelectMany(c => c.Group.Sources).Select(s => s.Path.Split('/')[0])
                .Concat(changes.Where(c => c.Target == c.Group.ExistingTarget).Select(c => c.Target)).Distinct();
            foreach (var entry in topEntries)
                if (_inventory.Capture(root, entry, ct) != plan.Entries[entry]) throw new IOException("RN_STALE");

            // From this point each group is finalized or rolled back before observing another
            // cancellation. A client disconnect must not strand half of a season in staging.
            ct.ThrowIfCancellationRequested();
            store.Forget(input.PlanId);
            var results = new List<ResourceNamingOutcome>();
            foreach (var change in changes)
            {
                var groupId = change.Group.View.Id;
                try
                {
                    if (ct.IsCancellationRequested)
                    {
                        results.Add(new(groupId, false, "RN_CANCELLED"));
                        continue;
                    }
                    foreach (var source in change.Group.Sources)
                    {
                        ResourceNamingInventory.RejectLinks(Path.Combine(root, source.Path));
                        if (_inventory.Capture(root, source.Path, CancellationToken.None) != source)
                            throw new IOException("RN_STALE");
                    }
                    if (change.Group.RelativePaths != null)
                    {
                        var current = await BindingsAsync(ct);
                        if (change.Group.Sources.Select(s => s.Path).Concat(change.Group.AuthorityPaths ?? [])
                            .Any(p => current.Overlaps(Path.Combine(root, p))) ||
                            current.Overlaps(Path.Combine(root, change.Target))) throw new InvalidOperationException("RN_MANAGED");
                    }
                    if (change.Group.ManagedId is { } resourceId)
                    {
                        var batchId = await library.QueueRenameAsync(resourceId, Path.Combine(root, change.Moves[0].From),
                            root, change.Target, $"resource-naming-{input.PlanId}-{groupId}");
                        results.Add(new(groupId, true, "RN_QUEUED", batchId));
                        continue;
                    }
                    store.Record(input.PlanId, root, groupId, change.Target, change.Moves);
                    Execute(root, change);
                    results.Add(new(groupId, true, null));
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or InvalidOperationException)
                {
                    results.Add(new(groupId, false, ex.Message));
                }
            }
            // Only ancestors emptied by a successful split are eligible. Directory.Delete(false)
            // also preserves unclaimed sidecars, hidden metadata and files created concurrently.
            var completed = results.Where(r => r.Success && r.BatchId == null).Select(r => r.Id).ToHashSet();
            var parents = changes.Where(c => completed.Contains(c.Group.View.Id)).SelectMany(c => c.Group.Sources)
                .SelectMany(s => Parents(s.Path)).Distinct().OrderByDescending(p => p.Length);
            foreach (var parent in parents)
            {
                var path = Path.Combine(root, parent);
                try
                {
                    ResourceNamingInventory.RejectLinks(path);
                    storage.EnsureTreeMutationAllowed(path);
                    if (!bound.Overlaps(path) && !selectedNames.Contains(ResourceNamingBindings.Key(parent))) Directory.Delete(path, false);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
            }
            return new(results);
        }
        finally
        {
            reservations.Release(reservation);
            store.ApplyGate.Release();
        }
    }

    private static Change Prepare(NamingGroup group, string target)
    {
        if (group.RelativePaths is { } relative)
        {
            var append = group.ExistingTarget == target;
            var stageName = append ? null : ".bakabase-renaming-" + Guid.NewGuid().ToString("N");
            var memberMoves = group.Sources.Select(s => new NamingMove(s.Path, target + "/" + relative[s.Path],
                stageName == null ? null : stageName + "/" + relative[s.Path], false)).Where(m => m.From != m.To).ToArray();
            return new(group, target, stageName, memberMoves);
        }
        if (group.Sources is [{ Directory: true } single])
            return new(group, target, null, [new(single.Path, target, null, true)]);
        var stage = ".bakabase-renaming-" + Guid.NewGuid().ToString("N");
        var common = SourceBase(group.Sources);
        var offset = common.Length == 0 ? 0 : common.Length + 1;
        var moves = group.Sources.Select(s =>
        {
            var relative = s.Path[offset..];
            return new NamingMove(s.Path, target + "/" + relative, stage + "/" + relative, s.Directory);
        }).ToArray();
        return new(group, target, stage, moves);
    }

    private static string SourceBase(IReadOnlyList<NamingSource> sources)
    {
        if (sources is [{Directory: true} single]) return single.Path;
        var common = Parent(sources[0].Path);
        while (common.Length > 0 && sources.Any(s => !s.Path.StartsWith(common + "/", StringComparison.Ordinal)))
            common = Parent(common);
        return common;
    }

    private static void Execute(string root, Change change)
    {
        ResourceNamingInventory.RejectLinks(root);
        var target = Path.Combine(root, change.Target);
        if (change.Target == change.Group.ExistingTarget)
        {
            AppendToExistingDirectory(root, change);
            return;
        }
        if (OccupiedNames(root).Contains(ResourceNamingBindings.Key(change.Target))) throw new IOException("RN_COLLISION");
        if (change.Stage == null)
        {
            Directory.Move(Path.Combine(root, change.Moves[0].From), target);
            return;
        }

        var stage = Path.Combine(root, change.Stage);
        var moved = new Stack<NamingMove>();
        var created = new HashSet<string> {stage};
        if (Path.Exists(stage)) throw new IOException("RN_COLLISION");
        Directory.CreateDirectory(stage);
        try
        {
            foreach (var move in change.Moves)
            {
                var from = Path.Combine(root, move.From);
                var staged = Path.Combine(root, move.Staged!);
                ResourceNamingInventory.RejectLinks(from);
                ResourceNamingInventory.RejectLinks(staged);
                var parent = Path.GetDirectoryName(staged)!;
                for (var dir = parent; dir != stage; dir = Path.GetDirectoryName(dir)!) created.Add(dir);
                Directory.CreateDirectory(parent);
                Move(move.Directory, from, staged);
                moved.Push(move);
            }
            Directory.Move(stage, target);
        }
        catch
        {
            // Never overwrite a new file at its former name. If rollback cannot finish,
            // keep all remaining bytes in staging with the write-ahead path mapping.
            try
            {
                foreach (var move in moved)
                {
                    var staged = Path.Combine(root, move.Staged!);
                    var original = Path.Combine(root, move.From);
                    ResourceNamingInventory.RejectLinks(staged);
                    ResourceNamingInventory.RejectLinks(original);
                    Move(move.Directory, staged, original);
                }
                foreach (var dir in created.OrderByDescending(d => d.Length))
                    if (Directory.Exists(dir)) Directory.Delete(dir, false);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            { throw new IOException("RN_RECOVERY", ex); }
            throw;
        }
    }

    private static void AppendToExistingDirectory(string root, Change change)
    {
        if (!IsOnlyExistingDirectory(root, change.Target)) throw new IOException("RN_COLLISION");
        var target = Path.Combine(root, change.Target);
        ResourceNamingInventory.RejectLinks(target);
        var moved = new Stack<NamingMove>();
        var created = new List<string>();
        try
        {
            foreach (var move in change.Moves)
            {
                var from = Path.Combine(root, move.From);
                var to = Path.Combine(root, move.To);
                ResourceNamingInventory.RejectLinks(from);
                ResourceNamingInventory.RejectLinks(to);
                var parent = Path.GetDirectoryName(to)!;
                var missing = new Stack<string>();
                while (!Directory.Exists(parent))
                {
                    missing.Push(parent);
                    parent = Path.GetDirectoryName(parent) ?? throw new IOException("RN_DESTINATION");
                }
                if (StorageVolumes.Measure(parent).VolumePath != StorageVolumes.Measure(root).VolumePath)
                    throw new IOException("RN_VOLUME");
                foreach (var dir in missing)
                {
                    if (OccupiedNames(Path.GetDirectoryName(dir)!).Contains(ResourceNamingBindings.Key(Path.GetFileName(dir))))
                        throw new IOException("RN_DESTINATION");
                    Directory.CreateDirectory(dir);
                    created.Add(dir);
                }
                if (OccupiedNames(Path.GetDirectoryName(to)!).Contains(ResourceNamingBindings.Key(Path.GetFileName(to))))
                    throw new IOException("RN_DESTINATION");
                File.Move(from, to, overwrite: false);
                moved.Push(move);
            }
        }
        catch
        {
            try
            {
                foreach (var move in moved)
                {
                    var from = Path.Combine(root, move.To);
                    var to = Path.Combine(root, move.From);
                    ResourceNamingInventory.RejectLinks(from);
                    ResourceNamingInventory.RejectLinks(to);
                    File.Move(from, to, overwrite: false);
                }
                foreach (var dir in created.AsEnumerable().Reverse()) Directory.Delete(dir, false);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { throw new IOException("RN_RECOVERY", ex); }
            throw;
        }
    }

    private static void Move(bool directory, string from, string to)
    {
        if (directory) Directory.Move(from, to);
        else File.Move(from, to, overwrite: false);
    }
}
