using System;
using Bakabase.Modules.Acquisition.Abstractions.Services;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Linq.Expressions;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Cover;
using Bakabase.Abstractions.Components.Events;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Helpers;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Providers.Cover;
using Bakabase.InsideWorld.Business.Components.Search;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.InsideWorld.Business.Models.Domain.Constants;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.Modules.Alias.Abstractions.Services;
using Bakabase.Modules.Property;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Abstractions.Models.Db;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.StandardValue;
using Bakabase.Modules.StandardValue.Abstractions.Configurations;
using Bakabase.Modules.StandardValue.Extensions;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Logging.LogService.Services;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Components.Orm;
using Bootstrap.Components.Orm.Extensions;
using Bootstrap.Components.Storage;
using Bootstrap.Components.Tasks;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bakabase.Modules.Player.Components;
using Bootstrap.Models.ResponseModels;
using CliWrap;
using DotNext.Collections.Generic;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using StackExchange.Profiling;
using static Bakabase.Abstractions.Models.View.ResourceDisplayNameViewModel;
using ReservedPropertyValue = Bakabase.Abstractions.Models.Domain.ReservedPropertyValue;

namespace Bakabase.InsideWorld.Business.Services
{
    public class ResourceService : ScopedService, IResourceService
    {
        private readonly FullMemoryCacheResourceService<BakabaseDbContext, ResourceDbModel, int> _orm;
        private readonly FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int> _resourceCacheOrm;
        private readonly ITextVocabularyService _textVocabularyService;
        private IMediaLibraryV2Service MediaLibraryV2Service => GetRequiredService<IMediaLibraryV2Service>();
        private IResourceProfileService ResourceProfileService => GetRequiredService<IResourceProfileService>();
        private IMediaLibraryResourceMappingService MediaLibraryResourceMappingService => GetRequiredService<IMediaLibraryResourceMappingService>();
        private IResourceDataChangeEventPublisher ResourceDataChangeEventPublisher => GetRequiredService<IResourceDataChangeEventPublisher>();
        private IResourceSearchIndexService ResourceSearchIndexService => GetRequiredService<IResourceSearchIndexService>();
        private IEnumerable<IResourceResolver> ResourceResolvers => GetRequiredService<IEnumerable<IResourceResolver>>();
        private IResourceSourceLinkService ResourceSourceLinkService => GetRequiredService<IResourceSourceLinkService>();
        private readonly ILogger<ResourceService> _logger;
        private readonly SemaphoreSlim _addOrUpdateLock = new(1, 1);
        private readonly IBOptionsManager<ResourceOptions> _optionsManager;
        private readonly IPropertyValueScopeResolver _scopeResolver;
        private readonly IBOptionsManager<AppOptions> _appOptionsManager;
        private readonly ICustomPropertyService _customPropertyService;
        private readonly ICustomPropertyValueService _customPropertyValueService;
        private readonly IAliasService _aliasService;
        private readonly IReservedPropertyValueService _reservedPropertyValueService;
        private readonly ICoverDiscoverer _coverDiscoverer;
        private readonly IPropertyService _propertyService;
        private readonly IFileManager _fileManager;
        private readonly IPlayHistoryService _playHistoryService;
        private readonly ISystemPlayer _systemPlayer;
        private readonly IPropertyLocalizer _propertyLocalizer;
        private readonly LogService _logService;
        private readonly IResourceLegacySearchService _legacySearchService;
        private readonly IPrepareCacheTrigger _prepareCacheTrigger;
        private readonly IBOptions<InsideWorld.Models.Configs.UIOptions> _uiOptions;
        private readonly IServiceProvider _serviceProvider;

        /// <summary>
        /// Gets the ParallelOptions configured with the user's max parallelism setting.
        /// </summary>
        private ParallelOptions GetParallelOptions(CancellationToken ct = default) => new()
        {
            MaxDegreeOfParallelism = _appOptionsManager.Value.EffectiveMaxParallelism,
            CancellationToken = ct
        };

        public ResourceService(IServiceProvider serviceProvider, ITextVocabularyService textVocabularyService,
            IAliasService aliasService, 
            ILogger<ResourceService> logger,
            ICustomPropertyService customPropertyService, ICustomPropertyValueService customPropertyValueService,
            IReservedPropertyValueService reservedPropertyValueService,
            ICoverDiscoverer coverDiscoverer, IBOptionsManager<ResourceOptions> optionsManager,
            IBOptionsManager<AppOptions> appOptionsManager,
            IPropertyService propertyService,
            FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int> resourceCacheOrm,
            FullMemoryCacheResourceService<BakabaseDbContext, Abstractions.Models.Db.ResourceDbModel, int> orm,
            IFileManager fileManager, IPlayHistoryService playHistoryService,
            ISystemPlayer systemPlayer, IPropertyLocalizer propertyLocalizer, LogService logService,
            IResourceLegacySearchService legacySearchService,
            IPrepareCacheTrigger prepareCacheTrigger,
            IBOptions<InsideWorld.Models.Configs.UIOptions> uiOptions,
            IPropertyValueScopeResolver scopeResolver) : base(serviceProvider)
        {
            _textVocabularyService = textVocabularyService;
            _aliasService = aliasService;
            _logger = logger;
            _customPropertyService = customPropertyService;
            _customPropertyValueService = customPropertyValueService;
            _reservedPropertyValueService = reservedPropertyValueService;
            _coverDiscoverer = coverDiscoverer;
            _optionsManager = optionsManager;
            _appOptionsManager = appOptionsManager;
            _propertyService = propertyService;
            _resourceCacheOrm = resourceCacheOrm;
            _fileManager = fileManager;
            _playHistoryService = playHistoryService;
            _systemPlayer = systemPlayer;
            _propertyLocalizer = propertyLocalizer;
            _logService = logService;
            _legacySearchService = legacySearchService;
            _prepareCacheTrigger = prepareCacheTrigger;
            _uiOptions = uiOptions;
            _scopeResolver = scopeResolver;
            _orm = orm;
            _serviceProvider = serviceProvider;
        }

        public BakabaseDbContext DbContext => _orm.DbContext;

        public async Task DeleteByKeys(int[] ids, bool deleteFiles = false)
        {
            if (deleteFiles)
            {
                var resources = await _orm.GetByKeys(ids);
                foreach (var resource in resources)
                {
                    if (!string.IsNullOrEmpty(resource.Path))
                    {
                        try
                        {
                            if (resource.IsFile)
                            {
                                if (File.Exists(resource.Path))
                                {
                                    File.Delete(resource.Path);
                                }
                            }
                            else
                            {
                                if (Directory.Exists(resource.Path))
                                {
                                    Directory.Delete(resource.Path, true);
                                }
                            }
                        }
                        catch (Exception)
                        {
                            // Best-effort file deletion: log and continue
                        }
                    }
                }
            }

            await DeleteRelatedData(ids.ToList());
            var response = await _orm.RemoveByKeys(ids);
            if (!response.IsSuccess())
            {
                // The ORM evicts these keys even when its database operation fails.
                // Reload them on retry and do not publish a successful removal event.
                _orm.ClearCache();
                // An already-absent row is an idempotent success. Verify absence in the
                // database, rather than trust the just-evicted cache, for a no-op response.
                if (response.Code != (int) ResponseCode.NotModified ||
                    await DbContext.Set<ResourceDbModel>().AsNoTracking().AnyAsync(r => ids.Contains(r.Id)))
                    throw new InvalidOperationException(response.Message);
            }

            await CompleteResourceRemoval(ids);
        }

        private async Task CompleteResourceRemoval(int[] ids)
        {
            await Bakabase.Modules.Comparison.Services.ComparisonResultCleanup.RemoveResourcesAsync(DbContext, ids, CancellationToken.None);
            // Publish resource removed event (triggers index updates via event subscription)
            ResourceDataChangeEventPublisher.PublishResourcesRemoved(ids);
        }

        public async Task<List<Resource>> GetAll(
            Expression<Func<Abstractions.Models.Db.ResourceDbModel, bool>>? selector = null,
            ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None)
        {
            var sw = Stopwatch.StartNew();
            var data = await _orm.GetAll(selector, false);
            _logger.LogInformation($"[GetAll Perf] _orm.GetAll: {sw.ElapsedMilliseconds}ms, Count: {data.Count}");

            sw.Restart();
            var dtoList = await ToDomainModel(data.ToArray(), additionalItems);
            _logger.LogInformation($"[GetAll Perf] ToDomainModel: {sw.ElapsedMilliseconds}ms");

            return dtoList;
        }

        public async Task<SearchResponse<Resource>> Search(ResourceSearch model,
            ResourceAdditionalItem additionalItems = ResourceAdditionalItem.All,
            bool asNoTracking = true)
        {
            var totalSw = Stopwatch.StartNew();
            var sw = Stopwatch.StartNew();

            HashSet<int>? resourceIds = null;

            // Try to use inverted index first for property filters
            if (model.Group != null && !model.Group.Disabled)
            {
                using (MiniProfiler.Current.Step("IndexLookup"))
                {
                    resourceIds = await ResourceSearchIndexService.SearchResourceIdsAsync(model.Group);
                }
                _logger.LogInformation(
                    "[Search Perf] IndexLookup: {Ms}ms, Matched: {Count}",
                    sw.ElapsedMilliseconds,
                    resourceIds?.Count.ToString() ?? "all (fallback)");

                // If index returned empty, no matches
                if (resourceIds is { Count: 0 })
                {
                    _logger.LogInformation("[Search Perf] Total: {Ms}ms (no matches from index)", totalSw.ElapsedMilliseconds);
                    return model.BuildResponse(new List<Resource>(), 0);
                }
            }

            // If index is not ready or returned null, fallback to legacy search
            if (resourceIds == null && model.Group != null && !model.Group.Disabled)
            {
                sw.Restart();
                List<Resource> allResources;
                using (MiniProfiler.Current.Step("GetAll (fallback)"))
                {
                    allResources = await GetAll();
                }
                _logger.LogInformation("[Search Perf] GetAll (fallback): {Ms}ms, Count: {Count}", sw.ElapsedMilliseconds, allResources.Count);

                sw.Restart();
                using (MiniProfiler.Current.Step("LegacySearch (fallback)"))
                {
                    resourceIds = await _legacySearchService.SearchAsync(allResources, model.Group, model.Tags?.ToList());
                }
                _logger.LogInformation("[Search Perf] LegacySearch (fallback): {Ms}ms, MatchedCount: {Count}",
                    sw.ElapsedMilliseconds, resourceIds?.Count ?? allResources.Count);
            }

            sw.Restart();
            SearchResponse<ResourceDbModel> resources;
            using (MiniProfiler.Current.Step("OrmSearch"))
            {
                Expression<Func<ResourceDbModel, bool>>? exp = resourceIds == null
                    ? null
                    : r => resourceIds.Contains(r.Id);

                ResourceTag? tagsValue = model.Tags?.Any() == true ? (ResourceTag)model.Tags.Sum(x => (int)x) : null;
                if (tagsValue.HasValue)
                {
                    exp = exp == null
                        ? r => (r.Tags & tagsValue.Value) == tagsValue.Value
                        : exp.And(r => (r.Tags & tagsValue.Value) == tagsValue.Value);
                }

                var ordersForSearch = model.Orders.BuildForSearch(
                    _serviceProvider.GetService<Abstractions.Services.IResourceHealthScoreReader>(),
                    _serviceProvider.GetService<Abstractions.Services.IResourcePreferenceReader>());
                resources = await _orm.Search(exp?.Compile(), model.PageIndex, model.PageSize,
                    ordersForSearch,
                    asNoTracking);
            }
            _logger.LogInformation("[Search Perf] OrmSearch: {Ms}ms, ResultCount: {ResultCount}, TotalCount: {TotalCount}",
                sw.ElapsedMilliseconds, resources.Data?.Count ?? 0, resources.TotalCount);

            sw.Restart();
            // Use the specified additionalItems parameter
            var dtoList = await ToDomainModel(resources.Data!.ToArray(), additionalItems, asNoTracking);
            _logger.LogInformation("[Search Perf] ToDomainModel: {Ms}ms", sw.ElapsedMilliseconds);

            _logger.LogInformation("[Search Perf] Total: {Ms}ms", totalSw.ElapsedMilliseconds);

            return model.BuildResponse(dtoList, resources.TotalCount);
        }

        public async Task<int[]> GetAllIds(ResourceSearch model)
        {
            if (ResourceMetadataReadScope.ResourceIds is { } candidates)
            {
                // Rule matching during an export never scans the library or consults the
                // asynchronously updated global search index.
                var ids = candidates.ToArray();
                var resources = await GetByKeys(ids);
                var matches = await _legacySearchService.SearchManyAsync(resources, [model]);
                return (matches[0] ?? resources.Select(r => r.Id).ToHashSet()).ToArray();
            }
            HashSet<int>? resourceIds = null;

            // Try to use inverted index first for property filters
            if (model.Group != null && !model.Group.Disabled)
            {
                resourceIds = await ResourceSearchIndexService.SearchResourceIdsAsync(model.Group);

                // If index returned empty, no matches
                if (resourceIds is { Count: 0 })
                {
                    return [];
                }
            }

            // If index is not ready or returned null, fallback to legacy search
            if (resourceIds == null && model.Group != null && !model.Group.Disabled)
            {
                var allResources = await GetAll();
                resourceIds = await _legacySearchService.SearchAsync(allResources, model.Group, model.Tags?.ToList());
            }

            // Apply ResourceTag filter
            ResourceTag? tagsValue = model.Tags?.Any() == true ? (ResourceTag)model.Tags.Sum(x => (int)x) : null;
            if (tagsValue.HasValue)
            {
                var dbModels = await _orm.GetAll(
                    resourceIds == null ? null : r => resourceIds.Contains(r.Id), asNoTracking: false);
                resourceIds = dbModels
                    .Where(r => (r.Tags & tagsValue.Value) == tagsValue.Value)
                    .Select(r => r.Id)
                    .ToHashSet();
            }

            // If no filter applied, return all resource IDs
            if (resourceIds == null)
            {
                return await GetAllResourceIds();
            }

            return resourceIds.ToArray();
        }

        public async Task<int[]> GetAllResourceIds()
        {
            return (await _orm.GetAll(null, false)).Select(r => r.Id).ToArray();
        }

