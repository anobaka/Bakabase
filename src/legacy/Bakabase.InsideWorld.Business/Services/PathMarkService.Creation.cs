using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bakabase.InsideWorld.Business.Services;

public sealed class DuplicatePathMarkException() : InvalidOperationException("This path already has an identical mark.");

public partial class PathMarkService<TDbContext>
{
    // Compare the effective configuration, leaving the original JSON intact when saving or copying.
    private static JToken Definition(PathMarkType type, string json)
    {
        var token = JObject.Parse(json);
        object config = type switch
        {
            PathMarkType.Resource => token.ToObject<ResourceMarkConfig>()!,
            PathMarkType.MediaLibrary => token.ToObject<MediaLibraryMarkConfig>()!,
            PathMarkType.Property => token.ToObject<PropertyMarkConfig>()!,
            _ => token
        };
        if (config is ResourceMarkConfig resource)
        {
            resource.Extensions = resource.Extensions?.Count > 0
                ? resource.Extensions.Select(s => s?.ToLowerInvariant() ?? "").Distinct().Order(StringComparer.Ordinal).ToList() : null;
            resource.ExtensionGroupIds = resource.ExtensionGroupIds?.Count > 0
                ? resource.ExtensionGroupIds.Distinct().Order().ToList() : null;
        }
        if (config is MediaLibraryMarkConfig {ValueType: PropertyValueType.Fixed} library)
        {
            library.MediaLibraryIds = library.GetFixedMediaLibraryIds().Order().ToList();
            library.MediaLibraryId = null;
            library.ValueMatchMode = null;
            library.ValueBasePath = PathMarkValueBasePath.MarkPath;
            library.LayerToMediaLibrary = null;
            library.RegexToMediaLibrary = null;
        }
        if (config is PropertyMarkConfig {ValueType: PropertyValueType.Fixed} propertyConfig)
        {
            propertyConfig.ValueBasePath = PathMarkValueBasePath.MarkPath;
            propertyConfig.ValueMatchMode = null;
            propertyConfig.ValueLayer = null;
            propertyConfig.ValueRegex = null;
            propertyConfig.ValueRegexMatchesResourcePath = false;
        }
        var normalized = JObject.FromObject(config, JsonSerializer.Create());
        // Preserve extension fields that a newer client may have added.
        foreach (var property in token.Properties())
            if (!normalized.TryGetValue(property.Name, StringComparison.OrdinalIgnoreCase, out _))
                normalized.Add(property.Name, property.Value);
        if (normalized["MatchMode"]?.Value<int>() == (int)PathMatchMode.Regex) normalized.Remove("Layer");
        if (normalized["MatchMode"]?.Value<int>() == (int)PathMatchMode.Layer) normalized.Remove("Regex");
        return normalized;
    }

    private static bool SameDefinition(PathMarkType type, string left, string right)
    {
        if (left == right) return true;
        try { return JToken.DeepEquals(Definition(type, left), Definition(type, right)); }
        catch (Exception e) when (e is JsonException or FormatException or InvalidCastException) { return false; }
    }

    private static bool SameMark(PathMarkDbModel left, PathMarkDbModel right) =>
        left.Type == right.Type && left.Priority == right.Priority && left.ExpiresInSeconds == right.ExpiresInSeconds &&
        SameDefinition(left.Type, left.ConfigJson, right.ConfigJson);

    private static bool Active(PathMarkDbModel mark) =>
        !mark.IsDeleted && mark.SyncStatus != PathMarkSyncStatus.PendingDelete;

    // Serialize only with the destructive phase of resource sync. A long discovery pass can
    // still be superseded by restoring a pending mark before cleanup rechecks its snapshot.
    private async Task<TResult> WithCreationLocks<TResult>(IEnumerable<PathMarkType> types,
        Func<Task<TResult>> action, CancellationToken ct)
    {
        var requested = types.ToHashSet();
        SemaphoreSlim? resources = null, values = null;
        try
        {
            if (requested.Contains(PathMarkType.Resource))
            {
                await ResourceSyncService.ResourceCleanupGate.WaitAsync(ct);
                resources = ResourceSyncService.ResourceCleanupGate;
            }
            if (requested.Any(t => t != PathMarkType.Resource))
                values = await MediaLibraryMutationGate.Acquire(serviceProvider.GetRequiredService<GlobalCacheVault>());
            return await action();
        }
        finally
        {
            values?.Release();
            resources?.Release();
        }
    }

