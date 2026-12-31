using Bakabase.Abstractions.Exceptions;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Abstractions.Services;
using Bakabase.Modules.Property;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.StandardValue.Abstractions.Services;
using Bootstrap.Components.Tasks;
using Bootstrap.Extensions;
using DotNext.Collections.Generic;
using Microsoft.Extensions.Logging;
using IEnhancer = Bakabase.Modules.Enhancer.Abstractions.Components.IEnhancer;
using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using Bakabase.Abstractions.Components.Tracing;
using Bakabase.Abstractions.Models.Domain.Options;
using Bakabase.Modules.AI.Components.Enhancer;
using Bakabase.Modules.Enhancer.Components;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.Enhancer.Services
{
    public class EnhancerService : IEnhancerService
    {
        private readonly ICustomPropertyService _customPropertyService;
        private readonly IResourceService _resourceService;
        private readonly IReservedPropertyValueService _reservedPropertyValueService;
        private readonly ICustomPropertyValueService _customPropertyValueService;
        private readonly IEnhancementService _enhancementService;
        private readonly IStandardValueService _standardValueService;
        private readonly IEnhancerDescriptors _enhancerDescriptors;
        private readonly IEnhancerLocalizer _enhancerLocalizer;
        private readonly IPropertyLocalizer _propertyLocalizer;
        private readonly Dictionary<int, IEnhancer> _enhancers;
        private readonly ILogger<EnhancerService> _logger;
        private readonly IEnhancementRecordService _enhancementRecordService;
        private readonly IServiceProvider _serviceProvider;
        private readonly IPropertyService _propertyService;
        private readonly IResourceProfileService _resourceProfileService;
        private readonly BakaTracingContext _tracingContext;
        private readonly IEnhancementPostProcessor? _postProcessor;

        public EnhancerService(ICustomPropertyService customPropertyService, IResourceService resourceService,
            ICustomPropertyValueService customPropertyValueService,
            IEnhancementService enhancementService,
            IStandardValueService standardValueService, IEnhancerLocalizer enhancerLocalizer,
            IEnhancerDescriptors enhancerDescriptors, IEnumerable<IEnhancer> enhancers, ILogger<EnhancerService> logger, IEnhancementRecordService enhancementRecordService, IReservedPropertyValueService reservedPropertyValueService,
            IPropertyLocalizer propertyLocalizer, IServiceProvider serviceProvider, IPropertyService propertyService,
            IResourceProfileService resourceProfileService, BakaTracingContext tracingContext,
            IEnhancementPostProcessor? postProcessor = null)
        {
            _customPropertyService = customPropertyService;
            _resourceService = resourceService;
            _customPropertyValueService = customPropertyValueService;
            _enhancementService = enhancementService;
            _standardValueService = standardValueService;
            _enhancerLocalizer = enhancerLocalizer;
            _enhancerDescriptors = enhancerDescriptors;
            _logger = logger;
            _enhancementRecordService = enhancementRecordService;
            _reservedPropertyValueService = reservedPropertyValueService;
            _propertyLocalizer = propertyLocalizer;
            _serviceProvider = serviceProvider;
            _propertyService = propertyService;
            _resourceProfileService = resourceProfileService;
            _tracingContext = tracingContext;
            _postProcessor = postProcessor;
            _enhancers = enhancers.ToDictionary(d => d.Id, d => d);
        }

        protected async Task<Dictionary<Enhancement, EnhancerTargetFullOptions>> PrepareEnhancementOptions(
            List<Enhancement> enhancements, Dictionary<int, Resource> resourceMap,
            Dictionary<int, CustomProperty> propertyMap,
            Dictionary<int, List<EnhancerFullOptions>>? preparedOptions = null)
        {
            var enhancerIds = enhancements.Select(s => s.EnhancerId).ToHashSet();

            // Use ResourceProfileService to get enhancer options for all resources
            var resourceEnhancerOptionsMap = preparedOptions ?? await _resourceProfileService.GetEffectiveEnhancerOptionsForResources(resourceMap.Values);

            // Build a map from resource ID to enhancer options map
            var resourceIdEnhancerOptionsMap = resourceEnhancerOptionsMap.ToDictionary(
                kvp => kvp.Key,
                kvp => kvp.Value.ToDictionary(x => x.EnhancerId, x => x));

            var enhancementTargetOptionsMap = new Dictionary<Enhancement, EnhancerTargetFullOptions>();
            foreach (var enhancement in enhancements)
            {
                var resource = resourceMap.GetValueOrDefault(enhancement.ResourceId);
                if (resource == null)
                {
                    continue;
                }

                // Get enhancer options from ResourceProfile
                EnhancerFullOptions? efo = null;
                if (resourceIdEnhancerOptionsMap.TryGetValue(resource.Id, out var enhancerOptionsMap))
                {
                    efo = enhancerOptionsMap.GetValueOrDefault(enhancement.EnhancerId);
                }

                var targetOptionsGroup = efo?.TargetOptions
                    ?.Where(x => x.Target == enhancement.Target).ToArray();

                if (targetOptionsGroup?.Any() != true)
                {
                    continue;
                }

                var targetDescriptor = _enhancerDescriptors[enhancement.EnhancerId][enhancement.Target];
                var targetOptions = targetOptionsGroup.FirstOrDefault(x => string.IsNullOrEmpty(x.DynamicTarget));
                if (!string.IsNullOrEmpty(enhancement.DynamicTarget))
                {
                    if (targetDescriptor.IsDynamic)
                    {
                        targetOptions = targetOptionsGroup.FirstOrDefault(x => x.DynamicTarget == enhancement.DynamicTarget);
                    }
                    else
                    {
                        throw new DevException(
                            $"Found dynamic target {enhancement.DynamicTarget} for a static target: {targetDescriptor.Id}:{targetDescriptor.Name} in enhancer:{_enhancerDescriptors[enhancement.EnhancerId].Name}");
                    }
                }

                if (targetOptions == null)
                {
                    continue;
                }

                // A dynamic target exists as soon as it is named (a regex capture group, an
                // AI field) — binding it to a property is a separate step the user may not
                // have taken yet. Nothing to write until they do.
                if ((int) targetOptions.PropertyPool <= 0 || targetOptions.PropertyId <= 0)
                {
                    continue;
                }

                enhancementTargetOptionsMap[enhancement] = targetOptions;
            }

            return enhancementTargetOptionsMap;
        }

        public async Task<int> ClearEmptyEnhancementRecords(IReadOnlyCollection<int> resourceIds,
            CancellationToken ct)
        {
            if (resourceIds.Count == 0)
            {
                return 0;
            }

            var ids = resourceIds.Distinct().ToList();
            var records = await _enhancementRecordService.GetAll(r =>
                ids.Contains(r.ResourceId) && r.Status == EnhancementRecordStatus.ContextApplied);
            if (records.Count == 0)
            {
                return 0;
            }

            var enhancements = await _enhancementService.GetAll(e => ids.Contains(e.ResourceId));
            var producedSomething = enhancements.Select(e => (e.ResourceId, e.EnhancerId)).ToHashSet();

            var emptyRecords = records
                .Where(r => !producedSomething.Contains((r.ResourceId, r.EnhancerId)))
                .ToList();
            if (emptyRecords.Count == 0)
            {
                return 0;
            }

            var map = emptyRecords
                .GroupBy(r => r.ResourceId)
                .ToDictionary(g => g.Key, g => g.Select(r => r.EnhancerId).ToHashSet());
            await _enhancementRecordService.DeleteByResourceAndEnhancers(map);

            _logger.LogInformation(
                "Cleared {Count} empty enhancement records across {ResourceCount} resources so their enhancers run again",
                emptyRecords.Count, map.Count);

            return emptyRecords.Count;
        }

        public Task ApplyEnhancementsToResources(Dictionary<int, HashSet<int>> resourceIdEnhancerIdsMap,
            List<Enhancement> enhancements, CancellationToken ct) =>
            ApplyEnhancementsCore(resourceIdEnhancerIdsMap, enhancements, null, ct);

        public Task ApplyPreparedEnhancementsToResource(int resourceId, EnhancerFullOptions options,
            List<Enhancement> enhancements, CancellationToken ct) =>
            ApplyEnhancementsCore(new() {[resourceId] = [options.EnhancerId]}, enhancements,
                new() {[resourceId] = [options]}, ct);

        private async Task ApplyEnhancementsCore(Dictionary<int, HashSet<int>> resourceIdEnhancerIdsMap,
            List<Enhancement> enhancements, Dictionary<int, List<EnhancerFullOptions>>? preparedOptions, CancellationToken ct)
        {
            var resourceIds = resourceIdEnhancerIdsMap.Keys.ToHashSet();
            Dictionary<int, CustomProperty> propertyMap;
            List<CustomPropertyValue> currentPropertyValues;
            Dictionary<Enhancement, EnhancerTargetFullOptions> enhancementTargetOptionsMap;
            // Prepared cross-device work validates committed source data. End the read scope
            // before writes: converters may create options inside this same transaction.
            using (preparedOptions == null ? null : ResourceMetadataReadScope.Enter(resourceIds.ToArray()))
            {
                var resourceMap = (await _resourceService.GetByKeys(resourceIds.ToArray())).ToDictionary(d => d.Id);
                propertyMap = (await _customPropertyService.GetAll()).ToDictionary(d => d.Id);
                currentPropertyValues = await _customPropertyValueService.GetAll(x => resourceIds.Contains(x.ResourceId),
                    CustomPropertyValueAdditionalItem.None, true);
                enhancementTargetOptionsMap = await PrepareEnhancementOptions(enhancements, resourceMap, propertyMap, preparedOptions);
            }
            var currentPropertyValuesMap = currentPropertyValues.ToDictionary(d => d.BizKey);
            var pvs = new List<CustomPropertyValue>();
            var addedPvKeys = new HashSet<string>();
            var scopedRpvMap = new Dictionary<PropertyValueScope, Dictionary<int, ReservedPropertyValue>>();

            var changedProperties = new HashSet<CustomProperty>();

            foreach (var (enhancement, targetOptions) in enhancementTargetOptionsMap)
            {
                ct.ThrowIfCancellationRequested();
                enhancement.PropertyPool = targetOptions.PropertyPool;
                enhancement.PropertyId = targetOptions.PropertyId;

                // use first not null enhancement for enhancements with same properties;
                var enhancerDescriptor = _enhancerDescriptors[enhancement.EnhancerId];
                var pvKey =
                    $"{enhancement.ResourceId}-{targetOptions.PropertyPool}-{targetOptions.PropertyId}-{enhancerDescriptor.PropertyValueScope}";

                if (addedPvKeys.Add(pvKey))
                {
                    Bakabase.Abstractions.Models.Domain.Property? propertyDescriptor;

                    switch (targetOptions.PropertyPool)
                    {
                        case PropertyPool.Reserved:
                        {
                            propertyDescriptor =
                                PropertySystem.Builtin.TryGet(
                                    (ResourceProperty)targetOptions.PropertyId);
                            break;
                        }
                        case PropertyPool.Custom:
                        {
                            propertyDescriptor = propertyMap.GetValueOrDefault(targetOptions.PropertyId)
                                ?.ToProperty();
                            break;
                        }
                        case PropertyPool.Internal:
                        case PropertyPool.All:
                        default:
                            throw new ArgumentOutOfRangeException(
                                nameof(targetOptions.PropertyPool),
                                targetOptions.PropertyPool,
                                $"Unexpected property pool for enhancement (enhancer={enhancement.EnhancerId}, target={enhancement.Target}, resource={enhancement.ResourceId}, propertyId={targetOptions.PropertyId}). Only Reserved and Custom are supported.");
                    }

                    if (propertyDescriptor == null)
                    {
                        throw new Exception(
                            _propertyLocalizer.DescriptorIsNotFound(enhancement.PropertyPool!.Value,
                                enhancement.PropertyId!.Value));
                    }

                    var targetDescriptor = _enhancerDescriptors[enhancement.EnhancerId][enhancement.Target];
                    var value = targetDescriptor.EnhancementConverter == null
                        ? enhancement.Value
                        : targetDescriptor.EnhancementConverter.Convert(enhancement.Value, propertyDescriptor);

                    var nv = await _standardValueService.Convert(value, enhancement.ValueType,
                        propertyDescriptor.Type.GetBizValueType());

                    switch (targetOptions.PropertyPool)
                    {
                        case PropertyPool.Reserved:
                        {
                            var scope = (PropertyValueScope)enhancerDescriptor.PropertyValueScope;
                            var rpv = scopedRpvMap.GetOrAdd(scope, _ => new Dictionary<int, ReservedPropertyValue>())
                                .GetOrAdd(enhancement.ResourceId, _ => new ReservedPropertyValue
                                {
                                    ResourceId = enhancement.ResourceId,
                                    Scope = (int)scope,
                                });

                            if (!rpv.TrySetValue((ReservedProperty)targetOptions.PropertyId, nv))
                            {
                                throw new ArgumentOutOfRangeException(
                                    nameof(targetOptions.PropertyId),
                                    targetOptions.PropertyId,
                                    $"Reserved property {(ReservedProperty)targetOptions.PropertyId} is not supported by ApplyEnhancementsToResources (enhancer={enhancement.EnhancerId}, target={enhancement.Target}, resource={enhancement.ResourceId}).");
                            }

                            break;
                        }
                        case PropertyPool.Custom:
                        {
                            var property = propertyMap[targetOptions.PropertyId];
                            var result = await _customPropertyValueService.CreateTransient(nv,
                                propertyDescriptor.Type.GetBizValueType(),
                                property,
                                enhancement.ResourceId, enhancerDescriptor.PropertyValueScope);
                            if (result.HasValue)
                            {
                                var (pv, propertyChanged) = result.Value;
                                if (currentPropertyValuesMap.TryGetValue(pv.BizKey, out var cpv))
                                {
                                    pv.Id = cpv.Id;
                                }

                                pvs.Add(pv);
                                if (propertyChanged)
                                {
                                    changedProperties.Add(property);
                                }
                            }

                            break;
                        }
                        case PropertyPool.Internal:
                        case PropertyPool.All:
                        default:
                            throw new ArgumentOutOfRangeException(
                                nameof(targetOptions.PropertyPool),
                                targetOptions.PropertyPool,
                                $"Unexpected property pool when writing enhancement value (enhancer={enhancement.EnhancerId}, target={enhancement.Target}, resource={enhancement.ResourceId}).");
                    }
                }
            }

            // delete not relative property values;
            // add new property values;
            // update current property values;
            // update record status

            if (changedProperties.Any())
            {
                await _customPropertyService.UpdateRange(changedProperties.Select(p => p.ToDbModel()!).ToArray());
            }

            var valuesToUpdate = pvs.Where(pv => pv.Id > 0).ToList();
            var valuesToAdd = pvs.Except(valuesToUpdate).ToList();
            await _customPropertyValueService.UpdateRange(valuesToUpdate);
            await _customPropertyValueService.AddRange(valuesToAdd);

            if (scopedRpvMap.Any())
            {
                var scopes = scopedRpvMap.Keys.Cast<int>().ToHashSet();
                List<ReservedPropertyValue> currentReservedValues;
                using (preparedOptions == null ? null : ResourceMetadataReadScope.Enter(resourceIds.ToArray()))
                    currentReservedValues = await _reservedPropertyValueService.GetAll(x => scopes.Contains(x.Scope) &&
                        (preparedOptions == null || resourceIds.Contains(x.ResourceId)));
                var reservedValues = currentReservedValues.GroupBy(d => d.Scope).ToDictionary(d => (PropertyValueScope)d.Key,
                    d => d.GroupBy(x => x.ResourceId).ToDictionary(y => y.Key, y => y.First()));
                var reservedPropertyValuesToBeAdded = new List<ReservedPropertyValue>();
                var reservedPropertyValuesToBeUpdated = new List<ReservedPropertyValue>();
                foreach (var (scope, reservedResourceValues) in scopedRpvMap)
                {
                    foreach (var (rId, rv) in reservedResourceValues)
                    {
                        var dbValue = reservedValues.GetValueOrDefault(scope)?.GetValueOrDefault(rId);
                        if (dbValue != null)
                        {
                            rv.Id = dbValue.Id;
                            reservedPropertyValuesToBeUpdated.Add(rv);
                        }
                        else
                        {
                            reservedPropertyValuesToBeAdded.Add(rv);
                        }
                    }
                }

                await _reservedPropertyValueService.UpdateRange(reservedPropertyValuesToBeUpdated);
                await _reservedPropertyValueService.AddRange(reservedPropertyValuesToBeAdded);

                // Invalidate cover cache for resources that have cover updates from enhancers
                var affectedResourceIds = reservedPropertyValuesToBeUpdated
                    .Concat(reservedPropertyValuesToBeAdded)
                    .Where(rpv => rpv.CoverPaths?.Any() == true)
                    .Select(rpv => rpv.ResourceId)
                    .Distinct()
                    .ToList();

                if (affectedResourceIds.Any())
                {
                    await _resourceService.DeleteResourceCacheByResourceIdsAndCacheType(
                        affectedResourceIds, ResourceCacheType.Covers);
                }
            }

            var valueIdsToDelete = new List<int>();
            // resource id - scope - biz keys
            var currentApplyingPvScopedKeysByResources = resourceIdEnhancerIdsMap.ToDictionary(d => d.Key, d => d.Value
                .Select(x => _enhancerDescriptors.TryGet(x)?.PropertyValueScope ?? -1)
                .Where(x => x > 0)
                .ToDictionary(x => x, x => pvs.Where(pv => pv.Scope == x).Select(a => a.BizKey).ToHashSet()));

            var currentScopedPvsByResources =
                currentPropertyValues.GroupBy(v => v.ResourceId)
                    .ToDictionary(d => d.Key, d => d.GroupBy(a => a.Scope).ToDictionary(b => b.Key, b => b.ToArray()));

            foreach (var (rId, scopedPvBizKeys) in currentApplyingPvScopedKeysByResources)
            {
                if (currentScopedPvsByResources.TryGetValue(rId, out var scopedPvs))
                {
                    foreach (var (scope, pvBizKeys) in scopedPvBizKeys)
                    {
                        if (scopedPvs.TryGetValue(scope, out var currentPvs))
                        {
                            var gonePvs = currentPvs.Where(x => !pvBizKeys.Contains(x.BizKey));
                            valueIdsToDelete.AddRange(gonePvs.Select(a => a.Id));
                        }
                    }
                }
                
            }

            await _customPropertyValueService.RemoveByKeys(valueIdsToDelete);

            await _enhancementService.UpdateRange(enhancements);

            
            var records =
                await _enhancementRecordService.GetAll(x => resourceIds.Contains(x.ResourceId));
            records.RemoveAll(r => !resourceIdEnhancerIdsMap[r.ResourceId].Contains(r.EnhancerId));
            foreach (var record in records)
            {
                record.Status = EnhancementRecordStatus.ContextApplied;
                record.ContextAppliedAt = DateTime.Now;
            }

            await _enhancementRecordService.Update(records);
        }

        internal record ContextCreationTask(
            IEnhancer Enhancer,
            EnhancerFullOptions Options,
            Resource Resource,
            EnhancementRecord? Record,
            HashSet<ContextCreationTask> Dependencies,
            HashSet<ContextCreationTask> Dependents);

        internal async
            Task<List<ContextCreationTask>>
            BuildContextCreationTasks(List<Resource> targetResources, HashSet<int>? restrictedEnhancerIds)
        {
            var resourceEnhancerOptionsMap = await _resourceProfileService.GetEffectiveEnhancerOptionsForResources(targetResources);

            // Build resource ID to enhancer options map
            var resourceIdEnhancerOptionsMap = resourceEnhancerOptionsMap.ToDictionary(
                kvp => kvp.Key,
                kvp => kvp.Value.ToDictionary(
                    x => x.EnhancerId,
                    x => new EnhancerFullOptions
                    {
                        EnhancerId = x.EnhancerId,
                        TargetOptions = x.TargetOptions
                            ?.Where(t => (int)t.PropertyPool > 0 && t.PropertyId > 0)
                            .Select(t => new EnhancerTargetFullOptions
                        {
                            CoverSelectOrder = t.CoverSelectOrder,
                            PropertyId = t.PropertyId,
                            PropertyPool = t.PropertyPool,
                            DynamicTarget = t.DynamicTarget,
                            Target = t.Target,
                            CustomPrompt = t.CustomPrompt,
                        }).ToList(),
                        Expressions = x.Expressions,
                        Requirements = x.Requirements?.Select(r => r).ToList(),
                        KeywordProperty = x.KeywordProperty,
                        PretreatKeyword = x.PretreatKeyword
                    }));

            var prevTasks =
                new Dictionary<IEnhancer,
                    Dictionary<EnhancerFullOptions, List<(Resource Resource, EnhancementRecord? Record)>>>();

            var resourceIds = targetResources.Select(r => r.Id).ToHashSet();
            // ResourceId - EnhancerId - Record
            var resourceEnhancementRecordMap =
                (await _enhancementRecordService.GetAll(x => resourceIds.Contains(x.ResourceId)))
                .GroupBy(d => d.ResourceId)
                .ToDictionary(
                    d => d.Key,
                    d => d.GroupBy(c => c.EnhancerId).ToDictionary(e => e.Key, e => e.FirstOrDefault()));

            var pluginHost = _serviceProvider.GetService<Bakabase.Modules.PluginHost.Abstractions.Services.IPluginHostService>();
            var slotRegistry = _serviceProvider.GetService<Bakabase.Modules.PluginHost.Abstractions.Services.IProviderSlotRegistry>();

            foreach (var tr in targetResources)
            {
                // Use resource-specific enhancer options from ResourceProfile
                var eosMap = resourceIdEnhancerOptionsMap.GetValueOrDefault(tr.Id);
                if (eosMap != null)
                {
                    foreach (var (eId, eos) in eosMap)
                    {
                        if (restrictedEnhancerIds != null && !restrictedEnhancerIds.Contains(eId))
                        {
                            continue;
                        }

                        if (pluginHost is { IsInitialized: true } && slotRegistry != null &&
                            !slotRegistry.ResolveBySlotId(Bakabase.Plugin.Abstractions.Slots.ProviderSlotKind.Enhancer, eId).IsActive)
                        {
                            continue;
                        }

                        // An enhancer that reads the resource's files has nothing to read on a
                        // resource that has none. Skipping it here — rather than letting it run and
                        // store an empty result — is what keeps it able to run once the files
                        // arrive, since an applied record is never retried.
                        if (!tr.HasLocalPath && EnhancerRequirements.RequiresLocalFiles(eId, pluginHost, slotRegistry))
                        {
                            continue;
                        }

                        var enhancer = _enhancers.GetValueOrDefault(eId) ??
                                       PluginEnhancerBridge.TryCreateEnhancer(eId, _serviceProvider, pluginHost, slotRegistry);
                        if (enhancer != null)
                        {
                            var record = resourceEnhancementRecordMap.GetValueOrDefault(tr.Id)
                                ?.GetValueOrDefault(eId);
                            if (record?.Status != EnhancementRecordStatus.ContextApplied)
                            {
                                if (!prevTasks.TryGetValue(enhancer, out var optionsAndResources))
                                {
                                    prevTasks[enhancer] = optionsAndResources = [];
                                }

                                if (!optionsAndResources.TryGetValue(eos, out var resources))
                                {
                                    optionsAndResources[eos] = resources = [];
                                }

                                resources.Add((tr, record));
                            }
                        }
                    }
                }
            }

            var tasks = new List<ContextCreationTask>();
            foreach (var (enhancer, optionsAndResources) in prevTasks)
            {
                foreach (var (options, resources) in optionsAndResources)
                {
                    foreach (var rr in resources)
                    {
                        tasks.Add(new ContextCreationTask(enhancer, options, rr.Resource, rr.Record, [], []));
                    }
                }
            }

            foreach (var r in targetResources)
            {
                var groupTasks = tasks.Where(t => t.Resource.Id == r.Id).ToList();
                var enhancerTaskMap = groupTasks.ToDictionary(t => t.Enhancer.Id, t => t);
                foreach (var t in groupTasks)
                {
                    if (t.Options.Requirements != null)
                    {
                        foreach (var req in t.Options.Requirements)
                        {
                            // Self-referencing requirements (e.g. Av declares Av
                            // as a dependency) used to slip into the graph and
                            // get caught only at DFS time as an "8->8" cycle,
                            // which then killed the whole EnhanceAll BTask.
                            // It's never a meaningful edge — drop it here.
                            if ((int)req == t.Enhancer.Id)
                            {
                                _logger.LogWarning(
                                    "Enhancer {EnhancerId} declared itself as a requirement for resource {ResourceId}; skipping self-edge",
                                    t.Enhancer.Id, r.Id);
                                continue;
                            }

                            if (enhancerTaskMap.TryGetValue((int)req, out var dependencyTask))
                            {
                                t.Dependencies.Add(dependencyTask);
                                dependencyTask.Dependents.Add(t);
                            }
                        }
                    }
                }

                // Detect dependency cycles within this resource's tasks. Real
                // cycles (A->B->A) are a config-side issue, but a single bad
                // resource shouldn't tank the rest of the batch — drop just
                // the affected resource's tasks and continue.
                var detectedCycle = CycleDetector.DetectFirstCycle(
                    groupTasks,
                    t => t.Dependencies,
                    t => t.Enhancer.Id.ToString());

                if (detectedCycle != null)
                {
                    _logger.LogWarning(
                        "Dependency cycle detected among enhancers for resource {ResourceId}: {Cycle}; dropping its enhancement tasks",
                        r.Id, detectedCycle);
                    foreach (var groupTask in groupTasks)
                    {
                        tasks.Remove(groupTask);
                    }
                }
            }

            return tasks;
        }

        private async Task CreateEnhancementContext(List<Resource> targetResources,
            HashSet<int>? restrictedEnhancerIds, bool apply, Func<int, Task>? onProgress,
            Func<string, Task>? onProcessChange, PauseToken pt,
            CancellationToken ct)
        {
            var enhanceTasks = await BuildContextCreationTasks(targetResources, restrictedEnhancerIds);
            using var telemetry = new EnhancementTelemetryBatch(_serviceProvider,
                enhanceTasks.Select(task => task.Enhancer.Id), ct);
            var taskCount = enhanceTasks.Count;
            var doneCount = 0;
            var currentPercentage = 0;

            // Producer-Consumer pipeline: producers compute, single consumer persists/applies sequentially
            using var applyEnhancementsQueue =
                new BlockingCollection<(IEnhancer Enhancer, Resource Resource, List<Enhancement>? Enhancements,
                    EnhancementRecord? OriginalRecord, List<EnhancementLog>? Logs, EnhancerFullOptions? OptionsSnapshot,
                    string? ErrorMessage)>(1);

            var applyEnhancementsQueueRef = applyEnhancementsQueue;
            var consumerTaskErrorBox = new StrongBox<bool>();

            // Start consumer first
            var consumerTask = Task.Run(async () =>
            {
                try
                {
                    await using var scope = _serviceProvider.CreateAsyncScope();
                    var sp = scope.ServiceProvider;
                    var enhancementService = sp.GetRequiredService<IEnhancementService>();
                    var enhancementRecordService = sp.GetRequiredService<IEnhancementRecordService>();
                    var enhancerService = sp.GetRequiredService<IEnhancerService>();
                    foreach (var item in applyEnhancementsQueueRef.GetConsumingEnumerable())
                    {
                        await pt.WaitWhilePausedAsync(ct);

                        var enhancer = item.Enhancer;
                        var resource = item.Resource;
                        var record = item.OriginalRecord;
                        var enhancements = item.Enhancements;
                        var logs = item.Logs;
                        var optionsSnapshot = item.OptionsSnapshot;
                        var errorMessage = item.ErrorMessage;

                        if (record == null)
                        {
                            enhancements ??= [];
                            if (enhancements.Any())
                            {
                                await enhancementService.AddRange(enhancements);
                            }

                            record = new EnhancementRecord
                            {
                                EnhancerId = enhancer.Id,
                                ResourceId = resource.Id,
                                ContextCreatedAt = DateTime.Now,
                                Status = EnhancementRecordStatus.ContextCreated,
                                Logs = logs,
                                OptionsSnapshot = optionsSnapshot,
                                ErrorMessage = errorMessage
                            };
                            await enhancementRecordService.Add(record);
                        }

                        if (apply)
                        {
                            enhancements ??= await enhancementService.GetAll(x =>
                                x.ResourceId == resource.Id && x.EnhancerId == enhancer.Id);
                            _logger.LogInformation(
                                $"Applying {enhancements.Count} enhancements generated by [{enhancer.Id}:{_enhancerDescriptors.TryGet(enhancer.Id)?.Name ?? enhancer.Id.ToString()}] to resource [{resource.Id}:{resource.Path}]");
                            await enhancerService.ApplyEnhancementsToResources(
                                new Dictionary<int, HashSet<int>> { { resource.Id, [enhancer.Id] } }, enhancements, ct);
                        }

                        doneCount++;
                        telemetry.Persisted(enhancer.Id, !string.IsNullOrEmpty(record.ErrorMessage),
                            enhancements?.Count == 0);
                        var newPercentage = (int)Math.Floor(doneCount * 100.0 / taskCount);
                        if (newPercentage != currentPercentage)
                        {
                            currentPercentage = newPercentage;
                            if (onProgress != null)
                            {
                                await onProgress(currentPercentage);
                            }
                        }

                        if (onProcessChange != null)
                        {
                            await onProcessChange($"{doneCount}/{taskCount}");
                        }
                    }
                }
                catch (Exception)
                {
                    consumerTaskErrorBox.Value = true;
                    throw;
                }
            }, ct);

            var producerTasks = new List<Task>();
            var enhancerTasksGroups = enhanceTasks.GroupBy(t => t.Enhancer.Id);
            foreach (var tasks in enhancerTasksGroups)
            {
                var enhanceTask = Task.Run(async () =>
                {
                    await using var scope = _serviceProvider.CreateAsyncScope();
                    var resourceService = scope.ServiceProvider.GetRequiredService<IResourceService>();

                    var set = tasks.ToHashSet();
                    while (set.Any() && !consumerTaskErrorBox.Value)
                    {
                        ct.ThrowIfCancellationRequested();
                        await pt.WaitWhilePausedAsync(ct);
                        var nextTasks = set.Where(t => t.Dependencies.IsNullOrEmpty()).ToArray();
                        if (!nextTasks.Any())
                        {
                            _logger.LogInformation($"[{tasks.Key}:{(EnhancerId)tasks.Key}] has {set.Count} tasks are waiting for dependencies to be resolved");
                            await Task.Delay(1000, ct);
                        }
                        else
                        {
                            foreach (var task in nextTasks)
                            {
                                var resource =
                                    await resourceService.Get(task.Resource.Id, ResourceAdditionalItem.All);
                                if (resource == null)
                                {
                                    // The resource was deleted after the task list was built.
                                    // Skip it, but still release dependents and remove it from
                                    // the set so the loop can keep making progress.
                                    _logger.LogWarning(
                                        $"Resource [{task.Resource.Id}] no longer exists, skipping enhancement by [{task.Enhancer.Id}:{(EnhancerId)task.Enhancer.Id}]");
                                    foreach (var dep in task.Dependents)
                                    {
                                        dep.Dependencies?.Remove(task);
                                    }

                                    set.Remove(task);
                                    telemetry.Skipped(task.Enhancer.Id);
                                    continue;
                                }

                                List<Enhancement>? enhancements = null;
                                List<EnhancementLog>? logs = null;
                                string? errorMessage = null;
                                if (task.Record == null)
                                {
                                    _logger.LogInformation(
                                        $"Generate enhancement raw values by [{task.Enhancer.Id}:{_enhancerDescriptors.TryGet(task.Enhancer.Id)?.Name ?? task.Enhancer.Id.ToString()}] for resource [{resource.Id}:{resource.Path}]");
                                    await pt.WaitWhilePausedAsync(ct);

                                    var logCollector = new EnhancementLogCollector();
                                    var result =
                                        await task.Enhancer.CreateEnhancements(resource, task.Options,
                                            logCollector, ct);
                                    logs = result?.Logs;
                                    errorMessage = result?.ErrorMessage;

                                    if (result?.Values != null)
                                    {
                                        await RunPostProcessorAsync(result.Values, task.Options, task.Resource.Id, task.Enhancer.Id, ct);
                                    }

                                    enhancements = result?.Values?.Any() == true
                                        ? result.Values.Select(v => new Enhancement
                                        {
                                            Target = v.Target,
                                            EnhancerId = task.Enhancer.Id,
                                            ResourceId = task.Resource.Id,
                                            Value = v.Value,
                                            ValueType = v.ValueType,
                                            DynamicTarget = v.DynamicTarget
                                        }).ToList()!
                                        : [];
                                }

                                applyEnhancementsQueueRef.Add((task.Enhancer, resource, enhancements, task.Record,
                                        logs, task.Options, errorMessage),
                                    ct);

                                foreach (var dep in task.Dependents)
                                {
                                    dep.Dependencies?.Remove(task);
                                }

                                var x = set.Remove(task);
                            }
                        }
                    }
                }, ct);
                producerTasks.Add(enhanceTask);
            }

            try
            {
                await Task.WhenAll(producerTasks);
            }
            finally
            {
                applyEnhancementsQueue.CompleteAdding();
                await consumerTask;
            }

            if (onProgress != null)
            {
                await onProgress(100);
            }
            telemetry.Completed = true;
        }

        public async Task EnhanceResource(int resourceId, HashSet<int>? enhancerIds, PauseToken pt,
            CancellationToken ct)
        {
            var resource = (await _resourceService.Get(resourceId, ResourceAdditionalItem.None))!;
            await CreateEnhancementContext([resource], enhancerIds, true, null, null, pt, ct);
        }

        public async Task EnhanceAll(Func<int, Task>? onProgress, Func<string, Task>? onProcessChange, PauseToken pt,
            CancellationToken ct)
        {
            var resources = await _resourceService.GetAll(null, ResourceAdditionalItem.None);
            await CreateEnhancementContext(resources, null, true, onProgress, onProcessChange, pt, ct);
        }

        public async Task ReapplyEnhancementsByResources(int[] resourceIds, int[] enhancerIds, CancellationToken ct)
        {
            var enhancements = await _enhancementService.GetAll(x =>
                resourceIds.Contains(x.ResourceId) && enhancerIds.Contains(x.EnhancerId));
            var enhancerIdsSet = enhancerIds.ToHashSet();
            var resourceIdEnhancerIdsMap = resourceIds.ToDictionary(d => d, d => enhancerIdsSet);
            await ApplyEnhancementsToResources(resourceIdEnhancerIdsMap, enhancements, ct);
        }

        public async Task ReapplyEnhancementsByResources(Dictionary<int, int[]> resourceIdsEnhancerIdsMap,
            CancellationToken ct)
        {
            var resourceIds = resourceIdsEnhancerIdsMap.Keys.ToList();
            var enhancements = await _enhancementService.GetAll(x => resourceIds.Contains(x.ResourceId));

            enhancements.RemoveAll(x => !resourceIdsEnhancerIdsMap[x.ResourceId].Contains(x.EnhancerId));
            var resourceIdEnhancerIdsMap = resourceIdsEnhancerIdsMap.ToDictionary(d => d.Key, d => d.Value.ToHashSet());
            await ApplyEnhancementsToResources(resourceIdEnhancerIdsMap, enhancements, ct);
        }

        public async Task Enhance(Resource resource, Dictionary<int, EnhancerFullOptions> optionsMap)
        {
            var propertyMap = (await _propertyService.GetProperties(PropertyPool.All)).ToMap();
            foreach (var (enhancerId, fullOptions) in optionsMap)
            {
                var enhancer = _enhancers.GetValueOrDefault(enhancerId);
                if (enhancer != null)
                {
                    var logCollector = new EnhancementLogCollector();
                    var result = await enhancer.CreateEnhancements(resource, fullOptions, logCollector, CancellationToken.None);
                    if (result?.Values != null)
                    {
                        await RunPostProcessorAsync(result.Values, fullOptions, resource.Id, enhancerId, CancellationToken.None);

                        var enhancerDescriptor = _enhancerDescriptors[enhancerId];
                        foreach (var rawValue in result.Values)
                        {
                            var targetDescriptor = enhancerDescriptor.Targets.First(x => x.Id == rawValue.Target);
                            var targetOptions = fullOptions.TargetOptions?.FirstOrDefault(x =>
                                x.Target == rawValue.Target && rawValue.DynamicTarget == x.DynamicTarget);
                            if (targetDescriptor.IsDynamic && rawValue.DynamicTarget.IsNotEmpty() &&
                                targetOptions == null)
                            {
                                targetOptions = fullOptions.TargetOptions?.FirstOrDefault(x =>
                                    x.Target == rawValue.Target && x.DynamicTarget.IsNullOrEmpty());
                            }

                            if (targetOptions != null)
                            {
                                var property = propertyMap.GetValueOrDefault(targetOptions.PropertyPool)
                                    ?.GetValueOrDefault(targetOptions.PropertyId);

                                if (property != null)
                                {
                                    var value = targetDescriptor.EnhancementConverter == null
                                        ? rawValue.Value
                                        : targetDescriptor.EnhancementConverter.Convert(rawValue.Value, property);

                                    var nv = await _standardValueService.Convert(value, rawValue.ValueType,
                                        property.Type.GetBizValueType());

                                    resource.Properties ??= [];
                                    var rpp = resource.Properties.GetOrAdd((int)property.Pool, _ => [])!;
                                    Resource.Property rp;
                                    if (property.Id > 0)
                                    {
                                        rp = rpp.GetOrAdd(
                                            property.Id,
                                            _ => new Resource.Property(property.Name,
                                                property.Type, [], true, property.Order));
                                    }
                                    else
                                    {
                                        var t = rpp.Values.FirstOrDefault(x =>
                                            x.Type == property.Type && x.Name == property.Name);
                                        if (t == null)
                                        {
                                            // Fake property
                                            var fakeId = Math.Max(rpp.Keys.Any() ? rpp.Keys.Max() : 0, 9999) + 1;
                                            t = new Resource.Property(property.Name,
                                                property.Type, [], true, property.Order);
                                            rpp[fakeId] = t;
                                        }

                                        rp = t;
                                    }

                                    rp.Values ??= [];
                                    rp.Values.Add(new Resource.Property.PropertyValue(
                                        enhancerDescriptor.PropertyValueScope, null, nv, nv));
                                }
                            }
                        }
                    }
                }
            }
        }

        public async Task EnhanceResourceWithOptions(int resourceId, List<EnhancerFullOptions> enhancerOptionsList, CancellationToken ct)
        {
            using var telemetry = new EnhancementTelemetryBatch(_serviceProvider,
                enhancerOptionsList.Select(options => options.EnhancerId), ct);
            var resource = (await _resourceService.Get(resourceId, ResourceAdditionalItem.All))!;

            foreach (var options in enhancerOptionsList)
            {
                var enhancerId = options.EnhancerId;
                var enhancer = _enhancers.GetValueOrDefault(enhancerId);
                if (enhancer == null) { telemetry.Skipped(enhancerId); continue; }

                // Delete existing enhancement data for this resource + enhancer
                await _enhancementService.RemoveAll(x => x.ResourceId == resourceId && x.EnhancerId == enhancerId, true);
                await _enhancementRecordService.DeleteAll(t => t.ResourceId == resourceId && t.EnhancerId == enhancerId);

                var logCollector = new EnhancementLogCollector();
                string? errorMessage = null;
                List<Enhancement>? enhancements = null;
                List<EnhancementLog>? logs = null;

                try
                {
                    var result = await enhancer.CreateEnhancements(resource, options, logCollector, ct);
                    logs = result?.Logs;
                    errorMessage = result?.ErrorMessage;

                    if (result?.Values != null)
                    {
                        await RunPostProcessorAsync(result.Values, options, resourceId, enhancerId, ct);

                        enhancements = result.Values.Any()
                            ? result.Values.Select(v => new Enhancement
                            {
                                Target = v.Target,
                                EnhancerId = enhancerId,
                                ResourceId = resourceId,
                                Value = v.Value,
                                ValueType = v.ValueType,
                                DynamicTarget = v.DynamicTarget
                            }).ToList()!
                            : [];
                    }
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex)
                {
                    errorMessage = ex.Message;
                    logs = logCollector.GetLogs();
                }

                enhancements ??= [];
                if (enhancements.Any())
                {
                    await _enhancementService.AddRange(enhancements);
                }

                var record = new EnhancementRecord
                {
                    EnhancerId = enhancerId,
                    ResourceId = resourceId,
                    ContextCreatedAt = DateTime.Now,
                    Status = EnhancementRecordStatus.ContextCreated,
                    Logs = logs,
                    OptionsSnapshot = options,
                    ErrorMessage = errorMessage
                };
                await _enhancementRecordService.Add(record);

                // Apply enhancements
                await ApplyEnhancementsToResources(
                    new Dictionary<int, HashSet<int>> { { resourceId, [enhancerId] } }, enhancements, ct);
                telemetry.Persisted(enhancerId, !string.IsNullOrEmpty(record.ErrorMessage), enhancements.Count == 0);
            }
            telemetry.Completed = true;
        }

        public Task ProcessComputedValuesAsync(List<EnhancementRawValue> values, EnhancerFullOptions options,
            int resourceId, CancellationToken ct) => RunPostProcessorAsync(values, options, resourceId, options.EnhancerId, ct);

        private async Task RunPostProcessorAsync(
            List<EnhancementRawValue> values,
            EnhancerFullOptions options,
            int resourceId,
            int enhancerId,
            CancellationToken ct)
        {
            if (_postProcessor == null || options.TranslationOptions is not { Enabled: true })
                return;

            // Convert raw values to EnhancementValue list for the post-processor
            var enhancementValues = values
                .Where(v => v.Value != null)
                .Select(v => new EnhancementValue
                {
                    Target = v.Target,
                    DynamicTarget = v.DynamicTarget,
                    Value = v.Value,
                    ValueType = v.ValueType
                })
                .ToList();

            if (enhancementValues.Count == 0)
                return;

            var context = new EnhancementPostProcessorContext
            {
                ResourceId = resourceId,
                EnhancerId = enhancerId,
                Values = enhancementValues,
                TranslationOptions = options.TranslationOptions
            };

            await _postProcessor.ProcessAsync(context, ct);

            // Apply post-processed values back to the raw values
            var processedIndex = 0;
            foreach (var v in values)
            {
                if (v.Value == null)
                    continue;

                if (processedIndex < enhancementValues.Count)
                {
                    v.Value = enhancementValues[processedIndex].Value;
                    processedIndex++;
                }
            }
        }
    }
}