        public async Task<Resource?> Get(int id, ResourceAdditionalItem additionalItems)
        {
            var resource = await _orm.GetByKey(id);
            if (resource == null)
            {
                return null;
            }

            return await ToDomainModel(resource, additionalItems);
        }

        public async Task<List<Resource>> GetByKeys(int[] ids,
            ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None)
        {
            var resources = (await _orm.GetByKeys(ids)) ?? [];
            var dtoList = await ToDomainModel(resources, additionalItems);
            return dtoList;
        }

        private async Task<Resource> ToDomainModel(ResourceDbModel resource,
            ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None,
            bool asNoTracking = true)
        {
            return (await ToDomainModel([resource], additionalItems, asNoTracking)).FirstOrDefault()!;
        }

        private async Task<List<Resource>> ToDomainModel(ResourceDbModel[] resources,
            ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None,
            bool asNoTracking = true)
        {
            using (MiniProfiler.Current.Step($"ToDomainModel ({resources.Length} resources)"))
            {
                List<Resource> doList;
                using (MiniProfiler.Current.Step("Basic conversion"))
                {
                    doList = resources.Select(r => r.ToDomainModel()).ToList();
                }

                // Populate aggregated HealthScore from the in-memory cache (O(1) per resource).
                // The reader is registered only when the HealthScore module is wired up, so
                // GetService is used to keep the legacy core decoupled.
                var healthScoreReader = _serviceProvider.GetService<Abstractions.Services.IResourceHealthScoreReader>();
                if (healthScoreReader != null)
                {
                    foreach (var r in doList)
                    {
                        r.HealthScore = healthScoreReader.GetAggregatedScore(r.Id);
                    }
                }

                var preferenceReader = _serviceProvider.GetService<Abstractions.Services.IResourcePreferenceReader>();
                if (preferenceReader != null)
                {
                    foreach (var r in doList)
                    {
                        var pref = preferenceReader.GetAggregatedPreference(r.Id);
                        if (pref.HasValue)
                        {
                            r.PreferenceScore = pref.Value.Score;
                            r.PreferenceTier = pref.Value.Tier;
                            r.PreferenceDismissed = pref.Value.Dismissed;
                            r.PreferenceInnerDivergence = pref.Value.InnerDivergence;
                        }
                    }
                }

                // In-memory property queries evaluate membership once per cached value.
                var resourceIds = resources.Select(a => a.Id).ToHashSet();

                var coverage = await GetRequiredService<ResourceMarkCoverage>().ReadAsync(_serviceProvider);
                foreach (var r in doList) r.HasResourceMark = coverage(r.Path, r.IsFile);

                // Always populate SourceLinks (required for source icon display)
                using (MiniProfiler.Current.Step("SourceLinks (mandatory)"))
                {
                    var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();
                    var linksGrouped = await sourceLinkService.GetByResourceIdsGrouped(resourceIds.ToArray());
                    foreach (var r in doList)
                    {
                        r.SourceLinks = linksGrouped.GetValueOrDefault(r.Id) ?? [];
                    }
                }

                // Known external covers and work identities are needed independently of source icons.
                using (MiniProfiler.Current.Step("ExternalIdentities"))
                {
                    var identitiesGrouped = await GetRequiredService<IResourceExternalIdentityService>()
                        .GetByResourceIdsGrouped(resourceIds.ToArray());
                    foreach (var r in doList)
                    {
                        r.ExternalIdentities = identitiesGrouped.GetValueOrDefault(r.Id) ?? [];
                    }
                }

                // Pre-fetch unified profile data if needed (optimization to avoid multiple index service calls)
                Dictionary<int, ResourceProfileEffectiveData>? unifiedProfileData = null;
                var needsNameTemplate = additionalItems.HasFlag(ResourceAdditionalItem.DisplayName);
                var needsPropertyOptions = additionalItems.HasFlag(ResourceAdditionalItem.Properties);

                if (needsNameTemplate || needsPropertyOptions)
                {
                    using (MiniProfiler.Current.Step("Pre-fetch unified profile data"))
                    {
                        unifiedProfileData = await ResourceProfileService.GetEffectiveDataForResources(
                            resourceIds.ToArray(),
                            includeNameTemplate: needsNameTemplate,
                            includePropertyOptions: needsPropertyOptions);
                    }
                }

                // A newly added resource has no cache row yet. Share this lookup between
                // covers and playback even when it returns no rows.
                if (additionalItems.HasFlag(ResourceAdditionalItem.Cover) ||
                    additionalItems.HasFlag(ResourceAdditionalItem.PlayableItem))
                    await EnsureCacheLoaded(doList, resourceIds);

                foreach (var i in SpecificEnumUtils<ResourceAdditionalItem>.Values.OrderBy(x => x))
                {
                    if (additionalItems.HasFlag(i))
                    {
                        using (MiniProfiler.Current.Step($"AdditionalItem.{i}"))
                        {
                            switch (i)
                            {
                                case ResourceAdditionalItem.Properties:
                                {
                                    using (MiniProfiler.Current.Step("Properties"))
                                    {
                                        // 并行执行所有独立的数据查询 (使用 Parallel.ForEachAsync 以利用线程池并行执行内存缓存操作)
                                        List<ReservedPropertyValue>? reservedPropertyValues = null;
                                        List<Property>? reservedProperties = null;
                                        List<CustomPropertyValue>? customPropertyValues = null;
                                        List<CustomProperty>? customPropertiesResult = null;
                                        List<PropertyValueScopePreference>? scopePreferences = null;

                                        using (MiniProfiler.Current.Step("Execute parallel queries"))
                                        {
                                            var scopeFactory = GetRequiredService<IServiceScopeFactory>();

                                            // Define all query operations with independent scopes to avoid DbContext concurrency issues
                                            var queryOperations = new Func<Task>[]
                                            {
                                                async () =>
                                                {
                                                    await using var scope = scopeFactory.CreateAsyncScope();
                                                    var service = scope.ServiceProvider.GetRequiredService<IReservedPropertyValueService>();
                                                    reservedPropertyValues = await service.GetAll(x => resourceIds.Contains(x.ResourceId), asNoTracking);
                                                },
                                                async () =>
                                                {
                                                    await using var scope = scopeFactory.CreateAsyncScope();
                                                    var service = scope.ServiceProvider.GetRequiredService<IPropertyService>();
                                                    reservedProperties = await service.GetProperties(PropertyPool.Reserved);
                                                },
                                                async () =>
                                                {
                                                    await using var scope = scopeFactory.CreateAsyncScope();
                                                    var service = scope.ServiceProvider.GetRequiredService<ICustomPropertyValueService>();
                                                    customPropertyValues = await service.GetAll(x => resourceIds.Contains(x.ResourceId), CustomPropertyValueAdditionalItem.None, asNoTracking);
                                                },
                                                async () =>
                                                {
                                                    await using var scope = scopeFactory.CreateAsyncScope();
                                                    var service = scope.ServiceProvider.GetRequiredService<ICustomPropertyService>();
                                                    customPropertiesResult = await service.GetAll(null, CustomPropertyAdditionalItem.None, asNoTracking);
                                                },
                                                async () =>
                                                {
                                                    await using var scope = scopeFactory.CreateAsyncScope();
                                                    var service = scope.ServiceProvider.GetRequiredService<IPropertyValueScopePreferenceService>();
                                                    scopePreferences = await service.GetByResourceIds(resourceIds);
                                                }
                                            };

                                            // Execute queries in parallel with limited parallelism
                                            var parallelOptions = GetParallelOptions();
                                            await Parallel.ForEachAsync(
                                                queryOperations,
                                                parallelOptions,
                                                async (operation, ct) => await operation());
                                        }

                                        Dictionary<int, List<ReservedPropertyValue>> reservedPropertyValueMap;
                                        Dictionary<int, Property> reservedPropertyMap;

                                        using (MiniProfiler.Current.Step("Build reserved property maps"))
                                        {
                                            reservedPropertyValueMap = reservedPropertyValues!
                                                .GroupBy(d => d.ResourceId).ToDictionary(d => d.Key, d => d.ToList());
                                            reservedPropertyMap = reservedProperties!.ToDictionary(d => d.Id, d => d);
                                        }

                                        // 使用并行查询的结果
                                        Dictionary<int, Dictionary<int, List<CustomPropertyValue>>> customPropertiesValuesMap;
                                        Dictionary<int, ResourceProfilePropertyOptions> resourceProfilePropertyOptions;
                                        Dictionary<int, CustomProperty> customPropertyMap;

                                        // Pre-build descriptor and property caches to avoid repeated lookups in inner loop
                                        Dictionary<int, IPropertyDescriptor?> descriptorCache;
                                        Dictionary<int, Property> propertyCache;

                                        using (MiniProfiler.Current.Step("Build custom property maps"))
                                        {
                                            customPropertiesValuesMap = customPropertyValues!
                                                .GroupBy(x => x.ResourceId).ToDictionary(x => x.Key,
                                                    x => x.GroupBy(y => y.PropertyId).ToDictionary(y => y.Key, y => y.ToList()));
                                            // Extract property options from unified profile data
                                            resourceProfilePropertyOptions = unifiedProfileData?
                                                .Where(kv => kv.Value.PropertyOptions != null)
                                                .ToDictionary(kv => kv.Key, kv => kv.Value.PropertyOptions!) ?? new Dictionary<int, ResourceProfilePropertyOptions>();
                                            customPropertyMap = customPropertiesResult!.ToDictionary(d => d.Id, d => d);

                                            // Cache descriptors and Property objects to avoid repeated lookups
                                            descriptorCache = customPropertyMap.ToDictionary(
                                                kv => kv.Key,
                                                kv => PropertySystem.Property.TryGetDescriptor(kv.Value.Type));
                                            propertyCache = customPropertyMap.ToDictionary(
                                                kv => kv.Key,
                                                kv => kv.Value.ToProperty());
                                        }

                                        var scopePreferencesByResource = scopePreferences?
                                            .GroupBy(p => p.ResourceId)
                                            .ToDictionary(g => g.Key, g => g.ToList())
                                            ?? new Dictionary<int, List<PropertyValueScopePreference>>();

                                        // Process all properties in parallel (each resource is independent)
                                        using (MiniProfiler.Current.Step("Process properties (parallel)"))
                                        {
                                            var parallelOptions = GetParallelOptions();
                                            // Pre-fetch scope priority map to avoid repeated calls in parallel tasks
                                            var options = _optionsManager.Value;
                                            var globalOrder = new ScopeOrder(PropertyValueScopeResolver.GlobalPriority(options));
                                            var propertyOrders = options.PropertyScopePriorities
                                                .Where(p => p.Key != ResourceOptions.GlobalScopeKey && p.Value is {Length: > 0})
                                                .ToDictionary(p => p.Key, p => new ScopeOrder(PropertyValueScopeResolver.PropertyChain(p.Value)));

                                            await Parallel.ForEachAsync(doList, parallelOptions, (r, ct) =>
                                            {
                                                // Initialize Properties dictionary for this resource
                                                r.Properties ??= new Dictionary<int, Dictionary<int, Resource.Property>>(2);

                                                // Process reserved properties
                                                var reservedProperties = r.Properties.GetOrAdd((int)PropertyPool.Reserved, _ => []);
                                                var dbReservedProperties = reservedPropertyValueMap.GetValueOrDefault(r.Id);

                                                reservedProperties[(int)ResourceProperty.Rating] = new Resource.Property(
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Rating)?.Name,
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Rating)?.Type ?? default,
                                                    dbReservedProperties?.Select(s =>
                                                        new Resource.Property.PropertyValue(s.Scope, s.Rating, s.Rating, s.Rating)).ToList(),
                                                    true);

                                                reservedProperties[(int)ResourceProperty.Introduction] = new Resource.Property(
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Introduction)?.Name,
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Introduction)?.Type ?? default,
                                                    dbReservedProperties?.Select(s =>
                                                        new Resource.Property.PropertyValue(s.Scope, s.Introduction, s.Introduction, s.Introduction)).ToList(),
                                                    true);

                                                reservedProperties[(int)ResourceProperty.Cover] = new Resource.Property(
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Cover)?.Name,
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Cover)?.Type ?? default,
                                                    dbReservedProperties?.Select(s =>
                                                    {
                                                        var coverPaths = s.CoverPaths;
                                                        return new Resource.Property.PropertyValue(s.Scope, coverPaths, coverPaths, coverPaths);
                                                    }).ToList(),
                                                    true);

                                                reservedProperties[(int)ResourceProperty.Name] = new Resource.Property(
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Name)?.Name,
                                                    reservedPropertyMap.GetValueOrDefault((int)ResourceProperty.Name)?.Type ?? default,
                                                    dbReservedProperties?.Select(s =>
                                                        new Resource.Property.PropertyValue(s.Scope, s.Name, s.Name, s.Name)).ToList(),
                                                    true);

                                                // Process custom properties
                                                var customProperties = r.Properties.GetOrAdd((int)PropertyPool.Custom, _ => []);

                                                var propertyIds = new List<int>();
                                                if (resourceProfilePropertyOptions.TryGetValue(r.Id, out var propOptions))
                                                {
                                                    propertyIds.AddRange(propOptions.Properties?
                                                        .Where(p => p.Pool == PropertyPool.Custom)
                                                        .Select(p => p.Id) ?? []);
                                                }

                                                var boundPropertyIds = propertyIds.ToHashSet();
                                                propertyIds = propertyIds.Distinct()
                                                    .OrderBy(x => customPropertyMap.GetValueOrDefault(x)?.Order ?? int.MaxValue)
                                                    .ToList();

                                                customPropertiesValuesMap.TryGetValue(r.Id, out var pValues);
                                                if (pValues != null)
                                                {
                                                    propertyIds.AddRange(pValues.Keys.Except(propertyIds).OrderBy(x =>
                                                        customPropertyMap.GetValueOrDefault(x)?.Order ?? int.MaxValue));
                                                }

                                                var propertyOrderMap = propertyIds.ToDictionary(
                                                    id => id,
                                                    id => customPropertyMap.GetValueOrDefault(id)?.Order ?? int.MaxValue);

                                                foreach (var pId in propertyIds)
                                                {
                                                    var property = customPropertyMap.GetValueOrDefault(pId);
                                                    if (property == null) continue;

                                                    var values = pValues?.GetValueOrDefault(pId);
                                                    var visible = boundPropertyIds.Contains(pId);

                                                    var p = customProperties.GetOrAdd(pId,
                                                        _ => new Resource.Property(property.Name, property.Type,
                                                            [], visible, propertyOrderMap[pId]));

                                                    if (values != null)
                                                    {
                                                        p.Values ??= new List<Resource.Property.PropertyValue>(values.Count);
                                                        var cpd = descriptorCache.GetValueOrDefault(pId);
                                                        var cachedProperty = propertyCache.GetValueOrDefault(pId);
                                                        foreach (var v in values)
                                                        {
                                                            var bizValue = (cpd != null && cachedProperty != null)
                                                                ? cpd.GetBizValue(cachedProperty, v.Value)
                                                                : v.Value;
                                                            p.Values.Add(new Resource.Property.PropertyValue(v.Scope, v.Value, bizValue, bizValue));
                                                        }
                                                    }
                                                }

                                                // Sort property values by scope for this resource (with per-property overrides)
                                                resourceProfilePropertyOptions.TryGetValue(r.Id, out var profilePropOptions);
                                                foreach (var prop in profilePropOptions?.Properties ?? [])
                                                {
                                                    if (prop.ScopePriority is not { Length: > 0 }) continue;
                                                    var property = r.Properties.GetValueOrDefault((int)prop.Pool)?
                                                        .GetValueOrDefault(prop.Id);
                                                    if (property != null)
                                                    {
                                                        property.ProfileScopePriority = prop.ScopePriority.ToArray();
                                                    }
                                                }
                                                r.ScopePreferences = scopePreferencesByResource.GetValueOrDefault(r.Id);
                                                SortPropertyValuesByScope(r, globalOrder, propertyOrders);

                                                return ValueTask.CompletedTask;
                                            });
                                        }
                                    }

