using Bakabase.Abstractions.Components.FileSystem;

namespace Bakabase.Modules.Acquisition.Renaming;

public sealed partial class ResourceNamingService
{
    public async Task<ResourceNamingRegroupResult> RegroupAsync(ResourceNamingRegroupInput input, CancellationToken ct)
    {
        await store.ApplyGate.WaitAsync(ct);
        var reservation = "resource-regroup-" + Guid.NewGuid().ToString("N");
        try
        {
            var plan = store.Get(input.PlanId);
            if (input.RootPath != plan.Root && (!Path.IsPathFullyQualified(input.RootPath) ||
                Path.TrimEndingDirectorySeparator(Path.GetFullPath(input.RootPath)) != plan.Root)) throw new ArgumentException("RN_PLAN");
            var root = _inventory.Root(plan.Root);
            if (input.GroupIds is not { Count: > 0 }) throw new ArgumentException("RN_REGROUP");
            var selected = new Dictionary<string, NamingGroup>(StringComparer.Ordinal);
            foreach (var id in input.GroupIds)
            {
                if (id == null || !plan.Groups.TryGetValue(id, out var group) || !group.View.CanRegroup ||
                    group.ManagedId != null || group.View.Status == "blocked" && group.View.Note != "RN_KEEP" ||
                    !selected.TryAdd(id, group))
                    throw new ArgumentException("RN_REGROUP");
            }

            var bound = await BindingsAsync(ct);
            var owners = selected.Values.SelectMany(g => g.Sources.Select(s => (s.Path, Group: g)))
                .ToDictionary(p => p.Path, p => p.Group, StringComparer.Ordinal);
            var targets = new HashSet<string>(StringComparer.Ordinal);
            foreach (var assignment in input.Assignments ?? [])
            {
                if (assignment == null || assignment.Source == null) throw new ArgumentException("RN_REGROUP");
                if (assignment.TargetName == null) continue;
                if (!ValidName(assignment.TargetName)) throw new ArgumentException("RN_NAME");
                targets.Add(assignment.TargetName);
            }
            var paths = owners.Keys.Concat(selected.Values.SelectMany(g => g.AuthorityPaths ?? [])).Concat(targets)
                .Select(p => Path.Combine(root, p)).Distinct().ToArray();
            if (!reservations.TryReserve(reservation, [], paths, out _)) throw new InvalidOperationException("RN_BUSY");
            var volume = StorageVolumes.Measure(root).VolumePath;
            foreach (var path in paths)
            {
                if (bound.Overlaps(path)) throw new InvalidOperationException("RN_MANAGED");
                storage.EnsureTreeMutationAllowed(path);
            }
            var visible = new Dictionary<string, NamingSource>(StringComparer.Ordinal);
            var existing = new HashSet<string>(StringComparer.Ordinal);
            foreach (var g in selected.Values)
            {
                if (g.ExistingTarget != null) existing.Add(g.ExistingTarget);
                foreach (var s in g.Sources.Where(s => s.Directory && !s.Path.Contains('/'))) existing.Add(s.Path);
            }
            foreach (var top in owners.Keys.Select(p => p.Split('/')[0]).Concat(existing).Distinct())
                if (_inventory.Capture(root, top, ct, visible) != plan.Entries[top]) throw new IOException("RN_STALE");

            var members = new List<ResourceNamingMember>();
            var bases = selected.Values.ToDictionary(g => g.View.Id, g => SourceBase(g.Sources));
            foreach (var file in visible.Values.Where(s => !s.Directory))
            {
                var owner = owners.GetValueOrDefault(file.Path) ?? Parents(file.Path).Select(p => owners.GetValueOrDefault(p))
                    .FirstOrDefault(g => g != null);
                if (owner == null) continue;
                if (StorageVolumes.Measure(Path.Combine(root, file.Path)).VolumePath != volume) throw new IOException("RN_VOLUME");
                var basePath = bases[owner.View.Id];
                var relative = owner.RelativePaths?.GetValueOrDefault(file.Path) ??
                    (basePath.Length == 0 ? file.Path : file.Path[(basePath.Length + 1)..]);
                members.Add(new(file.Path, owner.View.Id, relative));
            }
            members.Sort((a, b) => string.CompareOrdinal(a.Source, b.Source));
            if (input.Assignments == null) return new(members, null);
            if (members.Count == 0 || input.Assignments.Count != members.Count) throw new ArgumentException("RN_REGROUP");
            var assigned = new Dictionary<string, string?>(StringComparer.Ordinal);
            foreach (var a in input.Assignments)
                if (!assigned.TryAdd(a.Source, a.TargetName)) throw new ArgumentException("RN_REGROUP");
            if (members.Any(m => !assigned.ContainsKey(m.Source))) throw new ArgumentException("RN_REGROUP");

            var participating = members.Select(m => m.GroupId).ToHashSet(StringComparer.Ordinal);
            var next = plan.Groups.Where(p => !selected.ContainsKey(p.Key) || !participating.Contains(p.Key) &&
                !(p.Value.Sources is [{Directory: true} single] && targets.Contains(single.Path))).ToDictionary();
            var occupied = OccupiedNames(root);
            var used = next.Values.Select(g => g.View.SuggestedName).OfType<string>()
                .Select(ResourceNamingBindings.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
            foreach (var batch in members.GroupBy(m => assigned[m.Source], StringComparer.Ordinal))
            {
                var target = batch.Key;
                bool merge = target != null && existing.Contains(target);
                if (target != null)
                {
                    var key = ResourceNamingBindings.Key(target);
                    if (!used.Add(key) || occupied.Contains(key) && !merge || merge && !IsOnlyExistingDirectory(root, target))
                        throw new ArgumentException("RN_COLLISION");
                }
                var relative = batch.ToDictionary(m => m.Source, m => m.RelativePath, StringComparer.Ordinal);
                if (target != null) CheckDestinations(target, relative, merge ? visible.Values : []);
                var sources = batch.Select(m => visible[m.Source]).ToArray();
                var unchanged = merge && relative.All(p => p.Key == target + "/" + p.Value);
                var item = new ResourceNamingItem(Guid.NewGuid().ToString("N"), sources.Select(s => s.Path).ToArray(),
                    target, null, target == null ? "RN_KEEP" : "RN_MANUAL",
                    target == null ? "blocked" : unchanged ? "unchanged" : "review", CanRegroup: true);
                var authority = batch.Select(m => m.GroupId).Distinct().SelectMany(id =>
                    selected[id].AuthorityPaths ?? selected[id].Sources.Select(s => s.Path).ToArray()).Distinct().ToArray();
                next.Add(item.Id, new(item, sources, RelativePaths: relative, ExistingTarget: merge ? target : null, AuthorityPaths: authority));
            }
            var newPlanId = Guid.NewGuid().ToString("N");
            store.Save(newPlanId, new(root, next, plan.Entries));
            return new(members, new(newPlanId, root, next.Values.Select(g => g.View).OrderBy(i => i.Sources[0], StringComparer.Ordinal).ToArray()));
        }
        finally
        {
            reservations.Release(reservation);
            store.ApplyGate.Release();
        }
    }

    private static bool IsOnlyExistingDirectory(string root, string name)
    {
        var aliases = Directory.EnumerateFileSystemEntries(root).Select(Path.GetFileName).OfType<string>()
            .Where(n => string.Equals(ResourceNamingBindings.Key(n), ResourceNamingBindings.Key(name), StringComparison.OrdinalIgnoreCase));
        return aliases.SequenceEqual([name]) && Directory.Exists(Path.Combine(root, name));
    }

    // Every sender is a real captured file; the caller selects only its containing work.
    // Include case and Unicode aliases, and both file-directory and file-file collisions.
    private static void CheckDestinations(string target, IReadOnlyDictionary<string, string> relative,
        IEnumerable<NamingSource> occupied)
    {
        var files = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var directories = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var present = occupied.Where(s => s.Path.StartsWith(target + "/", StringComparison.Ordinal))
            .ToLookup(s => ResourceNamingBindings.Key(s.Path), StringComparer.OrdinalIgnoreCase);
        foreach (var (source, suffix) in relative)
        {
            var dest = target + "/" + suffix;
            var key = ResourceNamingBindings.Key(dest);
            if (!files.Add(key) || directories.ContainsKey(key) || present[key].Any(s => s.Directory || s.Path != source))
                throw new ArgumentException("RN_DESTINATION");
            foreach (var parent in Parents(dest))
            {
                var pk = ResourceNamingBindings.Key(parent);
                if (files.Contains(pk) || directories.TryGetValue(pk, out var other) && other != parent ||
                    present[pk].Any(s => !s.Directory || s.Path != parent)) throw new ArgumentException("RN_DESTINATION");
                directories[pk] = parent;
            }
        }
    }
}
