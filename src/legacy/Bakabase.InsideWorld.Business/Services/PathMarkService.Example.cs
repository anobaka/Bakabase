using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Services;

public partial class PathMarkService<TDbContext>
{
    private static PathMarkDbModel ExampleRule(int depth) => new()
    {
        Type = PathMarkType.Resource, Priority = 10,
        ConfigJson = JsonSerializer.Serialize(new
        {
            matchMode = PathMatchMode.Layer, layer = depth, fsTypeFilter = PathFilterFsType.Directory
        })
    };

    private async Task<(string Root, string Sample, int Layer, List<string> Matches, StringComparer Comparer)>
        ScanExample(string rootPath, string samplePath, CancellationToken ct)
    {
        storage.EnsurePathAllowed(rootPath);
        storage.EnsurePathAllowed(samplePath);
        var root = NormalizeTransferPath(rootPath);
        var sample = NormalizeTransferPath(samplePath);
        var relative = Path.GetRelativePath(root, sample);
        var comparer = IsWindowsPath(root) ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        if (Path.IsPathRooted(relative) || relative is "." or ".." ||
            relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            return (root, sample, 0, [], comparer);

        var layer = relative.Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries).Length;
        var matched = await PreviewResourcePaths(root, ExampleRule(layer).ConfigJson, ct);
        return (root, sample, layer, matched.Distinct(comparer).ToList(), comparer);
    }

    private static async Task<List<PathMarkDbModel>> ReadExampleMarks(TDbContext db, string root,
        IEnumerable<string> matched, StringComparer comparer, CancellationToken ct)
    {
        var paths = matched.Append(root).ToHashSet(comparer);
        var query = db.Set<PathMarkDbModel>().AsNoTracking();
        if (!IsWindowsPath(root)) query = query.Where(m => paths.Contains(m.Path));
        return (await query.ToListAsync(ct)).Where(m => paths.Contains(m.Path)).ToList();
    }

    // Ignore sync progress. A change to a visible definition, including deletion of a
    // previously skipped duplicate, requires the user to review the new targets.
    private static string ExampleRevision(IEnumerable<PathMarkDbModel> marks) =>
        Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(marks.Where(Active)
            .OrderBy(m => m.Id).Select(m => new {m.Id, m.Path, m.Type, m.Priority, m.ConfigJson, m.ExpiresInSeconds}))));

    public async Task<PathMarkExamplePreview> PreviewExample(string rootPath, string samplePath, CancellationToken ct)
    {
        var (root, sample, layer, matched, comparer) = await ScanExample(rootPath, samplePath, ct);
        var db = serviceProvider.GetRequiredService<TDbContext>();
        var rows = await ReadExampleMarks(db, root, matched, comparer, ct);
        var existing = rows.Where(Active).ToLookup(m => m.Path, comparer);
        var direct = ExampleRule(0);
        var rule = ExampleRule(layer);
        var sources = existing[sample].ToList();
        var matches = matched.Select(path => new PathMarkExampleMatch(path,
            existing[path].Any(m => SameMark(m, direct)),
            sources.Where(source => existing[path].Any(m => SameMark(m, source))).Select(m => m.Id).ToArray()));
        return new(matches.ToArray(), existing[root].Any(m => SameMark(m, rule)), ExampleRevision(rows));
    }

    public async Task<PathMarkExampleResult> ApplyExample(string rootPath, string samplePath,
        PathMarkExampleInputModel input, CancellationToken ct)
    {
        var stale = new PathMarkExampleResult(0, 0, true);
        if (input.MatchedPaths is not { Length: > 0 } || input.Sources == null ||
            (input.CreateLayerRule && input.Sources.Length != 0)) return stale;

        // Never trust submitted target paths or add newly appeared siblings not shown in the preview.
        var (root, sample, layer, matched, comparer) = await ScanExample(rootPath, samplePath, ct);
        if (!matched.Contains(sample, comparer) || !matched.ToHashSet(comparer).SetEquals(input.MatchedPaths))
            return stale;
        var copying = input.Sources.Length > 0;
        var targets = input.CreateLayerRule ? [root] : matched.Where(p => !copying || !comparer.Equals(p, sample)).ToArray();
        foreach (var target in targets) storage.EnsurePathAllowed(target);

        var db = serviceProvider.GetRequiredService<TDbContext>();
        var added = new List<PathMarkDbModel>();
        var types = copying ? input.Sources.Select(s => s.Type) : [PathMarkType.Resource];
        var result = await WithCreationLocks<PathMarkExampleResult>(types, async () =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var skipped = 0;
            var rows = await ReadExampleMarks(db, root, matched, comparer, ct);
            if (input.Revision != null && ExampleRevision(rows) != input.Revision) return stale;
            var existing = rows.ToLookup(m => m.Path, comparer);
            var sourceIds = input.Sources.Select(s => s.Id).ToHashSet();
            var sources = existing[sample].Where(m => Active(m) && sourceIds.Contains(m.Id)).ToList();
            if (sources.Count != input.Sources.Length) return stale;
            var snapshots = input.Sources.ToDictionary(s => s.Id);
            foreach (var source in sources)
            {
                var expected = snapshots[source.Id];
                if (!comparer.Equals(source.Path, sample) || source.Type != expected.Type ||
                    source.ConfigJson != expected.ConfigJson || source.Priority != expected.Priority ||
                    source.ExpiresInSeconds != expected.ExpiresInSeconds) return stale;
            }
            if (!copying) sources.Add(ExampleRule(input.CreateLayerRule ? layer : 0));

            var pending = new List<PathMarkDbModel?>();
            var now = DateTime.UtcNow;
            foreach (var path in targets)
            {
                ct.ThrowIfCancellationRequested();
                if (!Directory.Exists(path)) return stale;
                var atPath = existing[path].ToList();
                foreach (var source in sources)
                {
                    var identical = atPath.Where(m => SameMark(m, source)).ToList();
                    if (identical.Any(Active))
                    {
                        skipped++;
                        continue;
                    }

                    var mark = new PathMarkDbModel
                    {
                        Path = path, Type = source.Type, ConfigJson = source.ConfigJson, Priority = source.Priority,
                        ExpiresInSeconds = source.ExpiresInSeconds, CreatedAt = now, UpdatedAt = now,
                        SyncStatus = PathMarkSyncStatus.Pending
                    };
                    pending.Add(identical.FirstOrDefault());
                    added.Add(mark);
                    atPath.Add(mark);
                }
            }

            if (added.Count == 0) return new(0, skipped, false);
            for (var i = 0; i < added.Count; i++) await InsertOrRestore(db, added[i], pending[i], ct);
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            foreach (var mark in added) db.Entry(mark).State = EntityState.Detached;
            orm.ClearCache();
            return new(added.Count, skipped, false);
        }, ct);
        if (result.CreatedCount == 0) return result;
        await NotifyPathMarkStatusChangeBatch(added);
        await TriggerImmediateSyncIfEnabled(added.Select(m => m.Id).ToArray());
        return result;
    }
}