    // Reuse the original ID so effect ledgers stay attached. The version and state change
    // invalidate an earlier resource deletion snapshot, even if that scan is still running.
    private static async Task InsertOrRestore(TDbContext db, PathMarkDbModel model, PathMarkDbModel? pending,
        CancellationToken ct)
    {
        if (pending == null)
        {
            db.Set<PathMarkDbModel>().Add(model);
            return;
        }
        model.Id = pending.Id;
        model.CreatedAt = pending.CreatedAt;
        await db.Set<PathMarkDbModel>().Where(m => m.Id == pending.Id).ExecuteUpdateAsync(set => set
            .SetProperty(m => m.IsDeleted, false).SetProperty(m => m.DeletedAt, (DateTime?)null)
            .SetProperty(m => m.UpdatedAt, model.UpdatedAt).SetProperty(m => m.ConfigJson, model.ConfigJson)
            .SetProperty(m => m.Path, model.Path).SetProperty(m => m.SyncStatus, PathMarkSyncStatus.Pending)
            .SetProperty(m => m.SyncedAt, (DateTime?)null).SetProperty(m => m.SyncError, (string?)null), ct);
    }

    public async Task<PathMark> Add(PathMark mark)
    {
        await AddRange([mark]);
        await TriggerImmediateSyncIfEnabled(mark.Id);
        return mark;
    }

    public async Task<List<PathMark>> AddRange(List<PathMark> marks)
    {
        if (marks.Count == 0) return marks;
        foreach (var mark in marks)
        {
            storage.EnsurePathAllowed(mark.Path);
            PathMarkValueConfigValidator.Validate(mark.Type, mark.ConfigJson);
            mark.Path = NormalizeTransferPath(mark.Path);
            mark.CreatedAt = mark.UpdatedAt = DateTime.UtcNow;
            mark.SyncStatus = PathMarkSyncStatus.Pending;
            mark.IsDeleted = false;
            mark.DeletedAt = mark.SyncedAt = null;
            mark.SyncError = null;
        }

        var models = marks.Select(m => m.ToDbModel()).ToList();
        var restored = await WithCreationLocks(marks.Select(m => m.Type), async () =>
        {
            var db = serviceProvider.GetRequiredService<TDbContext>();
            await using var transaction = await db.Database.BeginTransactionAsync();
            var paths = models.Select(m => m.Path).Distinct().ToArray();
            var query = db.Set<PathMarkDbModel>().AsNoTracking();
            if (!paths.Any(IsWindowsPath)) query = query.Where(m => paths.Contains(m.Path));
            static string Key(string path) => IsWindowsPath(path) ? path.ToUpperInvariant() : path;
            var existing = (await query.ToListAsync()).GroupBy(m => Key(m.Path))
                .ToDictionary(g => g.Key, g => g.ToList());
            var plan = new List<(PathMarkDbModel Model, PathMarkDbModel? Pending)>();
            foreach (var model in models)
            {
                var key = Key(model.Path);
                if (!existing.TryGetValue(key, out var rows)) existing[key] = rows = [];
                var matches = rows.Where(m => SameMark(m, model)).ToList();
                if (matches.Any(Active)) throw new DuplicatePathMarkException();
                plan.Add((model, matches.FirstOrDefault()));
                rows.Add(model);
            }
            foreach (var (model, pending) in plan) await InsertOrRestore(db, model, pending, default);
            await db.SaveChangesAsync();
            await transaction.CommitAsync();
            foreach (var model in models) db.Entry(model).State = EntityState.Detached;
            orm.ClearCache();
            return plan.Where(pair => pair.Pending != null).Select(pair => pair.Model).ToList();
        }, default);

        for (var i = 0; i < marks.Count; i++)
        {
            marks[i].Id = models[i].Id;
            marks[i].CreatedAt = models[i].CreatedAt;
        }
        await NotifyPathMarkStatusChangeBatch(restored);
        return marks;
    }
}
