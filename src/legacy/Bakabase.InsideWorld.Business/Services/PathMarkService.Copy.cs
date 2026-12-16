using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.Property.Abstractions.Services;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.InsideWorld.Business.Services;

public partial class PathMarkService<TDbContext>
{
    // Recompute all decisions in the write transaction. A client may have kept the preview open
    // while a second window changed either the original marks or the proposed destinations.
    public async Task<PathMarkCopyResult> CopyMarks(string targetRoot, PathMarkCopyInputModel input, CancellationToken ct)
    {
        if (input.Items is not { Length: > 0 }) return new([], "", true, 0);
        var root = NormalizeTransferPath(targetRoot);
        storage.EnsurePathAllowed(root);
        var comparer = IsWindowsPath(root) ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;
        var proposed = input.Items.Select(item => new PathMarkDbModel
        {
            Path = NormalizeTransferPath(item.TargetPath), Type = item.Type, ConfigJson = item.ConfigJson,
            Priority = item.Priority, ExpiresInSeconds = item.ExpiresInSeconds, SyncStatus = PathMarkSyncStatus.Pending
        }).ToArray();
        var db = serviceProvider.GetRequiredService<TDbContext>();
        var added = new List<PathMarkDbModel>();
        async Task<PathMarkCopyResult> Plan()
        {
            var types = input.Items.Select(x => x.Type).ToHashSet();
            var groups = types.Contains(PathMarkType.Resource)
                ? (await serviceProvider.GetRequiredService<IExtensionGroupService>().GetAll()).Select(g => g.Id).ToHashSet()
                : [];
            var properties = types.Contains(PathMarkType.Property)
                ? (await serviceProvider.GetRequiredService<IPropertyService>().GetProperties(PropertyPool.All))
                    .Select(p => (p.Pool, p.Id)).ToHashSet()
                : [];
            var libraries = types.Contains(PathMarkType.MediaLibrary)
                ? (await serviceProvider.GetRequiredService<IMediaLibraryV2Service>().GetAll()).Select(l => l.Id).ToHashSet()
                : [];
            var paths = proposed.Select(m => m.Path).ToHashSet(comparer);
            var ids = input.Items.Where(i => i.SourceId.HasValue).Select(i => i.SourceId!.Value).ToHashSet();
            var query = db.Set<PathMarkDbModel>().AsNoTracking();
            if (!IsWindowsPath(root)) query = query.Where(m => paths.Contains(m.Path) || ids.Contains(m.Id));
            var rows = (await query.ToListAsync(ct)).Where(m => paths.Contains(m.Path) || ids.Contains(m.Id)).ToList();
            var byId = rows.ToDictionary(x => x.Id);
            var atPath = rows.GroupBy(r => r.Path, comparer).ToDictionary(g => g.Key, g => g.ToList(), comparer);
            var statuses = new PathMarkCopyRow[proposed.Length];
            var plan = new List<(PathMarkDbModel Mark, PathMarkDbModel? Restore)>();
            var now = DateTime.UtcNow;
            for (var i = 0; i < proposed.Length; i++)
            {
                ct.ThrowIfCancellationRequested();
                var item = input.Items[i];
                var candidate = proposed[i];
                if (!ValidCopyTarget(root, candidate.Path) ||
                    !ValidDefinition(candidate, groups, properties, libraries))
                {
                    statuses[i] = new("invalid");
                    continue;
                }
                if (item.SourceId.HasValue || item.SourcePath != null)
                {
                    if (item.SourceId is not { } id || !byId.TryGetValue(id, out var source) || !Active(source) ||
                        item.SourcePath == null || !SameTransferPath(source.Path, item.SourcePath) ||
                        source.ConfigJson != candidate.ConfigJson || !SameMark(source, candidate))
                    {
                        statuses[i] = new("changed");
                        continue;
                    }
                    storage.EnsurePathAllowed(source.Path);
                    if (!Directory.Exists(source.Path))
                    {
                        statuses[i] = new("invalid");
                        continue;
                    }
                }
                storage.EnsurePathAllowed(candidate.Path);
                if (!Directory.Exists(candidate.Path))
                {
                    statuses[i] = new("missing");
                    continue;
                }
                if (!atPath.TryGetValue(candidate.Path, out var peers)) atPath[candidate.Path] = peers = [];
                var same = peers.Where(m => SameMark(m, candidate)).ToArray();
                if (same.Any(Active))
                {
                    statuses[i] = new("duplicate");
                    continue;
                }
                var property = PropertyTarget(candidate);
                var conflict = property != null && peers.Any(m => Active(m) && PropertyTarget(m) == property);
                statuses[i] = new(conflict ? "conflict" : "ready");
                candidate.CreatedAt = candidate.UpdatedAt = now;
                plan.Add((candidate, same.FirstOrDefault()));
                peers.Add(candidate);
            }

            var revision = Convert.ToHexString(SHA256.HashData(System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(
                new {root, input.Items, statuses, current = ExampleRevision(rows)})));
            var stale = !input.PreviewOnly && input.Revision != revision;
            if (input.PreviewOnly || stale || statuses.Any(row => row.Status switch
                {
                    "ready" or "duplicate" => false,
                    "conflict" => !input.ConfirmConflicts,
                    _ => true
                })) return new(statuses, revision, stale, 0);

            foreach (var (mark, restore) in plan)
            {
                await InsertOrRestore(db, mark, restore, ct);
                added.Add(mark);
            }
            await db.SaveChangesAsync(ct);
            return new(statuses, revision, false, added.Count);
        }

        if (input.PreviewOnly) return await Plan();
        var result = await WithCreationLocks(input.Items.Select(m => m.Type), async () =>
        {
            await using var transaction = await db.Database.BeginTransactionAsync(ct);
            var reviewed = await Plan();
            if (added.Count == 0) return reviewed;
            await transaction.CommitAsync(ct);
            foreach (var mark in added) db.Entry(mark).State = EntityState.Detached;
            orm.ClearCache();
            return reviewed;
        }, ct);
        if (added.Count > 0)
        {
            await NotifyPathMarkStatusChangeBatch(added);
            await TriggerImmediateSyncIfEnabled(added.Select(m => m.Id).ToArray());
        }
        return result;
    }