                                    break;
                                }
                                case ResourceAdditionalItem.Alias:
                                    break;
                                case ResourceAdditionalItem.None:
                                    break;
                                case ResourceAdditionalItem.HasChildren:
                                {
                                    break;
                                }
                                case ResourceAdditionalItem.DisplayName:
                                {
                                    using (MiniProfiler.Current.Step("DisplayName"))
                                    {
                                        var wrappers = (await _textVocabularyService.ResolveSet(WellKnownTextType.Wrapper)).ToLeftRightPairs();

                                        // Extract name templates from unified profile data (already fetched)
                                        Dictionary<int, string?> templateMap;
                                        using (MiniProfiler.Current.Step("Extract name templates from unified data"))
                                        {
                                            templateMap = unifiedProfileData?
                                                .Where(kv => kv.Value.NameTemplate != null)
                                                .ToDictionary(kv => kv.Key, kv => kv.Value.NameTemplate) ?? new Dictionary<int, string?>();
                                        }

                                        using (MiniProfiler.Current.Step("BuildDisplayName foreach"))
                                        {
                                            foreach (var resource in doList)
                                            {
                                                if (templateMap.TryGetValue(resource.Id, out var tpl) && !string.IsNullOrEmpty(tpl))
                                                {
                                                    resource.DisplayName = BuildDisplayNameForResource(resource, tpl, wrappers);
                                                }
                                            }
                                        }

                                        // Fill display names from resolvers for resources that still have empty display names
                                        using (MiniProfiler.Current.Step("DisplayName from resolvers"))
                                        {
                                            var resourcesWithEmptyDisplayName = doList.Where(r => string.IsNullOrEmpty(r.DisplayName)).ToList();
                                            if (resourcesWithEmptyDisplayName.Count > 0)
                                            {
                                                var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();
                                                var linksGrouped = await sourceLinkService.GetByResourceIdsGrouped(
                                                    resourcesWithEmptyDisplayName.Select(r => r.Id).ToArray());

                                                // Group source keys by source type
                                                var sourceKeysBySource = new Dictionary<ResourceSource, HashSet<string>>();
                                                var resourceSourceLinks = new Dictionary<int, List<ResourceSourceLink>>();
                                                foreach (var resource in resourcesWithEmptyDisplayName)
                                                {
                                                    if (linksGrouped.TryGetValue(resource.Id, out var links))
                                                    {
                                                        resourceSourceLinks[resource.Id] = links;
                                                        foreach (var link in links)
                                                        {
                                                            if (!sourceKeysBySource.TryGetValue(link.Source, out var keys))
                                                            {
                                                                keys = [];
                                                                sourceKeysBySource[link.Source] = keys;
                                                            }

                                                            keys.Add(link.SourceKey);
                                                        }
                                                    }
                                                }

                                                // Batch fetch display names from each resolver
                                                var resolvers = GetRequiredService<IEnumerable<IResourceResolver>>();
                                                var resolverMap = resolvers.ToDictionary(r => r.Source);
                                                var displayNamesBySource = new Dictionary<ResourceSource, Dictionary<string, string>>();

                                                foreach (var (source, keys) in sourceKeysBySource)
                                                {
                                                    if (resolverMap.TryGetValue(source, out var resolver))
                                                    {
                                                        displayNamesBySource[source] = await resolver.GetDefaultDisplayNames(keys);
                                                    }
                                                }

                                                // Apply display names (prefer non-filesystem sources)
                                                foreach (var resource in resourcesWithEmptyDisplayName)
                                                {
                                                    if (!resourceSourceLinks.TryGetValue(resource.Id, out var links)) continue;

                                                    // Try non-filesystem sources first, then filesystem
                                                    foreach (var link in links.OrderBy(l => l.Source == ResourceSource.PathMark ? 1 : 0))
                                                    {
                                                        if (displayNamesBySource.TryGetValue(link.Source, out var names) &&
                                                            names.TryGetValue(link.SourceKey, out var name))
                                                        {
                                                            resource.DisplayName = name;
                                                            break;
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }

                                    break;
                                }
                                case ResourceAdditionalItem.All:
                                    break;
                                case ResourceAdditionalItem.MediaLibraryName:
                                {
                                    // Use MediaLibraryResourceMappingService with index for efficient O(1) lookups
                                    var mlResourceIds = doList.Select(d => d.Id).ToArray();
                                    var resourceMediaLibraryIdsMap = await MediaLibraryResourceMappingService.GetMediaLibraryIdsByResourceIds(mlResourceIds);

                                    var allMediaLibraryIds = resourceMediaLibraryIdsMap.Values.SelectMany(x => x).Distinct().ToHashSet();
                                    var mediaLibraryV2Map = allMediaLibraryIds.Count > 0
                                        ? (await MediaLibraryV2Service.GetByKeys(allMediaLibraryIds.ToArray())).ToDictionary(
                                            d => d.Id, d => d)
                                        : new Dictionary<int, MediaLibraryV2>();

                                    foreach (var resource in doList)
                                    {
                                        var mlIds = resourceMediaLibraryIdsMap.GetValueOrDefault(resource.Id);
                                        if (mlIds is { Count: > 0 })
                                        {
                                            var libraries = mlIds
                                                .Select(id => mediaLibraryV2Map.GetValueOrDefault(id))
                                                .Where(ml => ml != null)
                                                .Select(ml => new Resource.MediaLibraryInfo(ml!.Id, ml.Name, ml.Color))
                                                .ToList();

                                            resource.MediaLibraries = libraries;

                                            // Keep backward compatibility for deprecated fields
                                            var firstLibrary = libraries.FirstOrDefault();
                                            if (firstLibrary != null)
                                            {
                                                resource.MediaLibraryName = firstLibrary.Name;
                                                resource.MediaLibraryColor = firstLibrary.Color;
                                            }
                                        }
                                    }

                                    break;
                                }
                                case ResourceAdditionalItem.CollectionName:
                                {
                                    // Optional by design: a build without the collection module
                                    // simply leaves the field null.
                                    var collectionNames = _serviceProvider.GetService<ICollectionNameProvider>();

                                    if (collectionNames != null)
                                    {
                                        var byResource = await collectionNames.GetByResourceIdsAsync(
                                            doList.Select(d => d.Id).ToArray());

                                        foreach (var resource in doList)
                                        {
                                            var names = byResource.GetValueOrDefault(resource.Id);

                                            if (names is {Count: > 0})
                                            {
                                                resource.Collections = names
                                                    .Select(c => new Resource.CollectionInfo(c.Id, c.Name, null))
                                                    .ToList();
                                            }
                                        }
                                    }

                                    break;
                                }
                                case ResourceAdditionalItem.Cover:
                                {
                                    // Properties are loaded via dependency (Cover depends on Properties)
                                    var coverProviders = GetRequiredService<IEnumerable<ICoverProvider>>()
                                        .OrderBy(p => p.Priority).ToList();

                                    foreach (var r in doList)
                                    {
                                        foreach (var cp in coverProviders)
                                        {
                                            if (!cp.AppliesTo(r)) continue;
                                            if (cp.GetStatus(r) != DataStatus.Ready) continue;
                                            var covers = cp.GetCoversAsync(r, CancellationToken.None).GetAwaiter().GetResult();
                                            if (covers is { Count: > 0 })
                                            {
                                                r.Covers = covers;
                                                break;
                                            }
                                        }

                                        // Populate Cover DataStates
                                        r.DataStates ??= [];
                                        foreach (var cp in coverProviders.Where(cp => cp.AppliesTo(r)))
                                            r.DataStates.Add(new ResourceDataState
                                            {
                                                ResourceId = r.Id,
                                                DataType = ResourceDataType.Cover,
                                                Origin = cp.Origin,
                                                Status = cp.GetStatus(r)
                                            });
                                    }

                                    break;
                                }
                                case ResourceAdditionalItem.PlayableItem:
                                {
                                    var playableItemProviders = GetRequiredService<IEnumerable<IPlayableItemProvider>>()
                                        .OrderBy(p => p.Priority).ToList();

                                    foreach (var r in doList)
                                    {
                                        var allItems = new List<PlayableItem>();
                                        foreach (var pp in playableItemProviders)
                                        {
                                            if (!pp.AppliesTo(r)) continue;
                                            if (pp.GetStatus(r) != DataStatus.Ready) continue;
                                            var result = pp.GetPlayableItemsAsync(r, CancellationToken.None).GetAwaiter().GetResult();
                                            allItems.AddRange(result.Items);
                                        }

                                        r.PlayableItems = allItems.Count > 0 ? allItems : null;

                                        // Populate PlayableItem DataStates
                                        r.DataStates ??= [];
                                        foreach (var pp in playableItemProviders.Where(pp => pp.AppliesTo(r)))
                                            r.DataStates.Add(new ResourceDataState
                                            {
                                                ResourceId = r.Id,
                                                DataType = ResourceDataType.PlayableItem,
                                                Origin = pp.Origin,
                                                Status = pp.GetStatus(r)
                                            });
                                    }

                                    break;
                                }
                                default:
                                    throw new ArgumentOutOfRangeException();
                            }
                        }
                    }
                }

                if (additionalItems.HasFlag(ResourceAdditionalItem.Alias))
                {
                    using (MiniProfiler.Current.Step("ReplaceWithPreferredAlias"))
                    {
                        await ReplaceWithPreferredAlias(doList);
                    }
                }

                return doList;
            }
        }

        /// <summary>
        /// Loads Cache for resources that don't have it yet.
        /// Uses dict-based batch loading for O(N) complexity.
        /// </summary>
        private async Task EnsureCacheLoaded(List<Resource> resources, HashSet<int> resourceIds)
        {
            // Skip if all resources already have cache loaded
            if (resources.All(r => r.Cache != null))
                return;

            var cacheMap = (await _resourceCacheOrm.GetByKeys(resourceIds))
                .ToDictionary(d => d.ResourceId, d => d);

            foreach (var r in resources)
            {
                r.Cache ??= cacheMap.GetValueOrDefault(r.Id)?.ToDomainModel();
            }
        }

        private static Dictionary<int, int> BuildScopePriorityMap(IEnumerable<PropertyValueScope> scopes) =>
            scopes.Distinct().Select((scope, index) => (scope, index)).ToDictionary(p => (int)p.scope, p => p.index);

        private sealed record ScopeOrder(IReadOnlyList<PropertyValueScope> Scopes)
        {
            public Dictionary<int, int> Map { get; } = BuildScopePriorityMap(Scopes);
        }

        // Keep owner-sorted metadata in sync with the displayed value, retaining all other
        // entries so the user can still inspect them and change their order.
        private static void SortPropertyValuesByScope(Resource resource, ScopeOrder globalOrder,
            Dictionary<string, ScopeOrder> propertyOrders)
        {
            Dictionary<int, int>? resourceMap = null;
            foreach (var (pool, properties) in resource.Properties!)
            {
                foreach (var (id, property) in properties)
                {
                    if (property.Values is not { Count: > 1 } values) continue;
                    var preference = PropertyValueScopeResolver.FindPreference(resource, (PropertyPool)pool, id);
                    var baseline = propertyOrders.Count == 0 ? globalOrder : propertyOrders.GetValueOrDefault(
                        ResourceOptions.ScopeKey((PropertyPool)pool, id), globalOrder);
                    var map = baseline.Map;
                    if (property.ProfileScopePriority is { Length: > 0 } || preference != null)
                    {
                        // Only old resource prefixes depend on the underlying property/profile order.
                        var shared = preference?.IsResourceDefault() == true && (preference.AppendUnlistedScopes != true ||
                            baseline == globalOrder && property.ProfileScopePriority == null);
                        map = shared && resourceMap != null ? resourceMap : BuildScopePriorityMap(
                            PropertyValueScopeResolver.BuildEffectiveScopePriority(
                                baseline.Scopes, preference, property.ProfileScopePriority));
                        if (shared) resourceMap = map;
                    }
                    values.Sort((a, b) => map.GetValueOrDefault(a.Scope, int.MaxValue)
                        .CompareTo(map.GetValueOrDefault(b.Scope, int.MaxValue)));
                }
            }
        }

        public async Task<List<Abstractions.Models.Db.ResourceDbModel>> GetAllDbModels(
            Expression<Func<Abstractions.Models.Db.ResourceDbModel, bool>>? selector = null,
            bool returnCopy = true)
        {
            return await _orm.GetAll(selector, returnCopy);
        }

        /// <summary>
        /// <para>All properties of resources will be saved, including null values.</para>
        /// <para>Parents will be saved too, so be sure the properties of parent are fulfilled.</para>
        /// </summary>
        /// <param name="resources"></param>
        /// <returns></returns>
        public async Task<List<DataChangeViewModel>> AddOrPutRange(List<Resource> resources)
        {
            var parents = resources.Select(a => a.Parent)
                .Where(a => a != null && !string.IsNullOrEmpty(a!.Path))
                .GroupBy(a => a!.Path)
                .Select(a => a.FirstOrDefault()).ToList();
            if (parents.Any())
            {
                await AddOrPutRange(parents!);
            }

            await _addOrUpdateLock.WaitAsync();
            try
            {
                var needsHydration = resources
                    .Where(r => r.Id > 0 &&
                                (r.CreatedAt == default ||
                                 r.UpdatedAt == default ||
                                 r.FileCreatedAt == default ||
                                 r.FileModifiedAt == default))
                    .Select(r => r.Id)
                    .Distinct()
                    .ToArray();
                if (needsHydration.Length > 0)
                {
                    var rows = await _orm.GetByKeys(needsHydration);
                    var byId = rows!.ToDictionary(x => x.Id);
                    foreach (var r in resources)
                    {
                        if (r.Id <= 0 || !byId.TryGetValue(r.Id, out var row))
                        {
                            continue;
                        }

                        if (r.CreatedAt == default) r.CreatedAt = row.CreateDt;
                        if (r.UpdatedAt == default) r.UpdatedAt = row.UpdateDt;
                        if (r.FileCreatedAt == default) r.FileCreatedAt = row.FileCreateDt.TruncateToMilliseconds();
                        if (r.FileModifiedAt == default) r.FileModifiedAt = row.FileModifyDt.TruncateToMilliseconds();
                    }
                }

                var now = DateTime.Now;
                foreach (var r in resources)
                {
                    if (r.Id == 0)
                    {
                        if (r.CreatedAt == default) r.CreatedAt = now;
                        if (r.UpdatedAt == default) r.UpdatedAt = now;
                    }
                }

                // Resource - maintain index correspondence for ID writeback
                var dbModels = resources.Select(a => a.ToDbModel()).ToList();
                var existedModels = new List<ResourceDbModel>();
                var newModelIndices = new List<int>();
                var newModels = new List<ResourceDbModel>();

                for (var i = 0; i < dbModels.Count; i++)
                {
                    if (dbModels[i].Id > 0)
                        existedModels.Add(dbModels[i]);
                    else
                    {
                        newModelIndices.Add(i);
                        newModels.Add(dbModels[i]);
                    }
                }

                await _orm.UpdateRange(existedModels);
                var addedModels = (await _orm.AddRange(newModels)).Data!.ToList();

                // Write back auto-generated IDs using index correspondence
                for (var i = 0; i < addedModels.Count; i++)
                {
                    resources[newModelIndices[i]].Id = addedModels[i].Id;
                }

                var dbResources = addedModels.Concat(existedModels).ToList();

                // Alias
                await _aliasService.SaveByResources(resources);

                // Built-in properties
                await _reservedPropertyValueService.PutByResources(resources);

                // Custom properties
                await _customPropertyValueService.SaveByResources(resources);

                // Source links
                var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();
                foreach (var resource in resources)
                {
                    if (resource.SourceLinks is { Count: > 0 })
                    {
                        await sourceLinkService.EnsureLinks(resource.Id, resource.SourceLinks);
                    }
                }

                var externalIdentityService = GetRequiredService<IResourceExternalIdentityService>();
                foreach (var resource in resources)
                {
                    if (resource.ExternalIdentities is { Count: > 0 })
                    {
                        await externalIdentityService.EnsureIdentities(resource.Id, resource.ExternalIdentities);
                    }
                }

                // Publish resource data changed event (triggers index updates via event subscription)
                var allChangedIds = dbResources.Select(r => r.Id).ToArray();
                ResourceDataChangeEventPublisher.PublishResourcesChanged(allChangedIds);

                return [new DataChangeViewModel("Resource", newModels.Count, existedModels.Count, 0)];
            }
            finally
            {
                _addOrUpdateLock.Release();
            }
        }

        public async Task RefreshParentTag()
        {
            var allResources = await _orm.GetAll(null, false);
            var parentIds = allResources.Select(r => r.ParentId).Where(r => r.HasValue).OfType<int>().ToHashSet();

            var changedResources = new List<ResourceDbModel>();

            foreach (var resource in allResources)
            {
                var isParent = parentIds.Contains(resource.Id);
                var hasTag = resource.Tags.HasFlag(ResourceTag.IsParent);

                switch (isParent)
                {
                    case true when !hasTag:
                        resource.Tags |= ResourceTag.IsParent;
                        changedResources.Add(resource);
                        break;
                    case false when hasTag:
                        resource.Tags &= ~ResourceTag.IsParent;
                        changedResources.Add(resource);
                        break;
                }
            }

            if (changedResources.Count > 0)
            {
                await _orm.UpdateRange(changedResources);
            }
        }

        private async Task ReplaceWithPreferredAlias(IReadOnlyCollection<Resource> resources)
        {
            var bizValuePropertyValuePairs =
                new List<(object BizValue, StandardValueType BizValueType, Resource.Property.PropertyValue PropertyValue
                    )>();
            foreach (var r in resources)
            {
                if (r.Properties == null) continue;
                foreach (var p in r.Properties.Values.SelectMany(ps => ps.Values))
                {
                    if (p.Values == null) continue;
                    foreach (var v in p.Values)
                    {
                        if (v.BizValue != null)
                        {
                            bizValuePropertyValuePairs.Add((v.BizValue, p.BizValueType, v));
                        }
                    }
                }
            }

            var aliasAppliedBizValues = await _aliasService.GetAliasAppliedValues(bizValuePropertyValuePairs
                .Select(b => (b.BizValue, b.BizValueType)).ToList());

            for (var i = 0; i < bizValuePropertyValuePairs.Count; i++)
            {
                bizValuePropertyValuePairs[i].PropertyValue.AliasAppliedBizValue = aliasAppliedBizValues[i];
            }
        }

        private static string? _findCoverInAttachmentProperty(Resource.Property pvs)
        {
            if (pvs.Values != null)
            {
                foreach (var value in pvs.Values)
                {
                    if (value.BizValue is List<string> list)
                    {
                        foreach (var l in list.Where(p => p.InferMediaType() == MediaType.Image))
                        {
                            if (File.Exists(l))
                            {
                                return l;
                            }
                        }
                    }
                }
            }

            return null;
        }


        public async Task<List<PlayableItem>> DiscoverPlayableItems(int id, CancellationToken ct)
        {
            var r = await Get(id, ResourceAdditionalItem.PlayableItem);
            if (r == null)
                return [];

            var providerService = GetRequiredService<IPlayableItemProviderService>();
            var result = await providerService.GetPlayableItemsAsync(r, ct);
            return result.Items;
        }

        /// <summary>
        /// Number of resources probed live before giving up when the playable-file cache
        /// can't answer. Each probe walks a resource directory, so this is deliberately
        /// bounded rather than a full scan.
        /// </summary>
        private const int RandomPlayLiveProbeLimit = 30;

        public async Task<BaseResponse> PlayRandomResource()
        {
            var pick = await PickRandomPlayableItem();

            return pick == null
                ? BaseResponseBuilder.BuildBadRequest("No playable resource was found.")
                : await PlayItem(pick.ResourceId, pick.Origin, pick.Key);
        }

        public async Task<PlayableItemPick?> PickRandomPlayableItem()
        {
            // Only resources with local files can be played. One without a path is known to
            // Bakabase but not materialized on disk yet, so it has nothing to open and would
            // waste a live probe.
            var existingResourceIds = (await GetAllDbModels(null, false))
                .Where(r => !string.IsNullOrEmpty(r.Path))
                .Select(r => r.Id).ToHashSet();
            if (existingResourceIds.Count == 0)
            {
                return null;
            }

            if (!_uiOptions.Value.Resource.DisablePlayableFileCache)
            {
                // Cache rows outlive their resource (deleting a resource — e.g. after its
                // media library and the owning path mark were removed — leaves the row
                // behind), so a cache row is only a candidate while its resource still
                // exists. Picking a dangling one used to hand PlayItem an unknown id and
                // surface as a 404.
                var candidates = (await _resourceCacheOrm.GetAll(x => !string.IsNullOrEmpty(x.PlayableFilePaths)))
                    .Where(c => existingResourceIds.Contains(c.ResourceId))
                    .ToList();

                while (candidates.Count > 0)
                {
                    var randomIndex = Random.Shared.Next(candidates.Count);
                    var cache = candidates[randomIndex];
                    candidates.RemoveAt(randomIndex);

                    var file = cache.PlayableFilePaths
                        ?.DeserializeAsStandardValue<List<string>>(StandardValueType.ListString)
                        ?.OrderByNatural().FirstOrDefault();
                    if (file != null)
                    {
                        return new PlayableItemPick(cache.ResourceId, DataOrigin.FileSystem, file);
                    }
                }
            }

            // Either the cache is disabled, not built yet, or holds nothing usable — probe a
            // bounded number of random resources live instead of reporting "nothing playable".
            var shuffledIds = existingResourceIds.ToArray();
            Random.Shared.Shuffle(shuffledIds);

            foreach (var resourceId in shuffledIds.Take(RandomPlayLiveProbeLimit))
            {
                var items = await DiscoverPlayableItems(resourceId, CancellationToken.None);
                var item = items.FirstOrDefault();
                if (item != null)
                {
                    return new PlayableItemPick(resourceId, item.Origin, item.Key);
                }
            }

            return null;
        }

        public async Task<bool> Any(Func<Abstractions.Models.Db.ResourceDbModel, bool>? selector = null)
        {
            return await _orm.Any(selector);
        }

        public async Task<List<Abstractions.Models.Db.ResourceDbModel>> AddAll(
            IEnumerable<Abstractions.Models.Db.ResourceDbModel> resources)
        {
            return (await _orm.AddRange(resources.ToList())).Data;
        }

        public async Task Transfer(ResourceTransferInputModel model)
        {
            var fromIds = model.Items.Select(i => i.FromId).ToList();
            var toIds = model.Items.Select(i => i.ToId).ToList();

            if (toIds.GroupBy(x => x).Any(x => x.Count() > 1))
            {
                throw new Exception("Can not transfer multiple resources into a single resource.");
            }

            if (fromIds.Intersect(toIds).Any())
            {
                throw new Exception("Can not transfer a resource into itself directly or indirectly.");
            }

            var resourceIds = model.Items.Select(i => i.FromId).Concat(model.Items.Select(i => i.ToId)).ToHashSet();
            var resourceMap =
                (await GetAll(x => resourceIds.Contains(x.Id), ResourceAdditionalItem.All)).ToDictionary(d => d.Id,
                    d => d);

            var changedResources = new List<Resource>();
            var discardResourceIds = new List<int>();

            foreach (var item in model.Items)
            {
                var fromResource = resourceMap.GetValueOrDefault(item.FromId);
                var toResource = resourceMap.GetValueOrDefault(item.ToId);

                if (fromResource == null || toResource == null)
                {
                    continue;
                }

                var keepMediaLibrary = item.KeepMediaLibrary || model.KeepMediaLibraryForAll;
                var deleteSource = item.DeleteSourceResource || model.DeleteAllSourceResources;

                var resource = fromResource with { };
                resource.Id = toResource.Id;
                resource.CreatedAt = toResource.CreatedAt;
                resource.FileCreatedAt = toResource.FileCreatedAt.TruncateToMilliseconds();
                resource.FileModifiedAt = toResource.FileModifiedAt.TruncateToMilliseconds();
                resource.Tags = toResource.Tags;
                resource.Path = toResource.Path;
                resource.IsFile = toResource.IsFile;
                resource.ParentId = toResource.ParentId;
                resource.UpdatedAt = DateTime.Now;

                changedResources.Add(resource);
                if (deleteSource)
                {
                    discardResourceIds.Add(fromResource.Id);
                }
            }

            await AddOrPutRange(changedResources);
            await DeleteByKeys(discardResourceIds.ToArray());

            // Handle media library mappings for keepMediaLibrary
            foreach (var item in model.Items)
            {
                var keepMediaLibrary = item.KeepMediaLibrary || model.KeepMediaLibraryForAll;
                if (!keepMediaLibrary)
                {
                    // Transfer media library mappings from source to target
                    var fromMappings = await MediaLibraryResourceMappingService.GetByResourceId(item.FromId);
                    var toMlIds = fromMappings.Select(m => m.MediaLibraryId).ToList();
                    if (toMlIds.Any())
                    {
                        await MediaLibraryResourceMappingService.ReplaceMappings(item.ToId, toMlIds);
                    }
                }
            }
        }

        public async Task SaveCover(int id, byte[] imageBytes, CoverSaveMode mode)
        {
            var rpv = await _reservedPropertyValueService.GetFirst(x =>
                x.Scope == (int) PropertyValueScope.Manual && x.ResourceId == id);
            var currentCovers = rpv?.CoverPaths ?? [];
            var index = currentCovers.Count;
            using var input = new MemoryStream(imageBytes, writable: false);
            using var image = await Image.LoadAsync(input);
            var outputFilePath = _fileManager.GetManualCoverPath(id, index);
            Directory.CreateDirectory(Path.GetDirectoryName(outputFilePath)!);
            await image.SaveAsJpegAsync(outputFilePath);

            if (mode == CoverSaveMode.Replace)
            {
                currentCovers.Clear();
            }

            currentCovers.Insert(0, outputFilePath);

            if (rpv == null)
            {
                rpv = new ReservedPropertyValue
                {
                    ResourceId = id,
                    Scope = (int) PropertyValueScope.Manual,
                    CoverPaths = currentCovers
                };
                await _reservedPropertyValueService.Add(rpv);
            }
            else
            {
                rpv.CoverPaths = currentCovers;
                await _reservedPropertyValueService.Update(rpv);
            }

            // Publish cover changed event to invalidate cache
            ResourceDataChangeEventPublisher.PublishResourceCoverChanged([id]);
        }

        private static readonly ResourceCacheType[] ActiveResourceCacheTypes =
        [
            ResourceCacheType.Covers,
            ResourceCacheType.PlayableFiles
        ];

        public async Task<CacheOverviewViewModel> GetCacheOverview()
        {
            var cacheMap = (await _resourceCacheOrm.GetAll(null, false)).ToDictionary(d => d.ResourceId, d => d);
            var resources = await GetAllDbModels(null, false);
            var mediaLibrariesV2 = await MediaLibraryV2Service.GetAll(null, MediaLibraryV2AdditionalItem.None);

            // Get resource -> mediaLibraryIds mapping
            var resourceIds = resources.Select(r => r.Id).ToList();
            var resourceMediaLibraryMap = await MediaLibraryResourceMappingService.GetMediaLibraryIdsByResourceIds(resourceIds);

            // Build mediaLibraryId -> resourceIds mapping
            var mediaLibraryIdResourceIdsMap = new Dictionary<int, HashSet<int>>();
            var unassociatedResourceIds = new HashSet<int>();

            foreach (var resource in resources)
            {
                var mediaLibraryIds = resourceMediaLibraryMap.GetValueOrDefault(resource.Id);
                if (mediaLibraryIds == null || mediaLibraryIds.Count == 0)
                {
                    unassociatedResourceIds.Add(resource.Id);
                }
                else
                {
                    foreach (var mlId in mediaLibraryIds)
                    {
                        if (!mediaLibraryIdResourceIdsMap.TryGetValue(mlId, out var set))
                        {
                            set = [];
                            mediaLibraryIdResourceIdsMap[mlId] = set;
                        }
                        set.Add(resource.Id);
                    }
                }
            }

            // Build cache maps
            var mediaLibraryIdCachesMap = mediaLibrariesV2.ToDictionary(
                ml => ml.Id,
                ml => mediaLibraryIdResourceIdsMap.GetValueOrDefault(ml.Id)?
                    .Select(rid => cacheMap.GetValueOrDefault(rid))
                    .OfType<ResourceCacheDbModel>()
                    .ToList() ?? []);

            var unassociatedCaches = unassociatedResourceIds
                .Select(rid => cacheMap.GetValueOrDefault(rid))
                .OfType<ResourceCacheDbModel>()
                .ToList();

            var allExistingCaches = resourceIds
                .Select(rid => cacheMap.GetValueOrDefault(rid))
                .OfType<ResourceCacheDbModel>()
                .ToList();

            return new CacheOverviewViewModel
            {
                TotalResourceCount = resourceIds.Count,
                TotalResourceCacheCountMap = ActiveResourceCacheTypes.ToDictionary(
                    d => (int)d,
                    d => allExistingCaches.Count(x => x.CachedTypes.HasFlag(d))),
                MediaLibraryCaches = mediaLibrariesV2.Select(ml => new CacheOverviewViewModel.MediaLibraryCacheViewModel
                {
                    MediaLibraryId = ml.Id,
                    MediaLibraryName = ml.Name,
                    ResourceCacheCountMap = ActiveResourceCacheTypes.ToDictionary(d => (int)d,
                        d => mediaLibraryIdCachesMap.GetValueOrDefault(ml.Id)?.Count(x => x.CachedTypes.HasFlag(d)) ?? 0),
                    ResourceCount = mediaLibraryIdResourceIdsMap.GetValueOrDefault(ml.Id)?.Count ?? 0
                }).ToList(),
                UnassociatedCaches = unassociatedResourceIds.Count > 0
                    ? new CacheOverviewViewModel.UnassociatedCacheViewModel
                    {
                        ResourceCacheCountMap = ActiveResourceCacheTypes.ToDictionary(d => (int)d,
                            d => unassociatedCaches.Count(x => x.CachedTypes.HasFlag(d))),
                        ResourceCount = unassociatedResourceIds.Count
                    }
                    : null
            };
        }

        public async Task<ResourceFileSystemCache?> GetResourceCache(int id)
        {
            return (await _resourceCacheOrm.GetByKey(id))?.ToDomainModel();
        }

        public async Task InvalidateResourceCovers(int resourceId)
        {
            // Clear the cover cache so it gets re-resolved from the new source covers
            await _resourceCacheOrm.UpdateAll(c => c.ResourceId == resourceId, x =>
            {
                x.CoverPaths = null;
                x.CachedTypes &= ~ResourceCacheType.Covers;
            });
        }

        public async Task DeleteResourceCacheByResourceIdAndCacheType(int resourceId, ResourceCacheType type)
        {
            await DeleteResourceCacheByResourceIdsAndCacheType([resourceId], type);
        }

        public async Task DeleteResourceCacheByMediaLibraryIdAndCacheType(int mediaLibraryId, ResourceCacheType type)
        {
            var resourceIds = await MediaLibraryResourceMappingService.GetResourceIdsByMediaLibraryId(mediaLibraryId);
            if (resourceIds.Count == 0) return;

            await DeleteResourceCacheByResourceIdsAndCacheType(resourceIds, type);
        }

        public async Task DeleteResourceCacheByResourceIdsAndCacheType(IEnumerable<int> resourceIds, ResourceCacheType type)
        {
            var ids = resourceIds.ToHashSet();
            if (ids.Count == 0) return;

            await _resourceCacheOrm.UpdateAll(c => ids.Contains(c.ResourceId),
                x => ClearCacheFields(x, type));
            if (type.HasFlag(ResourceCacheType.Covers))
            {
                foreach (var id in ids)
                {
                    TryDeleteLocalCoverThumbnail(id);
                }
            }
            _prepareCacheTrigger.RequestTrigger();
        }

        public async Task DeleteUnassociatedResourceCacheByCacheType(ResourceCacheType type)
        {
            // Get all resources
            var allResources = await GetAllDbModels(null, false);
            var allResourceIds = allResources.Select(r => r.Id).ToList();

            // Get resource -> mediaLibraryIds mapping
            var resourceMediaLibraryMap = await MediaLibraryResourceMappingService.GetMediaLibraryIdsByResourceIds(allResourceIds);

            // Find unassociated resource IDs
            var unassociatedResourceIds = allResources
                .Where(r => !resourceMediaLibraryMap.TryGetValue(r.Id, out var mlIds) || mlIds.Count == 0)
                .Select(r => r.Id)
                .ToHashSet();

            if (unassociatedResourceIds.Count == 0) return;

            await DeleteResourceCacheByResourceIdsAndCacheType(unassociatedResourceIds, type);
        }

        public async Task DeleteAllResourceCacheByCacheType(ResourceCacheType type)
        {
            var allCaches = await _resourceCacheOrm.GetAll(null, false);
            var ids = allCaches.Select(c => c.ResourceId).ToHashSet();
            if (ids.Count > 0)
            {
                await _resourceCacheOrm.UpdateAll(_ => true, x => ClearCacheFields(x, type));
            }
            if (type.HasFlag(ResourceCacheType.Covers))
            {
                foreach (var id in ids)
                {
                    TryDeleteLocalCoverThumbnail(id);
                }
            }
            _prepareCacheTrigger.RequestTrigger();
        }

        private static void ClearCacheFields(ResourceCacheDbModel x, ResourceCacheType type)
        {
            x.CachedTypes &= ~type;
            if (type.HasFlag(ResourceCacheType.Covers))
            {
                x.CoverPaths = null;
            }
            if (type.HasFlag(ResourceCacheType.PlayableFiles))
            {
                x.PlayableFilePaths = null;
                x.HasMorePlayableFiles = false;
            }
        }

        /// <summary>
        /// Best-effort deletion of the on-disk thumbnail produced by
        /// <see cref="LocalFileCoverProvider"/>. The provider writes either a
        /// .png (RGBA source) or .jpg (no alpha) under the same stem, so we
        /// try both extensions.
        /// </summary>
        internal void TryDeleteLocalCoverThumbnail(int resourceId)
        {
            var pathWithoutExt = _fileManager.GetLocalCoverPathWithoutExtension(resourceId);
            foreach (var ext in new[] { ".png", ".jpg" })
            {
                var path = pathWithoutExt + ext;
                try
                {
                    if (File.Exists(path)) File.Delete(path);
                }
                catch (Exception ex)
                {
                    _logger.LogWarning(ex, "Failed to delete local cover thumbnail {Path}", path);
                }
            }
        }

        public async Task<ResourceFileSystemCache?> RefreshResourceCache(int resourceId, CancellationToken ct)
        {
            var resource = await Get(resourceId, ResourceAdditionalItem.None);
            if (resource == null) return null;

            // Clear existing cache
            var cache = await _resourceCacheOrm.GetByKey(resourceId, true);
            var isNew = cache == null;
            cache ??= new ResourceCacheDbModel { ResourceId = resourceId };

            var uiResource = _uiOptions.Value.Resource;

            // Refresh covers if enabled
            if (!uiResource.DisableCoverCache)
            {
                cache.CoverPaths = null;
                cache.CachedTypes &= ~ResourceCacheType.Covers;

                // Persist the invalidation immediately so the nested Get(...) below
                // doesn't see the previous CachedTypes flag and short-circuit to
                // returning the stale cached cover (LocalFileCoverProvider returns
                // resource.Cache.CoverPaths as soon as the Covers flag is set).
                if (isNew)
                {
                    await _resourceCacheOrm.Add(cache);
                    isNew = false;
                }
                else
                {
                    await _resourceCacheOrm.Update(cache);
                }

                // Wipe the on-disk thumbnail so a re-discovery actually regenerates
                // a fresh image — and so a "no source covers anymore" outcome leaves
                // no stale file behind for next load.
                TryDeleteLocalCoverThumbnail(resourceId);

                var coverResource = await Get(resourceId, ResourceAdditionalItem.Properties);
                var existingCovers = coverResource == null ? null : ManualCoverProvider.SelectCovers(coverResource, _scopeResolver);

                if (existingCovers?.Any() == true)
                {
                    cache.CoverPaths = ResourceCacheExtensions.SerializeCoverPathsForDb(existingCovers);
                    cache.CachedTypes |= ResourceCacheType.Covers;
                }
                else
                {
                    var coverProviders = GetRequiredService<IEnumerable<ICoverProvider>>();
                    var localCoverProvider = coverProviders.FirstOrDefault(p => p.Origin == DataOrigin.FileSystem);
                    if (coverResource != null && localCoverProvider != null && localCoverProvider.AppliesTo(coverResource))
                    {
                        var covers = await localCoverProvider.GetCoversAsync(coverResource, ct);
                        var coverPath = covers?.FirstOrDefault();
                        cache.CoverPaths = coverPath.IsNotEmpty()
                            ? ResourceCacheExtensions.SerializeCoverPathsForDb([coverPath!])
                            : null;
                        cache.CachedTypes |= ResourceCacheType.Covers;
                    }
                    else if (coverResource == null || !coverResource.HasLocalPath)
                    {
                        cache.CoverPaths = null;
                        cache.CachedTypes |= ResourceCacheType.Covers;
                    }
                    // When local filesystem cover discovery is excluded by scope priority, leave
                    // ResourceCacheType.Covers unset rather than recording a false-empty scan, so
                    // re-enabling Synchronization later can still discover the folder's cover.
                }
            }

            // Refresh playable files if enabled
            if (!uiResource.DisablePlayableFileCache)
            {
                cache.PlayableFilePaths = null;
                cache.CachedTypes &= ~ResourceCacheType.PlayableFiles;

                // Persist the invalidation immediately so the nested Get(...) below doesn't see
                // the previous CachedTypes flag and short-circuit to returning the stale cached
                // playable files (LocalFilePlayableItemProvider.GetPlayableItemsAsync returns the
                // cached paths — including a cached "empty" result — as soon as the PlayableFiles
                // flag is set). Mirrors the cover branch above; without it, "refresh cache" can
                // never re-discover playable files for a resource that was cached as empty.
                if (isNew)
                {
                    await _resourceCacheOrm.Add(cache);
                    isNew = false;
                }
                else
                {
                    await _resourceCacheOrm.Update(cache);
                }

                var playableProviders = GetRequiredService<IEnumerable<IPlayableItemProvider>>();
                var localPlayableProvider = playableProviders.FirstOrDefault(p => p.Origin == DataOrigin.FileSystem);
                var playableResource = await Get(resourceId, ResourceAdditionalItem.PlayableItem);
                if (playableResource != null && localPlayableProvider != null && localPlayableProvider.AppliesTo(playableResource))
                {
                    var playableResult = await localPlayableProvider.GetPlayableItemsAsync(playableResource, ct);
                    var playableFiles = playableResult.Items.Select(i => i.Key).ToList();
                    cache.PlayableFilePaths = playableFiles.Any()
                        ? new ListStringValueBuilder(playableFiles).Value
                            ?.SerializeAsStandardValue(StandardValueType.ListString)
                        : null;
                }

                cache.CachedTypes |= ResourceCacheType.PlayableFiles;
            }

            if (isNew)
            {
                await _resourceCacheOrm.Add(cache);
            }
            else
            {
                await _resourceCacheOrm.Update(cache);
            }

            // Announce that this resource's cache was rebuilt. The batch refresh loops
            // through this method, so each resource is published as it finishes; the UI
            // bridge (ResourceChangePushService) aggregates the burst into periodic
            // SignalR pushes so the resource list can reload affected cards without a
            // full re-search. NOTE: do NOT use PublishResourceCoverChanged here — that
            // event triggers ResourceCoverCacheInvalidationService, which would delete
            // the cover cache we just rebuilt.
            ResourceDataChangeEventPublisher.PublishResourcesChanged(
                [resourceId],
                scope: ResourceDataChangeScope.MediaCache);

            return await GetResourceCache(resourceId);
        }

        public async Task RefreshResourcesCache(IReadOnlyCollection<int> resourceIds,
            Func<int, string?, Task>? onProgress, CancellationToken ct)
        {
            var ids = resourceIds.Distinct().ToList();
            var total = ids.Count;
            if (total == 0)
            {
                return;
            }

            var done = 0;
            foreach (var id in ids)
            {
                ct.ThrowIfCancellationRequested();
                try
                {
                    await RefreshResourceCache(id, ct);
                }
                catch (OperationCanceledException)
                {
                    throw;
                }
                catch (Exception e)
                {
                    // One bad resource (missing path, unreadable file, ...) shouldn't abort the
                    // whole batch — log and move on so the rest still get refreshed.
                    _logger.LogError(e, "Failed to refresh cache for resource {ResourceId}", id);
                }

                done++;
                if (onProgress != null)
                {
                    await onProgress((int) (done * 100f / total), $"{done}/{total}");
                }
            }
        }

        public async Task MarkAsNotPlayed(int id)
        {
            await _orm.UpdateByKey(id, r => r.PlayedAt = null);
            ResourceDataChangeEventPublisher.PublishResourceChanged(id);
        }

        public async Task<Resource[]> GetAllGeneratedByMediaLibraryV2(int[]? ids = null, ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None)
        {
            HashSet<int> resourceIds;
            if (ids?.Any() == true)
            {
                resourceIds = await MediaLibraryResourceMappingService.GetResourceIdsByMediaLibraryIds(ids);
            }
            else
            {
                // Get all resources that have at least one media library mapping
                var allMappings = await MediaLibraryResourceMappingService.GetAll();
                resourceIds = allMappings.Select(m => m.ResourceId).ToHashSet();
            }

            if (resourceIds.Count == 0) return [];

            return (await GetAll(r => resourceIds.Contains(r.Id), additionalItems)).ToArray();
        }

        public async Task<List<Resource>> GetByMediaLibraryId(int mediaLibraryId, ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None)
        {
            var mappingService = GetRequiredService<IMediaLibraryResourceMappingService>();
            var mappings = await mappingService.GetByMediaLibraryId(mediaLibraryId);
            var resourceIds = mappings.Select(m => m.ResourceId).Distinct().ToArray();

            if (resourceIds.Length == 0)
            {
                return [];
            }

            return await GetByKeys(resourceIds, additionalItems);
        }

        public async Task<BaseResponse> SetMediaLibraries(int[] resourceIds, int[] mediaLibraryIds)
        {
            if (resourceIds.Length == 0)
            {
                return BaseResponseBuilder.Ok;
            }

            var resources = (await GetByKeys(resourceIds)).ToList();
            if (!resources.Any())
            {
                return BaseResponseBuilder.BuildBadRequest($"Resources [{string.Join(',', resourceIds)}] are not found");
            }

            // Validate all media library IDs exist
            if (mediaLibraryIds.Length > 0)
            {
                var mediaLibraries = await MediaLibraryV2Service.GetAll();
                var existingIds = mediaLibraries.Select(m => m.Id).ToHashSet();
                var invalidIds = mediaLibraryIds.Where(id => !existingIds.Contains(id)).ToList();
                if (invalidIds.Any())
                {
                    return BaseResponseBuilder.BuildBadRequest($"Invalid media library IDs: [{string.Join(',', invalidIds)}]");
                }
            }

            // Replace mappings for each resource
            foreach (var resource in resources)
            {
                await MediaLibraryResourceMappingService.ReplaceMappings(resource.Id, mediaLibraryIds);
            }

            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Puts these resources in exactly these collections — the bulk editor's "set the value",
        /// which for a multi-valued property means replace rather than add.
        /// <para>
        /// Rule membership is untouched: it is not a value anyone can set, and a resource that
        /// matches a rule stays a member whatever this does.
        /// </para>
        /// </summary>
        public async Task<BaseResponse> SetCollections(int[] resourceIds, int[] collectionIds)
        {
            if (resourceIds.Length == 0) return BaseResponseBuilder.Ok;

            var collectionService = _serviceProvider
                .GetService<Modules.Collection.Abstractions.Services.ICollectionService>();
            var mappingService = _serviceProvider
                .GetService<Modules.Collection.Abstractions.Services.ICollectionResourceMappingService>();

            if (collectionService == null || mappingService == null) return BaseResponseBuilder.Ok;

            var all = (await collectionService.GetAll()).Select(c => c.Id).ToHashSet();
            var invalid = collectionIds.Where(id => !all.Contains(id)).ToList();

            if (invalid.Count > 0)
            {
                return BaseResponseBuilder.BuildBadRequest(
                    $"Invalid collection IDs: [{string.Join(',', invalid)}]");
            }

            var wanted = collectionIds.ToHashSet();

            foreach (var resourceId in resourceIds)
            {
                var current = (await mappingService.GetByResourceId(resourceId))
                    .Select(m => m.CollectionId).ToHashSet();

                foreach (var collectionId in wanted.Except(current))
                {
                    await collectionService.AddMembers(collectionId, [resourceId]);
                }

                foreach (var collectionId in current.Except(wanted))
                {
                    await collectionService.RemoveMembers(collectionId, [resourceId]);
                }
            }

            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// When IsBizValue is true, converts bizValue to dbValue via PrepareDbValue and auto-creates options if needed.
        /// </summary>
        private async Task<string?> ConvertBizValueToDbValueIfNeeded(ResourcePropertyValuePutInputModel model)
        {
            if (!model.IsBizValue || !model.IsCustomProperty || model.Value == null)
            {
                return model.Value;
            }

            var customProperty = await _customPropertyService.GetByKey(model.PropertyId);
            var property = customProperty.ToProperty();
            var bizValue = model.Value.DeserializeAsStandardValue(PropertySystem.Property.GetBizValueType(property.Type));
            var (dbValue, propertyChanged) = PropertySystem.Property.ToDbValue(property, bizValue);

            if (propertyChanged)
            {
                customProperty.Options = property.Options;
                await _customPropertyService.Put(customProperty);
            }

            return dbValue?.SerializeAsStandardValue(PropertySystem.Property.GetDbValueType(property.Type));
        }

        public async Task<BaseResponse> PutPropertyValue(int resourceId, ResourcePropertyValuePutInputModel model)
        {
            if (model.IsCustomProperty)
            {
                var dbValue = await ConvertBizValueToDbValueIfNeeded(model);
                var value = (await _customPropertyValueService.GetAllDbModels(x =>
                    x.ResourceId == resourceId && x.PropertyId == model.PropertyId &&
                    x.Scope == (int) PropertyValueScope.Manual)).FirstOrDefault();
                if (value == null)
                {
                    value = new CustomPropertyValueDbModel()
                    {
                        ResourceId = resourceId,
                        PropertyId = model.PropertyId,
                        Value = dbValue,
                        Scope = (int) PropertyValueScope.Manual
                    };
                    return await _customPropertyValueService.AddDbModel(value);
                }
                else
                {
                    value.Value = dbValue;
                    return await _customPropertyValueService.UpdateDbModel(value);
                }
            }
            else
            {
                var property = (ResourceProperty) model.PropertyId;
                switch (property)
                {
                    // case ResourceProperty.RootPath:
                    //     break;
                    // case ResourceProperty.ParentResource:
                    //     break;
                    // case ResourceProperty.Resource:
                    //     break;
                    case ResourceProperty.Introduction:
                    case ResourceProperty.Cover:
                    case ResourceProperty.Rating:
                    case ResourceProperty.Name:
                    {
                        var scopeValue = await _reservedPropertyValueService.GetFirst(x =>
                            x.ResourceId == resourceId && x.Scope == (int) PropertyValueScope.Manual);
                        var noValue = scopeValue == null;
                        scopeValue ??= new ReservedPropertyValue
                        {
                            ResourceId = resourceId,
                            Scope = (int) PropertyValueScope.Manual
                        };

                        ApplyReservedPropertyValue(scopeValue, property, model.Value);

                        var result = noValue
                            ? await _reservedPropertyValueService.Add(scopeValue)
                            : await _reservedPropertyValueService.Update(scopeValue);

                        if (property == ResourceProperty.Cover)
                        {
                            // Publish cover changed event to invalidate cache
                            ResourceDataChangeEventPublisher.PublishResourceCoverChanged([resourceId]);
                        }

                        return result;
                    }
                    // case ResourceProperty.CustomProperty:
                    //     break;
                    // case ResourceProperty.FileName:
                    //     break;
                    // case ResourceProperty.DirectoryPath:
                    //     break;
                    // case ResourceProperty.CreatedAt:
                    //     break;
                    // case ResourceProperty.FileCreatedAt:
                    //     break;
                    // case ResourceProperty.FileModifiedAt:
                    //     break;
                    // case ResourceProperty.Category:
                    //     break;
                    // case ResourceProperty.MediaLibrary:
                    //     break;
                    default:
                        return BaseResponseBuilder.BuildBadRequest("Unknown property");
                }
            }
        }

        public async Task<BaseResponse> BulkPutPropertyValue(int[] resourceIds, ResourcePropertyValuePutInputModel model)
        {
            if (resourceIds.Length == 0)
            {
                return BaseResponseBuilder.Ok;
            }

            if (model.IsCustomProperty)
            {
                var dbValue = await ConvertBizValueToDbValueIfNeeded(model);

                // Get all existing values for these resources and property
                var existingValues = await _customPropertyValueService.GetAllDbModels(x =>
                    resourceIds.Contains(x.ResourceId) && x.PropertyId == model.PropertyId &&
                    x.Scope == (int) PropertyValueScope.Manual);

                var existingByResourceId = existingValues.ToDictionary(v => v.ResourceId);

                // dbValue is already serialized. Domain value range methods serialize again,
                // which turns non-string values (including choice/tag ID lists) into null.
                var toAdd = new List<CustomPropertyValueDbModel>();
                var toUpdate = new List<CustomPropertyValueDbModel>();

                foreach (var resourceId in resourceIds)
                {
                    if (existingByResourceId.TryGetValue(resourceId, out var existing))
                    {
                        // Update existing
                        toUpdate.Add(new CustomPropertyValueDbModel
                        {
                            Id = existing.Id,
                            ResourceId = resourceId,
                            PropertyId = model.PropertyId,
                            Value = dbValue,
                            Scope = (int) PropertyValueScope.Manual
                        });
                    }
                    else
                    {
                        // Add new
                        toAdd.Add(new CustomPropertyValueDbModel
                        {
                            ResourceId = resourceId,
                            PropertyId = model.PropertyId,
                            Value = dbValue,
                            Scope = (int) PropertyValueScope.Manual
                        });
                    }
                }

                if (toAdd.Count > 0)
                {
                    var addResult = await _customPropertyValueService.AddDbModelRange(toAdd);
                    if (addResult.Code != 0)
                    {
                        return addResult;
                    }
                }

                if (toUpdate.Count > 0)
                {
                    var updateResult = await _customPropertyValueService.UpdateDbModelRange(toUpdate);
                    if (updateResult.Code != 0)
                    {
                        return updateResult;
                    }
                }

                return BaseResponseBuilder.Ok;
            }
            else
            {
                // Internal or Reserved properties
                var property = (ResourceProperty) model.PropertyId;
                switch (property)
                {
                    case ResourceProperty.MediaLibraryV2Multi:
                    {
                        var mediaLibraryIds = model.Value?.DeserializeAsStandardValue<List<string>>(StandardValueType.ListString)?
                            .Select(int.Parse).ToArray() ?? [];
                        return await SetMediaLibraries(resourceIds, mediaLibraryIds);
                    }
                    case ResourceProperty.CollectionMulti:
                    {
                        var collectionIds = model.Value
                            ?.DeserializeAsStandardValue<List<string>>(StandardValueType.ListString)
                            ?.Select(int.Parse).ToArray() ?? [];

                        return await SetCollections(resourceIds, collectionIds);
                    }
                    case ResourceProperty.Introduction:
                    case ResourceProperty.Cover:
                    case ResourceProperty.Rating:
                    case ResourceProperty.Name:
                    {
                        // Get all existing scope values for these resources
                        var existingValues = await _reservedPropertyValueService.GetAll(x =>
                            resourceIds.Contains(x.ResourceId) && x.Scope == (int) PropertyValueScope.Manual);

                        var existingByResourceId = existingValues.ToDictionary(v => v.ResourceId);

                        var toAdd = new List<ReservedPropertyValue>();
                        var toUpdate = new List<ReservedPropertyValue>();

                        foreach (var resourceId in resourceIds)
                        {
                            ReservedPropertyValue scopeValue;
                            bool isNew = false;

                            if (existingByResourceId.TryGetValue(resourceId, out var existing))
                            {
                                scopeValue = existing;
                            }
                            else
                            {
                                scopeValue = new ReservedPropertyValue
                                {
                                    ResourceId = resourceId,
                                    Scope = (int) PropertyValueScope.Manual
                                };
                                isNew = true;
                            }

                            ApplyReservedPropertyValue(scopeValue, property, model.Value);

                            if (isNew)
                            {
                                toAdd.Add(scopeValue);
                            }
                            else
                            {
                                toUpdate.Add(scopeValue);
                            }
                        }

                        if (toAdd.Count > 0)
                        {
                            var addResult = await _reservedPropertyValueService.AddRange(toAdd);
                            if (addResult.Code != 0)
                            {
                                return addResult;
                            }
                        }

                        if (toUpdate.Count > 0)
                        {
                            var updateResult = await _reservedPropertyValueService.UpdateRange(toUpdate);
                            if (updateResult.Code != 0)
                            {
                                return updateResult;
                            }
                        }

                        if (property == ResourceProperty.Cover)
                        {
                            // Publish cover changed event to invalidate cache (only for actually changed resources)
                            var changedResourceIds = toAdd.Concat(toUpdate).Select(v => v.ResourceId).ToArray();
                            if (changedResourceIds.Length > 0)
                            {
                                ResourceDataChangeEventPublisher.PublishResourceCoverChanged(changedResourceIds);
                            }
                        }

                        return BaseResponseBuilder.Ok;
                    }
                    default:
                        return BaseResponseBuilder.BuildBadRequest("Unknown property");
                }
            }
        }

        // public async Task<List<Resource>> GetNfoGenerationNeededResources(int[] resourceIds)
        // {
        //     var categories = await _categoryService.GetAll(t => t.GenerateNfo, true);
        //     var categoryIds = categories.Select(t => t.Id).ToHashSet();
        //     var resources = await GetByKeys(resourceIds);
        //     return resources.Where(t => categoryIds.Contains(t.CategoryId)).ToList();
        // }

        // public async Task SaveNfo(Resource resource, bool overwrite, CancellationToken ct = new())
        // {
        //     var nfoFullname = ResourceNfoService.GetFullname(resource);
        //     if (!resource.EnoughToGenerateNfo())
        //     {
        //     	if (File.Exists(nfoFullname))
        //     	{
        //     		File.Delete(nfoFullname);
        //     	}
        //     
        //     	return;
        //     }
        //     
        //     if (!overwrite)
        //     {
        //     	if (File.Exists(nfoFullname))
        //     	{
        //     		return;
        //     	}
        //     }
        //     
        //     var directory = Path.GetDirectoryName(nfoFullname);
        //     if (!Directory.Exists(directory))
        //     {
        //     	return;
        //     }
        //     
        //     var xml = ResourceNfoService.Serialize(resource);
        //     await using (var fs = new FileStream(nfoFullname, FileMode.OpenOrCreate))
        //     {
        //     	fs.Seek(0, SeekOrigin.Begin);
        //     	await using (TextWriter tw = new StreamWriter(fs, Encoding.UTF8, 1024, true))
        //     	{
        //     		await tw.WriteAsync(xml);
        //     	}
        //     
        //     	fs.SetLength(fs.Position);
        //     }
        //     
        //     File.SetAttributes(nfoFullname, File.GetAttributes(nfoFullname) | FileAttributes.Hidden);
        // }

        // private const string NfoGenerationTaskName = $"{nameof(ResourceService)}:NfoGeneration";
        //
        // public async Task TryToGenerateNfoInBackground()
        // {
        //     if (!_backgroundTaskManager.IsRunningByName(NfoGenerationTaskName))
        //     {
        //         var categories = await _categoryService.GetAll(t => t.GenerateNfo, true);
        //         if (categories.Any())
        //         {
        //             _backgroundTaskHelper.RunInNewScope<ResourceService>(NfoGenerationTaskName,
        //                 async (service, task) => await service.StartGeneratingNfo(task));
        //         }
        //     }
        // }

        // public async Task RunBatchSaveNfoBackgroundTask(int[] resourceIds, string backgroundTaskName, bool overwrite)
        // {
        // var resources = await GetNfoGenerationNeededResources(resourceIds);
        // if (resources.Any())
        // {
        // 	_backgroundTaskHelper.RunInNewScope<ResourceService>(backgroundTaskName, async (service, task) =>
        // 	{
        // 		for (var i = 0; i < resources.Count; i++)
        // 		{
        // 			var resource = resources[i];
        // 			await service.SaveNfo(resource, overwrite, task.Cts.Token);
        // 			task.Percentage = (i + 1) * 100 / resources.Count;
        // 		}
        //
        // 		return BaseResponseBuilder.Ok;
        // 	}, BackgroundTaskLevel.Critical);
        // }
        // }

        // public async Task<BaseResponse> StartGeneratingNfo(BackgroundTask task)
        // {
        //     var categories = await _categoryService.GetAll();
        //     var totalCount = 0;
        //     var doneCount = 0;
        //     foreach (var c in categories)
        //     {
        //         task.Cts.Token.ThrowIfCancellationRequested();
        //         var category = await _categoryService.GetByKey(c.Id);
        //         if (category.GenerateNfo)
        //         {
        //             var resources = await GetAll(r => r.CategoryId == c.Id, ResourceAdditionalItem.All);
        //             totalCount += resources.Count;
        //             foreach (var r in resources)
        //             {
        //                 task.Cts.Token.ThrowIfCancellationRequested();
        //                 await SaveNfo(r, false, task.Cts.Token);
        //                 doneCount++;
        //                 task.Percentage = doneCount * 100 / totalCount;
        //             }
        //         }
        //     }
        //
        //     await _optionsManager.SaveAsync(t => t.LastNfoGenerationDt = DateTime.Now);
        //     return BaseResponseBuilder.Ok;
        // }

        // public async Task<BaseResponse> Patch(int id, ResourceUpdateRequestModel model)
        // {
        //     throw new NotImplementedException();
        // }

        public async Task<BaseResponse> Play(int resourceId, string file)
        {
            var resource = await Get(resourceId, ResourceAdditionalItem.None);
            if (resource == null)
            {
                return BaseResponseBuilder.NotFound;
            }

            var playedByCustomPlayer = false;

            // Use ResourceProfile to get effective player options
            var playerOptions = await ResourceProfileService.GetEffectivePlayerOptions(resource);
            if (playerOptions?.Players != null && playerOptions.Players.Count > 0)
            {
                var fileExtension = Path.GetExtension(file);
                var player =
                    playerOptions.Players.FirstOrDefault(p => p.Extensions?.Contains(fileExtension, StringComparer.OrdinalIgnoreCase) == true) ??
                    playerOptions.Players.FirstOrDefault(x => x.Extensions?.Any() != true);
                if (player != null)
                {
                    var cmd = player.Command;
                    _ = Task.Run(async () =>
                    {
                        // Replace placeholders with proper escaping
                        // If placeholder is already quoted (e.g., "{0}" or '{0}'), only escape inner quotes
                        // Otherwise, add quotes around the value
                        var template = string.IsNullOrEmpty(cmd) ? "{0}" : cmd;
                        var escapedFile = file.Replace("\"", "\\\"");
                        var args = Regex.Replace(template, @"([""']?)\{(\d+)\}([""']?)", match =>
                        {
                            var prefix = match.Groups[1].Value;
                            var suffix = match.Groups[3].Value;
                            var alreadyQuoted = (prefix == "\"" && suffix == "\"") || (prefix == "'" && suffix == "'");
                            return alreadyQuoted
                                ? $"{prefix}{escapedFile}{suffix}"
                                : $"\"{escapedFile}\"";
                        });
                        await Cli.Wrap(player.ExecutablePath)
                            .WithArguments(args)
                            .ExecuteAsync();
                    });
                    playedByCustomPlayer = true;
                }
            }

            if (!playedByCustomPlayer)
            {
                await _systemPlayer.Play(file);
            }

            var now = DateTime.Now;
            await _orm.UpdateByKey(resourceId, r => r.PlayedAt = now);
            await _playHistoryService.Add(new PlayHistoryDbModel
                {ResourceId = resourceId, Item = file, PlayedAt = now});

            return BaseResponseBuilder.Ok;
        }

        public async Task<BaseResponse> PlayItem(int resourceId, DataOrigin origin, string key)
        {
            var resource = await Get(resourceId, ResourceAdditionalItem.None);
            if (resource == null)
                return BaseResponseBuilder.NotFound;

            var playableItemProviderService = GetRequiredService<IPlayableItemProviderService>();

            try
            {
                await playableItemProviderService.PlayAsync(resource, origin, key, CancellationToken.None);
            }
            catch (PlayerSelectionException ex)
            {
                return new PlaybackUnavailableResponse(ex.Reason, ex.Message);
            }
            catch (Exception ex)
            {
                // Most play failures are user-environment issues (file moved,
                // shortcut broken, codec missing, ...). Logging them as
                // Warning keeps the BaseResponse user-facing without
                // sending each click to Sentry. A real backend bug here
                // would still surface via the BadRequest body.
                _logger.LogWarning(ex, "Failed to play item from {Origin} for resource {ResourceId}", origin, resourceId);
                return BaseResponseBuilder.BuildBadRequest($"Failed to play: {ex.Message}");
            }

            var now = DateTime.Now;
            await _orm.UpdateByKey(resourceId, r => r.PlayedAt = now);
            await _playHistoryService.Add(new PlayHistoryDbModel
                { ResourceId = resourceId, Item = $"{origin}:{key}", PlayedAt = now });

            return BaseResponseBuilder.Ok;
        }

        public async Task MarkPlayed(IReadOnlyDictionary<int, string> playedItemsByResourceId)
        {
            var now = DateTime.Now;
            foreach (var (resourceId, item) in playedItemsByResourceId)
            {
                await _orm.UpdateByKey(resourceId, r => r.PlayedAt = now);
                await _playHistoryService.Add(new PlayHistoryDbModel
                    { ResourceId = resourceId, Item = item, PlayedAt = now });
            }
        }

        public async Task<BaseResponse> ChangeMediaLibrary(int[] ids, int mediaLibraryId, Dictionary<int, string>? newPaths = null)
        {
            // Verify media library exists
            var library = await MediaLibraryV2Service.Get(mediaLibraryId);
            if (library == null)
            {
                return BaseResponseBuilder.NotFound;
            }

            // Update paths if provided
            if (newPaths?.Any() == true)
            {
                var resources = await _orm.GetByKeys(ids);
                foreach (var resource in resources)
                {
                    var newPath = newPaths.GetValueOrDefault(resource.Id);
                    if (newPath.IsNotEmpty())
                    {
                        resource.Path = newPath.StandardizePath()!;
                    }
                }
                await _orm.UpdateRange(resources);
            }

            // Update media library mappings using the new service
            foreach (var resourceId in ids)
            {
                await MediaLibraryResourceMappingService.ReplaceMappings(resourceId, [mediaLibraryId]);
            }

            await MediaLibraryV2Service.RefreshResourceCount(mediaLibraryId);

            // Path and membership are both indexed (Filename/DirectoryPath/RootPath and
            // MediaLibraryV2Multi); without this the search index, profile index and UI push
            // silently go stale — ChangePath below is the reference pattern.
            ResourceDataChangeEventPublisher.PublishResourcesChanged(ids);

            return BaseResponseBuilder.Ok;
        }

        public async Task<BaseResponse> ChangePath(int[] ids, Dictionary<int, string> newPaths, bool publishChange = true,
            Dictionary<int, string>? expectedPaths = null)
        {
            if (expectedPaths != null)
                return await ChangePathWithExpectedPaths(ids, newPaths, expectedPaths, publishChange);

            var resources = await _orm.GetByKeys(ids);
            if (resources == null)
            {
                return BaseResponseBuilder.NotFound;
            }

            var resourcesToBeChanged = new List<ResourceDbModel>();
            
            foreach (var resource in resources)
            {
                if (newPaths.TryGetValue(resource.Id, out var newPath) && newPath.IsNotEmpty())
                {
                    var standardizedPath = newPath.StandardizePath()!;
                    if (resource.Path != standardizedPath)
                    {
                        resourcesToBeChanged.Add(resource);
                    }
                }
            }

            if (!resourcesToBeChanged.Any())
            {
                return BaseResponseBuilder.Ok;
            }

            foreach (var resource in resourcesToBeChanged)
            {
                if (newPaths.TryGetValue(resource.Id, out var newPath) && newPath.IsNotEmpty())
                {
                    resource.Path = newPath.StandardizePath()!;
                }
            }

            await _orm.UpdateRange(resourcesToBeChanged);
            if (publishChange)
                ResourceDataChangeEventPublisher.PublishResourcesChanged(resourcesToBeChanged.Select(r => r.Id));

            return BaseResponseBuilder.Ok;
        }

        private async Task<BaseResponse> ChangePathWithExpectedPaths(int[] ids, Dictionary<int, string> newPaths,
            Dictionary<int, string> expectedPaths, bool publishChange)
        {
            var uniqueIds = ids.Distinct().ToArray();
            if (uniqueIds.Any(id => !expectedPaths.ContainsKey(id) ||
                                    !newPaths.TryGetValue(id, out var path) || path.IsNullOrEmpty()))
                return BaseResponseBuilder.Build(ResponseCode.Conflict, "sourceLocationChanged");

            var destinations = uniqueIds.ToDictionary(id => id, id => newPaths[id].StandardizePath()!);
            var db = GetRequiredService<BakabaseDbContext>();
            await using var transaction = await db.Database.BeginTransactionAsync();
            // Read the database, not the full-memory cache: another operation may have changed
            // a resource while this move was suspended. All descendants must pass together.
            var current = await db.ResourcesV2.AsNoTracking().Where(r => Enumerable.Contains(uniqueIds, r.Id)).ToListAsync();
            if (current.Count != uniqueIds.Length || current.Any(r =>
                    r.Path != expectedPaths[r.Id] && r.Path != destinations[r.Id]))
                return BaseResponseBuilder.Build(ResponseCode.Conflict, "sourceLocationChanged");

            var changedIds = current.Where(r => r.Path != destinations[r.Id]).Select(r => r.Id).ToArray();
            foreach (var id in uniqueIds)
            {
                var expected = expectedPaths[id];
                var destination = destinations[id];
                var affected = await db.ResourcesV2.Where(r => r.Id == id &&
                        (r.Path == expected || r.Path == destination))
                    .ExecuteUpdateAsync(s => s.SetProperty(r => r.Path, destination));
                if (affected != 1)
                    return BaseResponseBuilder.Build(ResponseCode.Conflict, "sourceLocationChanged");
            }

            await transaction.CommitAsync();
            _orm.ClearCache();
            if (publishChange && changedIds.Length > 0)
                ResourceDataChangeEventPublisher.PublishResourcesChanged(changedIds);
            return BaseResponseBuilder.Ok;
        }

        // SQLite serializes the counter updates. Keep the corresponding cache writes in the
        // same order across request scopes, without holding the gate while the index catches up.
        private static readonly SemaphoreSlim LikeCountWriteGate = new(1, 1);

        public Task<int?> ChangeLikeCount(int id, bool reset) =>
            UpdateLikeCount(id, s => s.SetProperty(r => r.LikeCount, r => reset ? 0 : r.LikeCount + 1));

        public Task<int?> DecrementLikeCount(int id) =>
            UpdateLikeCount(id, s => s.SetProperty(r => r.LikeCount, r => r.LikeCount > 0 ? r.LikeCount - 1 : 0));

        private async Task<int?> UpdateLikeCount(
            int id,
            Expression<Func<Microsoft.EntityFrameworkCore.Query.SetPropertyCalls<ResourceDbModel>,
                Microsoft.EntityFrameworkCore.Query.SetPropertyCalls<ResourceDbModel>>> updateExpression)
        {
            int count;
            await LikeCountWriteGate.WaitAsync();
            try
            {
                await using var transaction = await DbContext.Database.BeginTransactionAsync();
                var row = DbContext.ResourcesV2.Where(r => r.Id == id);
                // Do the arithmetic in SQLite, including when two clients update the same resource.
                var changed = await row.ExecuteUpdateAsync(updateExpression);
                if (changed == 0) return null;
                count = await row.Select(r => r.LikeCount).SingleAsync();
                await transaction.CommitAsync();

                if (await _orm.GetByKey(id, asNoTracking: false) is { } cached)
                    cached.LikeCount = count;
            }
            finally
            {
                LikeCountWriteGate.Release();
            }
            await PublishInteractionChanges(
                [id],
                new Dictionary<int, ResourceChangePatch> { [id] = new(LikeCount: count) });
            return count;
        }

        public async Task MarkSeenInList(int[] ids, Guid? listSessionId = null)
        {
            if (ids.Length == 0) return;
            // Select and mark under the same write transaction. Overlapping reports only
            // invalidate the resources that really transitioned from unseen to seen.
            await using var transaction = await DbContext.Database.BeginTransactionAsync();
            var unseen = DbContext.ResourcesV2.Where(r => Enumerable.Contains(ids, r.Id) && r.FirstSeenInListSessionId == null);
            var changed = await unseen.Select(r => r.Id).ToArrayAsync();
            if (changed.Length == 0) return;
            var session = listSessionId ?? Guid.Empty;
            await unseen.ExecuteUpdateAsync(s => s.SetProperty(r => r.FirstSeenInListSessionId, session));
            await transaction.CommitAsync();

            foreach (var cached in await _orm.GetByKeys(changed, asNoTracking: false))
                cached.FirstSeenInListSessionId = session;
            var patches = changed.ToDictionary(id => id, _ => new ResourceChangePatch(SeenInList: true));
            await PublishInteractionChanges(changed, patches);
        }

        private async Task PublishInteractionChanges(
            int[] ids,
            IReadOnlyDictionary<int, ResourceChangePatch>? patches = null)
        {
            var index = ResourceSearchIndexService;
            ResourceDataChangeEventPublisher.PublishResourcesChanged(
                ids,
                showIndexNotification: false,
                scope: ResourceDataChangeScope.Interaction,
                patches: patches);
            try
            {
                await index.WaitForPendingUpdatesAsync();
            }
            catch (InvalidOperationException e) when (!index.IsReady)
            {
                // A failed index switches searches to the full-scan fallback. The database
                // change already committed, so reporting a failed like could duplicate it on retry.
                _logger.LogWarning(e, "Resource interaction saved while the search index was unavailable");
            }
        }

        public async Task Pin(int id, bool pin)
        {
            await _orm.UpdateByKey(id, r =>
            {
                if (pin)
                {
                    r.Tags |= ResourceTag.Pinned;
                }
                else
                {
                    r.Tags &= ~ResourceTag.Pinned;
                }
            });
            ResourceDataChangeEventPublisher.PublishResourceChanged(id);
        }

        public async Task<List<int>> GetConflictingResourceIds(int resourceId)
        {
            var conflictIds = new HashSet<int>();

            // 1. Find conflicts by overlapping source links
            var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();
            var sourceLinkConflicts = await sourceLinkService.FindConflictingResourceIds(resourceId);
            foreach (var id in sourceLinkConflicts)
            {
                conflictIds.Add(id);
            }

            conflictIds.UnionWith(await GetRequiredService<IResourceExternalIdentityService>()
                .FindConflictingResourceIds(resourceId));

            // 2. Find conflicts by same Path
            var resource = await _orm.GetByKey(resourceId);
            if (resource != null && !string.IsNullOrEmpty(resource.Path))
            {
                var allResources = await _orm.GetAll(r => r.Id != resourceId, false);
                var pathConflicts = allResources
                    .Where(r => !string.IsNullOrEmpty(r.Path) &&
                                string.Equals(r.Path, resource.Path, StringComparison.OrdinalIgnoreCase))
                    .Select(r => r.Id);
                foreach (var id in pathConflicts)
                {
                    conflictIds.Add(id);
                }
            }

            return conflictIds.ToList();
        }

        public async Task MergeResources(ResourceMergeInputModel model)
        {
            var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();

            // 1. Collect all source links from merge-source resources and add to target
            var mergeSourceIds = model.SourceResourceIds.Concat([model.TargetResourceId]).Distinct().ToArray();
            var sourceLinks = await sourceLinkService.GetByResourceIds(mergeSourceIds);
            await sourceLinkService.EnsureLinks(model.TargetResourceId, sourceLinks);

            var identityService = GetRequiredService<IResourceExternalIdentityService>();
            var identities = await identityService.GetByResourceIdsGrouped(mergeSourceIds);
            await identityService.EnsureIdentities(model.TargetResourceId, identities.Values.SelectMany(x => x));

            // 2. Transfer media library mappings from source resources to target
            var mappingService = MediaLibraryResourceMappingService;
            var sourceMappings = await mappingService.GetByResourceIds(model.SourceResourceIds);
            if (sourceMappings.Count > 0)
            {
                var targetMappings = sourceMappings
                    .Select(m => (model.TargetResourceId, m.MediaLibraryId))
                    .Distinct()
                    .ToList();
                await mappingService.EnsureMappingsRange(targetMappings);
            }

            // 3. Delete source resources and explicitly-deleted resources
            // Note: Property value selections should be applied via separate PutPropertyValue calls
            // before calling merge.
            var idsToDelete = model.SourceResourceIds
                .Concat(model.DeleteResourceIds)
                .Where(id => id != model.TargetResourceId)
                .Distinct()
                .ToArray();

            if (idsToDelete.Length > 0)
            {
                await DeleteRelatedData(idsToDelete.ToList());
                await MergeInteractionHistoryAndRemoveRows(model, idsToDelete);
                await CompleteResourceRemoval(idsToDelete);
                await PublishInteractionChanges([model.TargetResourceId]);
            }
        }

        private async Task MergeInteractionHistoryAndRemoveRows(ResourceMergeInputModel model, int[] idsToDelete)
        {
            // A retry after commit cannot count a source twice: its activity and its row
            // move together. Explicitly discarded rows contribute nothing to the survivor.
            await LikeCountWriteGate.WaitAsync();
            try
            {
                await using var transaction = await DbContext.Database.BeginTransactionAsync();
                var sourceIds = model.SourceResourceIds;
                var sources = await DbContext.ResourcesV2
                    .Where(r => Enumerable.Contains(sourceIds, r.Id) && r.Id != model.TargetResourceId)
                    .Select(r => new {r.LikeCount, r.FirstSeenInListSessionId}).ToListAsync();
                var target = DbContext.ResourcesV2.Where(r => r.Id == model.TargetResourceId);
                var current = await target.Select(r => new {r.LikeCount, r.FirstSeenInListSessionId}).SingleAsync();
                var count = checked(current.LikeCount + sources.Sum(r => r.LikeCount));
                var seen = current.FirstSeenInListSessionId ??
                    sources.Select(r => r.FirstSeenInListSessionId).FirstOrDefault(id => id.HasValue);
                if (count != current.LikeCount || seen != current.FirstSeenInListSessionId)
                {
                    await target.ExecuteUpdateAsync(s => s.SetProperty(r => r.LikeCount, count)
                        .SetProperty(r => r.FirstSeenInListSessionId, seen));
                }
                await DbContext.ResourcesV2.Where(r => Enumerable.Contains(idsToDelete, r.Id)).ExecuteDeleteAsync();
                await transaction.CommitAsync();
                _orm.ClearCache();
            }
            finally
            {
                LikeCountWriteGate.Release();
            }
        }

        private async Task DeleteRelatedData(List<int> ids)
        {
            await _customPropertyValueService.RemoveAll(x => ids.Contains(x.ResourceId));
            var sourceLinkService = GetRequiredService<IResourceSourceLinkService>();
            await sourceLinkService.DeleteByResourceIds(ids);
            await GetRequiredService<IResourceExternalIdentityService>().DeleteByResourceIds(ids);
            var scopePreferenceService = GetRequiredService<IPropertyValueScopePreferenceService>();
            await scopePreferenceService.RemoveByResourceIds(ids);
            // Leads are keyed by ResourceId with no FK, like the cache row below. Left behind they
            // would hold their link's unique index hostage, so the same link could never be
            // attached to anything again.
            var acquisitionLeadService = GetRequiredService<IAcquisitionLeadService>();
            await acquisitionLeadService.DeleteByResourceIds(ids);

            // Collection memberships are keyed by ResourceId with no FK too. One left behind would
            // count towards a collection's rate forever, for something that no longer exists.
            await GetRequiredService<Bakabase.Modules.Collection.Abstractions.Services
                .ICollectionResourceMappingService>().RemoveByResourceIds(ids);

            // A pending "are these two the same?" naming a resource that is gone can never be
            // answered, and its unique index would keep the pair from ever being raised again.
            if (_serviceProvider.GetService<IResourceMatchSuggestionService>() is { } matchSuggestionService)
            {
                await matchSuggestionService.DeleteByResourceIds(ids);
            }

            // Acquisition tasks are keyed the same way. One left behind would keep showing on the
            // acquisitions page as something being got for a resource that is gone.
            await DbContext.Set<Bakabase.Modules.Acquisition.Abstractions.Models.Db.AcquisitionTaskDbModel>()
                .Where(t => t.ResourceId != null && ids.Contains(t.ResourceId.Value))
                .ExecuteDeleteAsync();

            // The cache row is keyed by ResourceId with no FK, so it survives the resource
            // unless we drop it here. Leftovers are not just dead weight: PlayRandomResource
            // picks from this table, and a row pointing at a deleted resource used to make
            // "random play" fail with a 404.
            await _resourceCacheOrm.RemoveAll(c => ids.Contains(c.ResourceId));
            foreach (var id in ids)
            {
                TryDeleteLocalCoverThumbnail(id);
            }
        }

        public string BuildDisplayNameForResource(Resource resource, string template,
            (string Left, string Right)[] wrappers)
        {
            var segments = BuildDisplayNameSegmentsForResource(resource, template, wrappers);
            var displayName = string.Join("", segments.Select(a => a.Text));
            return displayName.IsNullOrEmpty() ? resource.FileName : displayName;
        }

        // Localized "{property name}" placeholders for builtin display-name properties. The
        // localization is culture-stable within a request and ResourceService is scoped, so it is
        // resolved once per scope and reused across resources.
        private Dictionary<BuiltinPropertyForDisplayName, string>? _builtinPropertyKeyMap;

        private Dictionary<BuiltinPropertyForDisplayName, string> BuiltinPropertyKeyMap =>
            _builtinPropertyKeyMap ??= SpecificEnumUtils<BuiltinPropertyForDisplayName>.Values
                .ToDictionary(b => b, b => $"{{{_propertyLocalizer.BuiltinPropertyName((ResourceProperty)b)}}}");

        public Segment[] BuildDisplayNameSegmentsForResource(Resource resource, string template, (string Left, string Right)[] wrappers)
        {
            var matcherPropertyMap = resource.Properties?.GetValueOrDefault((int)PropertyPool.Custom)?
                .GroupBy(d => d.Value.Name)
                .ToDictionary(g => $"{{{g.Key}}}", g =>
                {
                    var first = g.First();
                    return (Id: first.Key, Property: first.Value);
                }) ?? [];

            var replacements = new Dictionary<string, string?>(matcherPropertyMap.Count + BuiltinPropertyKeyMap.Count);

            foreach (var kv in matcherPropertyMap)
            {
                var value = _scopeResolver.Resolve(resource, PropertyPool.Custom, kv.Value.Id)?.BizValue;
                if (value != null)
                {
                    var stdValueHandler = StandardValueSystem.GetHandler(kv.Value.Property.BizValueType);
                    replacements[kv.Key] = stdValueHandler.BuildDisplayValue(value);
                }
                else
                {
                    replacements[kv.Key] = null;
                }
            }

            foreach (var (b, key) in BuiltinPropertyKeyMap)
            {
                replacements[key] = b switch
                {
                    BuiltinPropertyForDisplayName.Filename => resource.FileName,
                    BuiltinPropertyForDisplayName.Name => GetReservedNameForDisplayName(resource),
                    _ => throw new ArgumentOutOfRangeException()
                };
            }

            return ResourceUtils.SplitDisplayNameTemplateIntoSegments(template, replacements, wrappers);
        }

        // The scope resolver applies property > resource > profile > global priority and skips
        // empty scopes (see IPropertyValueScopeResolver).
        private string? GetReservedNameForDisplayName(Resource resource) =>
            _scopeResolver.Resolve(resource, PropertyPool.Reserved, (int)ResourceProperty.Name)?.BizValue as string;

        // Deserializes a serialized standard value and writes it to the matching reserved-property column.
        private static void ApplyReservedPropertyValue(ReservedPropertyValue scopeValue, ResourceProperty property,
            string? serializedValue)
        {
            object? value = property switch
            {
                ResourceProperty.Introduction => serializedValue?.DeserializeAsStandardValue<string>(
                    StandardValueType.String),
                ResourceProperty.Rating => serializedValue?.DeserializeAsStandardValue<decimal>(
                    StandardValueType.Decimal),
                ResourceProperty.Cover => serializedValue?.DeserializeDbValueAsStandardValue<List<string>>(
                    PropertyType.Attachment),
                ResourceProperty.Name => serializedValue?.DeserializeAsStandardValue<string>(
                    StandardValueType.String),
                _ => throw new ArgumentOutOfRangeException(nameof(property), property, null)
            };
            scopeValue.SetValue((ReservedProperty)property, value);
        }

        public async Task<(List<Resource> Ancestors, int ChildrenCount)> GetHierarchyContext(int resourceId)
        {
            // First, get the target resource to find its parent chain
            var resource = await _orm.GetByKey(resourceId);
            if (resource == null)
            {
                return ([], 0);
            }

            // Collect all ancestor IDs by traversing the parent chain
            var ancestorIds = new List<int>();
            var visitedIds = new HashSet<int> { resourceId }; // Prevent infinite loops
            var currentParentId = resource.ParentId;

            // First pass: collect all parent IDs
            while (currentParentId.HasValue && !visitedIds.Contains(currentParentId.Value))
            {
                ancestorIds.Add(currentParentId.Value);
                visitedIds.Add(currentParentId.Value);

                var parent = await _orm.GetByKey(currentParentId.Value);
                currentParentId = parent?.ParentId;
            }

            // Batch fetch all ancestors in one query
            List<Resource> ancestors = [];
            if (ancestorIds.Count > 0)
            {
                var ancestorDbModels = await _orm.GetByKeys(ancestorIds.ToArray());
                var ancestorMap = ancestorDbModels.ToDictionary(a => a.Id);

                // Convert to domain models (minimal, no additional items needed)
                var domainModels = await ToDomainModel(ancestorDbModels, ResourceAdditionalItem.None);
                var domainMap = domainModels.ToDictionary(d => d.Id);

                // Build ordered ancestor list (from root to immediate parent)
                ancestors = ancestorIds
                    .Select(id => domainMap.GetValueOrDefault(id))
                    .Where(a => a != null)
                    .Reverse()
                    .ToList()!;
            }

            // Count children
            var childrenCount = await _orm.Count(r => r.ParentId == resourceId);

            return (ancestors, childrenCount);
        }
    }
}
