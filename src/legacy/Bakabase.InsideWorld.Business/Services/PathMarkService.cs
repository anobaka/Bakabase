using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Linq.Expressions;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Gui;
using Bakabase.InsideWorld.Business.Components.Resolvers;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Property.Components;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.StandardValue.Abstractions.Services;
using Bakabase.Modules.StandardValue.Extensions;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Orm;
using Bootstrap.Components.Orm.Extensions;
using Bootstrap.Extensions;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using StackExchange.Profiling;

namespace Bakabase.InsideWorld.Business.Services;

public partial class PathMarkService<TDbContext>(
    FullMemoryCacheResourceService<TDbContext, PathMarkDbModel, int> orm,
    IServiceProvider serviceProvider,
    IBOptions<ResourceOptions> resourceOptions,
    IHubContext<WebGuiHub, IWebGuiClient> uiHub,
    IUserStoragePolicy storage
) : ScopedService(serviceProvider), IPathMarkService where TDbContext : DbContext
{
    private async Task NotifyPathMarkStatusChange(PathMarkDbModel dbModel)
    {
        var mark = dbModel.ToDomainModel();
        await uiHub.Clients.All.GetIncrementalData("PathMark", mark);
    }

    private async Task NotifyPathMarkStatusChangeBatch(IEnumerable<PathMarkDbModel> dbModels)
    {
        foreach (var dbModel in dbModels)
        {
            await NotifyPathMarkStatusChange(dbModel);
        }
    }

    private async Task TriggerImmediateSyncIfEnabled(int markId)
    {
        if (resourceOptions.Value.SynchronizationOptions?.SyncMarksImmediately != true) return;

        try
        {
            // Use IServiceProvider to avoid circular dependency
            var syncService = serviceProvider.GetService<IPathMarkSyncService>();
            if (syncService != null)
            {
                await syncService.EnqueueSync(markId);
            }
        }
        catch
        {
            // Ignore sync trigger errors
        }
    }

    public async Task<List<PathMark>> GetAll(Expression<Func<PathMarkDbModel, bool>>? filter = null, PathMarkAdditionalItem additionalItems = PathMarkAdditionalItem.None)
    {
        using (MiniProfiler.Current.Step("PathMarkService.GetAll"))
        {
            List<PathMarkDbModel> dbModels;
            using (MiniProfiler.Current.Step("ORM.GetAll"))
            {
                dbModels = filter != null
                    ? await orm.GetAll(filter)
                    : await orm.GetAll();
            }

            List<PathMark> marks;
            using (MiniProfiler.Current.Step($"ToDomainModel ({dbModels.Count} marks)"))
            {
                marks = dbModels.Select(d => d.ToDomainModel()).ToList();
            }

            // Populate additional items if requested
            if (additionalItems != PathMarkAdditionalItem.None)
            {
                await PopulateAdditionalItems(marks, additionalItems);
            }

            return marks;
        }
    }

    private async Task PopulateAdditionalItems(List<PathMark> marks, PathMarkAdditionalItem additionalItems)
    {
        using (MiniProfiler.Current.Step($"PopulateAdditionalItems ({marks.Count} marks)"))
        {
            // Cache parsed configs to avoid double JSON deserialization
            var propertyConfigs = new Dictionary<int, PropertyMarkConfig>();
            var mediaLibraryConfigs = new Dictionary<int, MediaLibraryMarkConfig>();
            var propertyKeys = new HashSet<(PropertyPool pool, int id)>();
            var mediaLibraryIds = new HashSet<int>();

            using (MiniProfiler.Current.Step("CollectIds"))
            {
                foreach (var mark in marks)
                {
                    try
                    {
                        if (mark.Type == PathMarkType.Property && additionalItems.HasFlag(PathMarkAdditionalItem.Property))
                        {
                            var config = JsonConvert.DeserializeObject<PropertyMarkConfig>(mark.ConfigJson);
                            if (config != null)
                            {
                                propertyConfigs[mark.Id] = config;
                                propertyKeys.Add((config.Pool, config.PropertyId));
                            }
                        }
                        else if (mark.Type == PathMarkType.MediaLibrary && additionalItems.HasFlag(PathMarkAdditionalItem.MediaLibrary))
                        {
                            var config = JsonConvert.DeserializeObject<MediaLibraryMarkConfig>(mark.ConfigJson);
                            if (config != null)
                            {
                                mediaLibraryConfigs[mark.Id] = config;
                                mediaLibraryIds.UnionWith(config.GetFixedMediaLibraryIds());
                            }
                        }
                    }
                    catch
                    {
                        // Ignore JSON parse errors
                    }
                }
            }

            // Load properties and media libraries in parallel
            Dictionary<(PropertyPool pool, int id), Property> propertiesMap = new();
            Dictionary<int, MediaLibraryV2> mediaLibrariesMap = new();

            var loadPropertiesTask = Task.CompletedTask;
            var loadMediaLibrariesTask = Task.CompletedTask;

            if (additionalItems.HasFlag(PathMarkAdditionalItem.Property) && propertyKeys.Count > 0)
            {
                loadPropertiesTask = Task.Run(async () =>
                {
                    using (MiniProfiler.Current.Step($"LoadProperties ({propertyKeys.Count} keys)"))
                    {
                        var propertyService = serviceProvider.GetService<IPropertyService>();
                        if (propertyService != null)
                        {
                            var pools = propertyKeys.Select(k => k.pool).Distinct().ToList();
                            var tasks = pools.Select(async pool =>
                            {
                                var properties = await propertyService.GetProperties(pool);
                                return (pool, properties);
                            });

                            var results = await Task.WhenAll(tasks);
                            foreach (var (pool, properties) in results)
                            {
                                foreach (var prop in properties)
                                {
                                    propertiesMap[(prop.Pool, prop.Id)] = prop;
                                }
                            }
                        }
                    }
                });
            }

            if (additionalItems.HasFlag(PathMarkAdditionalItem.MediaLibrary) && mediaLibraryIds.Count > 0)
            {
                loadMediaLibrariesTask = Task.Run(async () =>
                {
                    using (MiniProfiler.Current.Step($"LoadMediaLibraries ({mediaLibraryIds.Count} ids)"))
                    {
                        var mediaLibraryService = serviceProvider.GetService<IMediaLibraryV2Service>();
                        if (mediaLibraryService != null)
                        {
                            var libraries = await mediaLibraryService.GetAll();
                            foreach (var lib in libraries.Where(l => mediaLibraryIds.Contains(l.Id)))
                            {
                                mediaLibrariesMap[lib.Id] = lib;
                            }
                        }
                    }
                });
            }

            await Task.WhenAll(loadPropertiesTask, loadMediaLibrariesTask);

            // Assign loaded data to marks using cached configs
            using (MiniProfiler.Current.Step("AssignData"))
            {
                foreach (var mark in marks)
                {
                    if (mark.Type == PathMarkType.Property && propertyConfigs.TryGetValue(mark.Id, out var propConfig))
                    {
                        if (propertiesMap.TryGetValue((propConfig.Pool, propConfig.PropertyId), out var prop))
                        {
                            mark.Property = prop;
                        }
                    }
                    else if (mark.Type == PathMarkType.MediaLibrary && mediaLibraryConfigs.TryGetValue(mark.Id, out var mlConfig))
                    {
                        mark.MediaLibraries = mlConfig.GetFixedMediaLibraryIds()
                            .Select(id => mediaLibrariesMap.GetValueOrDefault(id)).OfType<MediaLibraryV2>().ToList();
                        mark.MediaLibrary = mark.MediaLibraries.FirstOrDefault();
                    }
                }
            }
        }
    }

    public async Task<PathMark?> Get(int id)
    {
        var dbModel = await orm.GetByKey(id);
        return dbModel?.ToDomainModel();
    }

    public async Task<List<PathMark>> GetByPath(string path, bool includeDeleted = false)
    {
        var normalizedPath = path.StandardizePath()!;
        var query = await orm.GetAll(m => m.Path == normalizedPath);

        if (!includeDeleted)
        {
            query = query.Where(m => !m.IsDeleted).ToList();
        }

        return query.Select(d => d.ToDomainModel()).ToList();
    }

    public async Task<List<string>> GetAllPaths()
    {
        var allMarks = await orm.GetAll(m => !m.IsDeleted);
        return allMarks.Select(m => m.Path).Distinct().ToList();
    }

    public async Task<List<PathMark>> GetPendingMarks()
    {
        var dbModels = await orm.GetAll(m =>
            m.SyncStatus == PathMarkSyncStatus.Pending ||
            m.SyncStatus == PathMarkSyncStatus.PendingDelete);

        return dbModels.Select(d => d.ToDomainModel()).ToList();
    }

    public async Task<List<PathMark>> GetBySyncStatus(PathMarkSyncStatus status)
    {
        var dbModels = await orm.GetAll(m => m.SyncStatus == status);
        return dbModels.Select(d => d.ToDomainModel()).ToList();
    }

    public async Task<PathMark> Add(PathMark mark)
    {
        storage.EnsurePathAllowed(mark.Path);
        PathMarkValueConfigValidator.Validate(mark.Type, mark.ConfigJson);
        using (MiniProfiler.Current.Step("PathMarkService.Add"))
        {
            using (MiniProfiler.Current.Step("Prepare"))
            {
                mark.Path = mark.Path.StandardizePath()!;
                mark.CreatedAt = DateTime.UtcNow;
                mark.UpdatedAt = DateTime.UtcNow;
                mark.SyncStatus = PathMarkSyncStatus.Pending;
            }

            var dbModel = mark.ToDbModel();

            using (MiniProfiler.Current.Step("ORM.Add"))
            {
                await orm.Add(dbModel);
            }

            using (MiniProfiler.Current.Step("Detach"))
            {
                orm.DbContext.Detach(dbModel);
            }

            mark.Id = dbModel.Id;

            // Trigger immediate sync if enabled
            using (MiniProfiler.Current.Step("TriggerImmediateSync"))
            {
                await TriggerImmediateSyncIfEnabled(mark.Id);
            }

            return mark;
        }
    }

    public async Task<QuickImportReceipt> EnsureQuickImport(string path, QuickImportInputModel input, CancellationToken ct)
    {
        storage.EnsurePathAllowed(path);
        if (!Directory.Exists(path)) throw new ArgumentException("The selected directory is unavailable.");
        var config = JsonConvert.DeserializeObject<ResourceMarkConfig>(input.ResourceConfigJson);
        if (config is not { MatchMode: PathMatchMode.Layer, Layer: >= 0, ApplyScope: PathMarkApplyScope.MatchedOnly,
                IsResourceBoundary: false, FsTypeFilter: PathFilterFsType.File or PathFilterFsType.Directory } ||
            config.ExtensionGroupIds?.Count > 0 || config is { FsTypeFilter: PathFilterFsType.File, Layer: 0 })
            throw new ArgumentException("Choose a file or folder in the selected directory.");

        var requested = new List<PathMark> {new() {Path = path, Type = PathMarkType.Resource,
            ConfigJson = input.ResourceConfigJson}};
        if (input.MediaLibraryId is { } libraryId)
        {
            if (await serviceProvider.GetRequiredService<IMediaLibraryV2Service>().Get(libraryId) == null)
                throw new ArgumentException("The selected media library no longer exists.");
            // Library marks classify existing resources by path. For a file example, include
            // its extension filter so previously recognized subtitles at this depth stay out.
            string? pattern = null;
            if (config.FsTypeFilter == PathFilterFsType.File && config.Extensions is { Count: > 0 })
            {
                var suffixes = string.Join("|", config.Extensions.Select(Regex.Escape));
                pattern = @"(?i)\A(?:[^/]+/){" + (config.Layer.Value - 1) + @"}[^/]*(?:" + suffixes + @")\z";
            }
            requested.Add(new PathMark
            {
                Path = path, Type = PathMarkType.MediaLibrary,
                ConfigJson = JsonConvert.SerializeObject(new
                {
                    matchMode = pattern == null ? PathMatchMode.Layer : PathMatchMode.Regex,
                    layer = pattern == null ? config.Layer : null, regex = pattern,
                    applyScope = config.ApplyScope, valueType = PropertyValueType.Fixed,
                    mediaLibraryId = libraryId, mediaLibraryIds = new[] { libraryId }
                })
            });
        }

        var normalizedRoot = path.StandardizePath()!;
        var paths = (await PreviewMatchedPaths(new PathMarkPreviewRequest {
            Type = PathMarkType.Resource, Path = normalizedRoot, ConfigJson = input.ResourceConfigJson
        }, ct)).Select(match => match.Path).ToHashSet(StringComparer.OrdinalIgnoreCase);
        // Serialize the committed pre-import count and pair creation with other wizard tabs,
        // resource discovery and reviewed cleanup. Filesystem enumeration stays outside the gate.
        await ResourceSyncService.ResourceMarkEditGate.WaitAsync(ct);
        try
        {
            var previouslyCollected = 0;
            if (paths.Count > 0)
            {
                // Query a single committed database snapshot for this subtree, including resources
                // which already existed through another mark or source. Count each preview path once.
                var prefix = normalizedRoot.TrimEnd('/') + "/";
                var db = serviceProvider.GetRequiredService<TDbContext>();
                var candidates = await db.Set<ResourceDbModel>().AsNoTracking().Where(row =>
                    row.IsFile == (config.FsTypeFilter == PathFilterFsType.File) && row.Path != null &&
                    (row.Path == normalizedRoot || row.Path.StartsWith(prefix))).Select(row => row.Path!).ToListAsync(ct);
                previouslyCollected = candidates.Where(paths.Contains).Distinct(StringComparer.OrdinalIgnoreCase).Count();
            }
            var existing = await GetByPath(path);
            var resolved = requested.Select(draft => existing.FirstOrDefault(mark =>
                mark.Type == draft.Type && EquivalentQuickConfig(mark, draft)) ?? draft).ToList();
            var missing = resolved.Where(mark => mark.Id == 0).ToList();
            if (missing.Count > 0) await AddRange(missing); // One SaveChanges for the whole pair.
            return new QuickImportReceipt(resolved, paths.Count, previouslyCollected);
        }
        finally { ResourceSyncService.ResourceMarkEditGate.Release(); }
    }

    private static bool EquivalentQuickConfig(PathMark existing, PathMark requested)
    {
        try
        {
            var type = existing.Type == PathMarkType.Resource ? typeof(ResourceMarkConfig) : typeof(MediaLibraryMarkConfig);
            var left = JsonConvert.DeserializeObject(existing.ConfigJson, type);
            var right = JsonConvert.DeserializeObject(requested.ConfigJson, type);
            return left != null && right != null && JToken.DeepEquals(JToken.FromObject(left), JToken.FromObject(right));
        }
        catch (JsonException) { return false; }
    }

    public async Task<List<PathMark>> AddRange(List<PathMark> marks)
    {
        foreach (var mark in marks)
        {
            storage.EnsurePathAllowed(mark.Path);
            PathMarkValueConfigValidator.Validate(mark.Type, mark.ConfigJson);
        }
        using (MiniProfiler.Current.Step($"PathMarkService.AddRange ({marks.Count} marks)"))
        {
            using (MiniProfiler.Current.Step("Prepare"))
            {
                var now = DateTime.UtcNow;
                foreach (var mark in marks)
                {
                    mark.Path = mark.Path.StandardizePath()!;
                    mark.CreatedAt = now;
                    mark.UpdatedAt = now;
                    mark.SyncStatus = PathMarkSyncStatus.Pending;
                }
            }

            var dbModels = marks.Select(m => m.ToDbModel()).ToList();

            using (MiniProfiler.Current.Step("ORM.AddRange"))
            {
                var response = await orm.AddRange(dbModels);
                if (!response.IsSuccess()) throw new InvalidOperationException(response.Message);
            }

            for (int i = 0; i < marks.Count; i++)
            {
                marks[i].Id = dbModels[i].Id;
            }

            return marks;
        }
    }

    public async Task Update(PathMark mark)
    {
        storage.EnsurePathAllowed(mark.Path);
        PathMarkValueConfigValidator.Validate(mark.Type, mark.ConfigJson);
        mark.Path = mark.Path.StandardizePath()!;
        mark.UpdatedAt = DateTime.UtcNow;

        // If mark is already synced and we're updating it, set to pending again
        if (mark.SyncStatus == PathMarkSyncStatus.Synced)
        {
            mark.SyncStatus = PathMarkSyncStatus.Pending;
        }

        var response = await orm.Update(mark.ToDbModel());
        if (!response.IsSuccess()) throw new InvalidOperationException(response.Message);

        // Trigger immediate sync if enabled
        await TriggerImmediateSyncIfEnabled(mark.Id);
    }

    public async Task SoftDelete(int id)
    {
        var dbModel = await orm.GetByKey(id);
        if (dbModel != null)
        {
            dbModel.IsDeleted = true;
            dbModel.DeletedAt = DateTime.UtcNow;
            dbModel.SyncStatus = PathMarkSyncStatus.PendingDelete;
            dbModel.UpdatedAt = DateTime.UtcNow;
            await orm.Update(dbModel);

            // Trigger immediate sync if enabled
            await TriggerImmediateSyncIfEnabled(id);
        }
    }

    public async Task SoftDeleteByPath(string path)
    {
        var normalizedPath = path.StandardizePath()!;
        var marks = await orm.GetAll(m => m.Path == normalizedPath && !m.IsDeleted);
        var now = DateTime.UtcNow;

        foreach (var mark in marks)
        {
            mark.IsDeleted = true;
            mark.DeletedAt = now;
            mark.SyncStatus = PathMarkSyncStatus.PendingDelete;
            mark.UpdatedAt = now;
            await orm.Update(mark);
        }
    }

    public async Task HardDelete(int id)
    {
        var response = await orm.RemoveByKey(id);
        if (!response.IsSuccess()) throw new InvalidOperationException(response.Message);
        await uiHub.Clients.All.DeleteData("PathMark", id);
    }

    public async Task HardDeleteBatch(IEnumerable<int> ids)
    {
        var keys = ids.Distinct().ToArray();
        var response = await orm.RemoveByKeys(keys);
        if (!response.IsSuccess()) throw new InvalidOperationException(response.Message);
        foreach (var id in keys) await uiHub.Clients.All.DeleteData("PathMark", id);
    }

    public async Task RemoveMediaLibrariesFromFixedMarks(IEnumerable<int> mediaLibraryIds)
    {
        var selected = mediaLibraryIds.ToHashSet();
        if (selected.Count == 0) return;
        var marks = await GetAll(m => !m.IsDeleted &&
            (m.Type == PathMarkType.MediaLibrary || m.Type == PathMarkType.Property));
        var db = serviceProvider.GetRequiredService<TDbContext>();
        IQueryable<PathMarkDbModel> Unchanged(PathMark snapshot) => db.Set<PathMarkDbModel>().Where(m =>
            m.Id == snapshot.Id && !m.IsDeleted && m.Type == snapshot.Type &&
            m.ConfigJson == snapshot.ConfigJson && m.UpdatedAt == snapshot.UpdatedAt);
        var deleteSnapshots = new List<PathMark>();
        var changed = new List<PathMarkDbModel>();
        foreach (var mark in marks)
        {
            // Keep malformed historical configurations untouched; a library deletion must
            // not silently replace an unrelated mark with a default configuration.
            JObject json;
            try
            {
                PathMarkValueConfigValidator.Validate(mark.Type, mark.ConfigJson);
                json = JObject.Parse(mark.ConfigJson);
            }
            catch (JsonException) { continue; }
            catch (ArgumentException) { continue; }

            if (mark.Type == PathMarkType.MediaLibrary)
            {
                MediaLibraryMarkConfig? config;
                try { config = json.ToObject<MediaLibraryMarkConfig>(); }
                catch (JsonException) { continue; }
                if (config?.ValueType != PropertyValueType.Fixed) continue;
                var current = config.GetFixedMediaLibraryIds();
                if (!current.Any(selected.Contains)) continue;
                var remaining = current.Where(id => !selected.Contains(id)).ToList();
                if (remaining.Count == 0) { deleteSnapshots.Add(mark); continue; }
                SetConfigValue(json, nameof(config.MediaLibraryIds), JArray.FromObject(remaining));
                SetConfigValue(json, nameof(config.MediaLibraryId), JToken.FromObject(remaining[0]));
            }
            else
            {
                PropertyMarkConfig? config;
                try { config = json.ToObject<PropertyMarkConfig>(); }
                catch (JsonException) { continue; }
                if (config?.ValueType != PropertyValueType.Fixed || config.Pool != PropertyPool.Internal ||
                    config.PropertyId != (int) ResourceProperty.MediaLibraryV2Multi &&
                    !MediaLibraryV2Adapter.IsLegacyProperty(config.Pool, config.PropertyId)) continue;
                var fixedValue = json.GetValue(nameof(config.FixedValue), StringComparison.OrdinalIgnoreCase);
                var serialized = false;
                if (fixedValue?.Type == JTokenType.String && fixedValue.Value<string>()?.TrimStart().StartsWith('[') == true)
                {
                    try { fixedValue = JArray.Parse(fixedValue.Value<string>()!); serialized = true; }
                    catch (JsonException) { continue; }
                }
                var values = fixedValue is JArray array ? array.ToList() : fixedValue == null ? [] : new List<JToken> {fixedValue};
                bool IsSelected(JToken value) => int.TryParse(value.ToString(), out var id) && selected.Contains(id);
                if (!values.Any(IsSelected)) continue;
                var remaining = values.Where(value => !IsSelected(value)).ToList();
                if (remaining.Count == 0) { deleteSnapshots.Add(mark); continue; }
                var nextValue = new JArray(remaining);
                SetConfigValue(json, nameof(config.FixedValue), serialized
                    ? JValue.CreateString(nextValue.ToString(Formatting.None)) : nextValue);
            }

            // This maintenance operation changes only configured library IDs. A historical
            // mark can still reference a path that the current storage policy no longer allows.
            // Compare the snapshot in the write itself: another editor may have added an
            // unselected library or changed the mark's type while cleanup was awaiting I/O.
            var configJson = json.ToString(Formatting.None);
            var updatedAt = DateTime.UtcNow;
            var affected = await Unchanged(mark).ExecuteUpdateAsync(set => set
                .SetProperty(m => m.ConfigJson, configJson)
                .SetProperty(m => m.UpdatedAt, updatedAt)
                .SetProperty(m => m.SyncStatus, PathMarkSyncStatus.Pending));
            if (affected == 0) continue;
            orm.ClearCache();
            mark.ConfigJson = configJson;
            mark.UpdatedAt = updatedAt;
            mark.SyncStatus = PathMarkSyncStatus.Pending;
            changed.Add(mark.ToDbModel());
        }

        if (deleteSnapshots.Count > 0)
        {
            var removed = new List<int>();
            await using var transaction = await db.Database.BeginTransactionAsync();
            foreach (var snapshot in deleteSnapshots)
            {
                var affected = await Unchanged(snapshot).ExecuteDeleteAsync();
                if (affected == 0) continue;
                await db.Set<PropertyMarkEffectDbModel>().Where(e => e.MarkId == snapshot.Id).ExecuteDeleteAsync();
                removed.Add(snapshot.Id);
            }
            await transaction.CommitAsync();
            if (removed.Count > 0)
            {
                orm.ClearCache();
                serviceProvider.GetRequiredService<FullMemoryCacheResourceService<TDbContext, PropertyMarkEffectDbModel, int>>()
                    .ClearCache();
                foreach (var id in removed) await uiHub.Clients.All.DeleteData("PathMark", id);
            }
        }
        foreach (var mark in changed)
        {
            await NotifyPathMarkStatusChange(mark);
            await TriggerImmediateSyncIfEnabled(mark.Id);
        }
    }

    private static void SetConfigValue(JObject json, string name, JToken value)
    {
        var property = json.Property(name, StringComparison.OrdinalIgnoreCase);
        if (property != null) property.Value = value;
        else json[char.ToLowerInvariant(name[0]) + name[1..]] = value;
    }

    public static bool MatchesResourceDeletionSnapshot(PathMark current, PathMark snapshot) =>
        current.Id == snapshot.Id && current.Type == PathMarkType.Resource && current.IsDeleted &&
        current.SyncStatus == PathMarkSyncStatus.PendingDelete && current.UpdatedAt == snapshot.UpdatedAt &&
        current.Path == snapshot.Path && current.ConfigJson == snapshot.ConfigJson && current.Priority == snapshot.Priority;

    public async Task FinalizeResourceDeletions(IReadOnlyCollection<PathMark> snapshots, CancellationToken ct = default)
    {
        if (snapshots.Count == 0) return;
        var db = serviceProvider.GetRequiredService<TDbContext>();
        var removed = new List<int>();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        foreach (var snapshot in snapshots)
        {
            ct.ThrowIfCancellationRequested();
            // Execute the revision/status guard in the database, not as a check followed by
            // an unguarded delete: a concurrent edit must keep both the mark and its ledger.
            var affected = await db.Set<PathMarkDbModel>().Where(m => m.Id == snapshot.Id &&
                m.Type == PathMarkType.Resource && m.IsDeleted && m.SyncStatus == PathMarkSyncStatus.PendingDelete &&
                m.UpdatedAt == snapshot.UpdatedAt && m.Path == snapshot.Path && m.ConfigJson == snapshot.ConfigJson &&
                m.Priority == snapshot.Priority).ExecuteDeleteAsync(ct);
            if (affected == 0) continue;
            await db.Set<ResourceMarkEffectDbModel>().Where(e => e.MarkId == snapshot.Id).ExecuteDeleteAsync(ct);
            removed.Add(snapshot.Id);
        }
        await transaction.CommitAsync(ct);
        orm.ClearCache();
        serviceProvider.GetRequiredService<FullMemoryCacheResourceService<TDbContext, ResourceMarkEffectDbModel, int>>().ClearCache();
        foreach (var id in removed) await uiHub.Clients.All.DeleteData("PathMark", id);
    }

    public async Task MarkAsSyncing(int id)
    {
        var dbModel = await orm.GetByKey(id);
        if (dbModel != null && !dbModel.IsDeleted && dbModel.SyncStatus != PathMarkSyncStatus.PendingDelete)
        {
            dbModel.SyncStatus = PathMarkSyncStatus.Syncing;
            dbModel.UpdatedAt = DateTime.UtcNow;
            await orm.Update(dbModel);
            await NotifyPathMarkStatusChange(dbModel);
        }
    }

    public async Task MarkAsSynced(int id)
    {
        var dbModel = await orm.GetByKey(id);
        if (dbModel != null && !dbModel.IsDeleted && dbModel.SyncStatus != PathMarkSyncStatus.PendingDelete)
        {
            dbModel.SyncStatus = PathMarkSyncStatus.Synced;
            dbModel.SyncedAt = DateTime.UtcNow;
            dbModel.SyncError = null;
            dbModel.UpdatedAt = DateTime.UtcNow;
            await orm.Update(dbModel);
            await NotifyPathMarkStatusChange(dbModel);
        }
    }

    public async Task MarkAsSyncedBatch(IEnumerable<int> ids)
    {
        var idSet = ids.ToHashSet();
        if (idSet.Count == 0) return;

        var dbModels = await orm.GetAll(m => idSet.Contains(m.Id) && !m.IsDeleted && m.SyncStatus != PathMarkSyncStatus.PendingDelete);
        var now = DateTime.UtcNow;

        foreach (var dbModel in dbModels)
        {
            dbModel.SyncStatus = PathMarkSyncStatus.Synced;
            dbModel.SyncedAt = now;
            dbModel.SyncError = null;
            dbModel.UpdatedAt = now;
        }

        await orm.UpdateRange(dbModels);
        await NotifyPathMarkStatusChangeBatch(dbModels);
    }

    public async Task MarkAsFailed(int id, string? error)
    {
        var dbModel = await orm.GetByKey(id);
        if (dbModel != null && !dbModel.IsDeleted && dbModel.SyncStatus != PathMarkSyncStatus.PendingDelete)
        {
            dbModel.SyncStatus = PathMarkSyncStatus.Failed;
            dbModel.SyncError = error;
            dbModel.UpdatedAt = DateTime.UtcNow;
            await orm.Update(dbModel);
            await NotifyPathMarkStatusChange(dbModel);
        }
    }

    public async Task MarkAsPending(int id)
    {
        var dbModel = await orm.GetByKey(id);
        if (dbModel != null && !dbModel.IsDeleted && dbModel.SyncStatus != PathMarkSyncStatus.PendingDelete)
        {
            dbModel.SyncStatus = PathMarkSyncStatus.Pending;
            dbModel.SyncError = null;
            dbModel.UpdatedAt = DateTime.UtcNow;
            await orm.Update(dbModel);
            await NotifyPathMarkStatusChange(dbModel);
        }
    }

    public async Task MarkAsPendingBatch(IEnumerable<int> ids)
    {
        var idSet = ids.ToHashSet();
        if (idSet.Count == 0) return;

        var dbModels = await orm.GetAll(m => idSet.Contains(m.Id));
        var now = DateTime.UtcNow;

        // Skip marks that are pending deletion — resetting them to Pending
        // would prevent them from being hard-deleted during sync.
        var modelsToUpdate = new List<PathMarkDbModel>();
        foreach (var dbModel in dbModels)
        {
            if (dbModel.IsDeleted || dbModel.SyncStatus == PathMarkSyncStatus.PendingDelete) continue;
            dbModel.SyncStatus = PathMarkSyncStatus.Pending;
            dbModel.SyncError = null;
            dbModel.UpdatedAt = now;
            modelsToUpdate.Add(dbModel);
        }

        if (modelsToUpdate.Count > 0)
        {
            await orm.UpdateRange(modelsToUpdate);
            await NotifyPathMarkStatusChangeBatch(modelsToUpdate);
        }
    }

    public async Task<int> GetPendingCount()
    {
        var allMarks = await orm.GetAll(m =>
            m.SyncStatus == PathMarkSyncStatus.Pending ||
            m.SyncStatus == PathMarkSyncStatus.PendingDelete);
        return allMarks.Count;
    }

    public async Task<List<PathMarkPreviewResult>> PreviewMatchedPaths(PathMarkPreviewRequest request,
        CancellationToken ct = default)
    {
        var rootPath = request.Path.StandardizePath()!;
        storage.EnsurePathAllowed(rootPath);
        PathMarkValueConfigValidator.Validate(request.Type, request.ConfigJson);
        ct.ThrowIfCancellationRequested();
        var results = new List<PathMarkPreviewResult>();

        if (!Directory.Exists(rootPath))
        {
            return results;
        }

        // Step 1: Parse base match config (common to all mark types)
        PathMatchMode matchMode;
        int? layer = null;
        string? regex = null;
        PathMarkApplyScope? applyScope = null;

        // Step 2: Parse type-specific filter/value config

        PropertyValueType? valueType = null;
        int? valueLayer = null;
        PropertyMarkConfig? propertyConfig = null;
        MediaLibraryMarkConfig? mediaLibraryConfig = null;
        string? fixedMediaLibraryName = null;
        CustomProperty? propertyValueDefinition = null;
        IStandardValueService? propertyValueConverter = null;

        switch (request.Type)
        {
            case PathMarkType.Resource:
            {
                var config = JsonConvert.DeserializeObject<ResourceMarkConfig>(request.ConfigJson);
                if (config == null) return results;

                matchMode = config.MatchMode;
                layer = config.Layer;
                regex = config.Regex;
                applyScope = config.ApplyScope;
                break;
            }
            case PathMarkType.Property:
            {
                var config = JsonConvert.DeserializeObject<PropertyMarkConfig>(request.ConfigJson);
                if (config == null) return results;

                propertyConfig = config;
                (matchMode, layer, regex, applyScope) = config.GetEffectiveApplicability();
                valueType = config.ValueType;
                valueLayer = config.ValueLayer;
                if (config.Pool == PropertyPool.Custom &&
                    config.UsesResourceRelativeValueRegex() &&
                    !string.IsNullOrEmpty(config.ValueRegex))
                {
                    propertyValueDefinition = await serviceProvider.GetRequiredService<ICustomPropertyService>()
                        .GetByKey(config.PropertyId);
                    propertyValueConverter = serviceProvider.GetRequiredService<IStandardValueService>();
                }
                break;
            }
            case PathMarkType.MediaLibrary:
            {
                var config = JsonConvert.DeserializeObject<MediaLibraryMarkConfig>(request.ConfigJson);
                if (config == null) return results;

                mediaLibraryConfig = config;
                matchMode = config.MatchMode;
                layer = config.Layer;
                regex = config.Regex;
                applyScope = config.ApplyScope;
                valueType = config.ValueType;
                valueLayer = config.LayerToMediaLibrary;
                if (config.ValueType == PropertyValueType.Fixed)
                {
                    var ids = config.GetFixedMediaLibraryIds();
                    var libraries = (await serviceProvider.GetRequiredService<IMediaLibraryV2Service>()
                        .GetByKeys(ids.ToArray())).ToDictionary(l => l.Id);
                    fixedMediaLibraryName = libraries.Count == 0 ? null :
                        string.Join(", ", ids.Where(libraries.ContainsKey).Select(id => libraries[id].Name));
                }
                break;
            }
            default:
                return results;
        }

        // Resource previews use sync discovery. Value marks use bounded examples,
        // including descendant paths whenever extraction depends on the concrete resource.
        var matchedPaths = request.Type == PathMarkType.Resource
            ? await PreviewResourcePaths(rootPath, request.ConfigJson, ct)
            : GetValuePreviewPaths(rootPath, matchMode, layer, regex, applyScope, valueType, valueLayer,
                propertyConfig?.ValueBasePath ?? mediaLibraryConfig!.ValueBasePath,
                propertyConfig?.GetEffectiveValueMatchMode() ?? mediaLibraryConfig!.GetEffectiveValueMatchMode(),
                propertyConfig?.UsesResourceRelativeValueRegex() == true, ct);
        var valueContext = new SyncContext();

        var rootSegments = rootPath.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar },
            StringSplitOptions.RemoveEmptyEntries);

        // Step 4: Build results based on mark type
        foreach (var matchedPath in matchedPaths)
        {
            ct.ThrowIfCancellationRequested();
            var matchedSegments = matchedPath.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar },
                StringSplitOptions.RemoveEmptyEntries);

            var result = new PathMarkPreviewResult { Path = matchedPath };

            if (request.Type == PathMarkType.Resource)
            {
                // For Resource: calculate resource layer index
                (result.ResourceLayerIndex, result.ResourceSegmentName) = CalculateResourceLayerInfo(
                    rootPath, matchedPath, rootSegments, matchedSegments, matchMode, layer, regex);
            }
            else
            {
                var extracted = request.Type == PathMarkType.Property
                    ? await CalculatePropertyMarkValue(rootPath, matchedPath, propertyConfig!,
                        propertyValueDefinition, propertyValueConverter, valueContext)
                    : CalculateMediaLibraryValue(rootPath, matchedPath, mediaLibraryConfig!, valueContext);
                // Fixed library configuration stores an ID; previews show its current name.
                // Dynamic values are already names, including names made only of digits.
                result.PropertyValue = mediaLibraryConfig?.ValueType == PropertyValueType.Fixed
                    ? fixedMediaLibraryName
                    : extracted.Value;
                // Ancestor selection does not authorize reading or exposing an unmounted path.
                result.ValueSourcePath = extracted.SourcePath != null && storage.IsPathAllowed(extracted.SourcePath)
                    ? extracted.SourcePath
                    : null;
            }

            results.Add(result);
        }

        return request.Type == PathMarkType.Resource
            ? results
            : results.OrderByDescending(r => r.PropertyValue != null)
                .ThenByDescending(r => File.Exists(r.Path)).ToList();
    }

    private async Task<List<string>> PreviewResourcePaths(string rootPath, string configJson, CancellationToken ct)
    {
        var resolver = serviceProvider.GetServices<IResourceResolver>().OfType<FileSystemResolver>().Single();
        var draft = new PathMark { Path = rootPath, Type = PathMarkType.Resource, ConfigJson = configJson };
        var active = await GetAll(mark => mark.Type == PathMarkType.Resource && !mark.IsDeleted &&
                                         mark.SyncStatus != PathMarkSyncStatus.PendingDelete);
        var boundaries = active.Where(mark => mark.Path.IsPathUnder(rootPath)).ToList();
        var discovered = await resolver.DiscoverFromMarks([draft], ct, boundaries);
        return discovered.Select(item => item.Path).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    /// <summary>
    /// Calculate resource layer info for Resource mark type
    /// </summary>
    private (int? layerIndex, string? segmentName) CalculateResourceLayerInfo(
        string rootPath, string matchedPath, string[] rootSegments, string[] matchedSegments,
        PathMatchMode matchMode, int? layer, string? regex)
    {
        int? resourceLayerIndex = null;
        string? resourceSegmentName = null;

        if (matchMode == PathMatchMode.Layer && layer.HasValue)
        {
            var targetIndex = rootSegments.Length + layer.Value - 1;
            if (targetIndex >= 0 && targetIndex < matchedSegments.Length)
            {
                resourceLayerIndex = targetIndex;
                resourceSegmentName = matchedSegments[targetIndex];
            }
        }
        else if (matchMode == PathMatchMode.Regex && !string.IsNullOrEmpty(regex))
        {
            // For regex, find which segment matches
            var relativePath = matchedPath.Substring(rootPath.Length)
                .TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            var relativeSegments = relativePath.Split(new[] { Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar },
                StringSplitOptions.RemoveEmptyEntries);

            var regexObj = new Regex(regex, RegexOptions.IgnoreCase);
            for (int i = 0; i < relativeSegments.Length; i++)
            {
                if (regexObj.IsMatch(relativeSegments[i]))
                {
                    resourceLayerIndex = rootSegments.Length + i;
                    resourceSegmentName = relativeSegments[i];
                    break;
                }
            }

            // If no segment matches, use the last segment
            if (!resourceLayerIndex.HasValue && relativeSegments.Length > 0)
            {
                resourceLayerIndex = rootSegments.Length + relativeSegments.Length - 1;
                resourceSegmentName = relativeSegments[relativeSegments.Length - 1];
            }
        }

        return (resourceLayerIndex, resourceSegmentName);
    }

    private async Task<PathMarkExtractedValue> CalculatePropertyMarkValue(
        string rootPath, string matchedPath, PropertyMarkConfig config,
        CustomProperty? customProperty, IStandardValueService? valueConverter, SyncContext ctx)
    {
        if (config.ValueType == PropertyValueType.Fixed) return new(config.FixedValue?.ToString(), null);
        if (config.ValueType != PropertyValueType.Dynamic) return default;

        if (config.UsesResourceRelativeValueRegex())
        {
            if (string.IsNullOrEmpty(config.ValueRegex) || customProperty == null || valueConverter == null)
                return default;
            var relativePath = matchedPath.Length <= rootPath.Length
                ? string.Empty
                : matchedPath[rootPath.Length..]
                    .TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            var values = Regex.Matches(relativePath, config.ValueRegex)
                .SelectMany(match => match.Groups.Values.Skip(1).Select(group => group.Value))
                .Where(value => !string.IsNullOrEmpty(value)).Distinct().ToList();
            var bizValue = values.Count == 0
                ? null
                : await valueConverter.Convert(values, StandardValueType.ListString, customProperty.Type.GetBizValueType());
            return new(bizValue?.SerializeAsStandardValue(customProperty.Type.GetBizValueType()), matchedPath);
        }
        if (config.GetEffectiveValueMatchMode() == PathMatchMode.Layer && !config.ValueLayer.HasValue)
            return default;
        return PathMarkDynamicValueExtractor.Extract(rootPath, matchedPath, config.ValueBasePath,
            config.GetEffectiveValueMatchMode(), config.ValueLayer, config.ValueRegex, ctx);
    }

    private static PathMarkExtractedValue CalculateMediaLibraryValue(
        string rootPath, string matchedPath, MediaLibraryMarkConfig config, SyncContext ctx) =>
        config.ValueType switch
        {
            PropertyValueType.Fixed => new(string.Join(", ", config.GetFixedMediaLibraryIds()), null),
            PropertyValueType.Dynamic => PathMarkDynamicValueExtractor.Extract(rootPath, matchedPath,
                config.ValueBasePath, config.GetEffectiveValueMatchMode(), config.LayerToMediaLibrary,
                config.RegexToMediaLibrary, ctx, true),
            _ => default
        };

    private List<string> GetValuePreviewPaths(
        string rootPath, PathMatchMode matchMode, int? layer, string? pattern, PathMarkApplyScope? applyScope,
        PropertyValueType? valueType, int? valueLayer, PathMarkValueBasePath basePath, PathMatchMode valueMode,
        bool legacyResourceRegex, CancellationToken ct)
    {
        const int resultLimit = 50;
        const int visitLimit = 200;
        var results = new List<string>();
        var visitedPaths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var visited = 0;
        var includeDescendants = applyScope == PathMarkApplyScope.MatchedAndSubdirectories;
        var dependsOnResource = valueType == PropertyValueType.Dynamic &&
            (basePath == PathMarkValueBasePath.ResourcePath || legacyResourceRegex);
        var maxDepth = matchMode == PathMatchMode.Layer && layer is >= 0 && (!includeDescendants || !dependsOnResource)
            ? includeDescendants && valueMode == PathMatchMode.Layer && valueType == PropertyValueType.Dynamic
                ? Math.Max(layer.Value, valueLayer ?? 0)
                : layer.Value
            : int.MaxValue;
        var regex = matchMode == PathMatchMode.Regex && !string.IsNullOrEmpty(pattern)
            ? new Regex(pattern, RegexOptions.IgnoreCase)
            : null;

        void Visit(string path, int depth, bool ancestorMatched)
        {
            ct.ThrowIfCancellationRequested();
            if (results.Count >= resultLimit || visited >= visitLimit) return;
            visited++;
            if (!storage.IsPathAllowed(path)) return;
            try
            {
                var directory = Directory.Exists(path);
                FileSystemInfo info = directory ? new DirectoryInfo(path) : new FileInfo(path);
                var resolved = info.LinkTarget == null ? info.FullName : info.ResolveLinkTarget(true)?.FullName;
                if (resolved == null || !storage.IsPathAllowed(resolved)) return;
                var normalized = path.StandardizePath()!;
                var relative = depth == 0 ? string.Empty : normalized[rootPath.Length..]
                    .TrimStart(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
                var matched = matchMode == PathMatchMode.Layer && layer.HasValue
                    ? includeDescendants ? depth >= layer.Value : depth == layer.Value
                    : regex?.IsMatch(relative) == true || (includeDescendants && ancestorMatched);
                if (matched) results.Add(normalized);
                if (depth >= maxDepth || !directory || !visitedPaths.Add(resolved)) return;
                foreach (var entry in Directory.EnumerateFileSystemEntries(path))
                {
                    ct.ThrowIfCancellationRequested();
                    if (results.Count >= resultLimit || visited >= visitLimit) break;
                    Visit(entry, depth + 1, matched);
                }
            }
            catch (IOException)
            {
                // Missing or unreadable branches should not discard accessible preview examples.
            }
            catch (UnauthorizedAccessException)
            {
            }
        }

        Visit(rootPath, 0, false);
        return results.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    public async Task MigratePath(string oldPath, string newPath)
    {
        storage.EnsurePathAllowed(newPath);
        var normalizedOldPath = oldPath.StandardizePath()!;
        var normalizedNewPath = newPath.StandardizePath()!;

        // Get all marks for the old path (including deleted ones)
        var marks = await orm.GetAll(m => m.Path == normalizedOldPath);
        var now = DateTime.UtcNow;

        foreach (var mark in marks)
        {
            mark.Path = normalizedNewPath;
            mark.UpdatedAt = now;

            // Reset to pending status so it will be re-synced with the new path
            if (mark.SyncStatus == PathMarkSyncStatus.Synced)
            {
                mark.SyncStatus = PathMarkSyncStatus.Pending;
            }

            await orm.Update(mark);

            // Trigger immediate sync if enabled
            await TriggerImmediateSyncIfEnabled(mark.Id);
        }
    }
}