    private static bool ValidCopyTarget(string root, string path)
    {
        if (!Path.IsPathFullyQualified(root) || !Path.IsPathFullyQualified(path)) return false;
        var relative = Path.GetRelativePath(root, path);
        if (Path.IsPathRooted(relative) || relative == ".." ||
            relative.StartsWith(".." + Path.DirectorySeparatorChar, StringComparison.Ordinal) ||
            path.Split('/').Any(part => part is ".." or ".")) return false;
        // Do not follow a link inside the selected tree to a different destination.
        for (var dir = new DirectoryInfo(path); dir != null && !SameTransferPath(NormalizeTransferPath(dir.FullName), root);
             dir = dir.Parent)
            if (dir.Exists && dir.Attributes.HasFlag(FileAttributes.ReparsePoint)) return false;
        return true;
    }

    private static (PropertyPool, int)? PropertyTarget(PathMarkDbModel m)
    {
        if (m.Type != PathMarkType.Property) return null;
        try
        {
            var p = JsonConvert.DeserializeObject<PropertyMarkConfig>(m.ConfigJson);
            return p == null ? null : (p.Pool, p.PropertyId);
        }
        catch (JsonException) { return null; }
    }

    private static bool ValidDefinition(PathMarkDbModel m, HashSet<int> groups,
        HashSet<(PropertyPool, int)> properties, HashSet<int> libraries)
    {
        static bool Selector(PathMatchMode mode, int? layer, string? pattern, PathMarkApplyScope scope)
        {
            if (!Enum.IsDefined(scope)) return false;
            if (mode == PathMatchMode.Layer) return layer.HasValue;
            if (mode != PathMatchMode.Regex || string.IsNullOrEmpty(pattern)) return false;
            _ = new Regex(pattern);
            return true;
        }

        try
        {
            PathMarkValueConfigValidator.Validate(m.Type, m.ConfigJson);
            switch (m.Type)
            {
                case PathMarkType.Resource:
                    var resource = JsonConvert.DeserializeObject<ResourceMarkConfig>(m.ConfigJson);
                    return resource != null && (resource.ExtensionGroupIds?.All(groups.Contains) ?? true) &&
                           Selector(resource.MatchMode, resource.Layer, resource.Regex, resource.ApplyScope);
                case PathMarkType.Property:
                    var property = JsonConvert.DeserializeObject<PropertyMarkConfig>(m.ConfigJson);
                    if (property == null || !properties.Contains((property.Pool, property.PropertyId)) ||
                        !Enum.IsDefined(property.ValueType)) return false;
                    var (mode, layer, pattern, scope) = property.GetEffectiveApplicability();
                    return Selector(mode, layer, pattern, scope);
                case PathMarkType.MediaLibrary:
                    var library = JsonConvert.DeserializeObject<MediaLibraryMarkConfig>(m.ConfigJson);
                    if (library == null || !Enum.IsDefined(library.ValueType)) return false;
                    var ids = library.GetFixedMediaLibraryIds();
                    return Selector(library.MatchMode, library.Layer, library.Regex, library.ApplyScope) &&
                           (library.ValueType != PropertyValueType.Fixed || ids.Count > 0 && ids.All(libraries.Contains));
                default:
                    return false;
            }
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException) { return false; }
    }
}
