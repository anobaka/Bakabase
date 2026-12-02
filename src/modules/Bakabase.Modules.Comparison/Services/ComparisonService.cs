using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.Comparison.Abstractions.Models;
using Bakabase.Modules.Comparison.Abstractions.Services;
using Bakabase.Modules.Comparison.Components;
using Bakabase.Modules.Comparison.Components.Strategies;
using Bakabase.Modules.Comparison.Extensions;
using Bakabase.Modules.Comparison.Models.Db;
using Bakabase.Modules.Comparison.Models.Domain;
using Bakabase.Modules.Comparison.Models.Domain.Constants;
using Bakabase.Modules.Comparison.Models.Input;
using Bakabase.Modules.Comparison.Models.View;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Search.Extensions;
using Bootstrap.Components.Orm.Infrastructures;
using Bootstrap.Components.Tasks;
using Bootstrap.Extensions;
using Bootstrap.Models.ResponseModels;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Bakabase.Abstractions.Components.Text;

namespace Bakabase.Modules.Comparison.Services;

public partial class ComparisonService<TDbContext> : ResourceService<TDbContext, ComparisonPlanDbModel, int>, IComparisonService
    where TDbContext : DbContext, IComparisonDbContext
{
    private readonly ResourceService<TDbContext, ComparisonRuleDbModel, int> _ruleOrm;
    private readonly ResourceService<TDbContext, ComparisonResultGroupDbModel, int> _groupOrm;
    private readonly ITextOps _textOps;
    private readonly IPropertyService _propertyService;
    private readonly BTaskManager _taskManager;
    private readonly Dictionary<ComparisonMode, IComparisonStrategy> _strategies;
    private readonly IPropertyValueScopeResolver _scopeResolver;

    public ComparisonService(
        IServiceProvider serviceProvider,
        ResourceService<TDbContext, ComparisonRuleDbModel, int> ruleOrm,
        ResourceService<TDbContext, ComparisonResultGroupDbModel, int> groupOrm,
        ITextOps textOps,
        IPropertyService propertyService,
        BTaskManager taskManager,
        IEnumerable<IComparisonStrategy> strategies,
        IPropertyValueScopeResolver scopeResolver)
        : base(serviceProvider)
    {
        _ruleOrm = ruleOrm;
        _groupOrm = groupOrm;
        _textOps = textOps;
        _propertyService = propertyService;
        _taskManager = taskManager;
        _strategies = strategies.ToDictionary(s => s.Mode);
        _scopeResolver = scopeResolver;
    }

    #region Plan CRUD

    public async Task<(ComparisonPlanDbModel Plan, List<ComparisonRuleDbModel> Rules, int GroupCount)?> GetPlanDbModelAsync(int id)
    {
        var plan = await GetByKey(id);
        if (plan == null) return null;

        var rules = await DbContext.ComparisonRules.AsNoTracking().Where(r => r.PlanId == id)
            .OrderBy(r => r.Order).ThenBy(r => r.Id).ToListAsync();
        var groupCount = await _groupOrm.Count(g => g.PlanId == id);

        return (plan, rules, groupCount);
    }

    public async Task<List<(ComparisonPlanDbModel Plan, List<ComparisonRuleDbModel> Rules, int GroupCount)>> GetAllPlanDbModelsAsync()
    {
        var plans = await GetAll();
        var allRules = await DbContext.ComparisonRules.AsNoTracking()
            .OrderBy(r => r.Order).ThenBy(r => r.Id).ToListAsync();
        var groupCounts = await DbContext.ComparisonResultGroups
            .GroupBy(g => g.PlanId)
            .Select(g => new { PlanId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.PlanId, g => g.Count);

        var result = new List<(ComparisonPlanDbModel Plan, List<ComparisonRuleDbModel> Rules, int GroupCount)>();
        foreach (var p in plans)
        {
            var rules = allRules.Where(r => r.PlanId == p.Id).ToList();
            groupCounts.TryGetValue(p.Id, out var count);
            result.Add((p, rules, count));
        }
        return result.OrderByDescending(p => p.Plan.Id).ToList();
    }

    public async Task<ComparisonPlan> CreatePlanAsync(ComparisonPlanCreateInputModel input)
    {
        var weights = input.PreferenceWeights ?? ComparisonPreferenceWeight.Defaults();
        ComparisonPreferenceWeight.Validate(weights);
        var dbModel = new ComparisonPlanDbModel
        {
            Name = input.Name,
            SearchJson = ComparisonExtensions.SerializeSearch(input.Search, input.SearchKeyword),
            Threshold = input.Threshold,
            PreferenceWeightsJson = System.Text.Json.JsonSerializer.Serialize(weights),
            CreatedAt = DateTime.Now
        };

        await Add(dbModel);

        // 添加规则
        var rules = input.Rules.Select((r, i) => r.ToDbModel(dbModel.Id, i)).ToList();
        await _ruleOrm.AddRange(rules);

        return await dbModel.ToDomainModel(rules.Select(r => r.ToDomainModel()).ToList(), _propertyService);
    }

    public async Task UpdatePlanAsync(int id, ComparisonPlanPatchInputModel input)
    {
        // Serialize the proposed values before opening the write transaction.
        if (input.PreferenceWeights != null) ComparisonPreferenceWeight.Validate(input.PreferenceWeights);
        var weights = input.PreferenceWeights == null ? null : System.Text.Json.JsonSerializer.Serialize(input.PreferenceWeights);
        var search = ComparisonExtensions.SerializeSearch(input.Search, input.SearchKeyword);
        var proposed = input.Rules?.Select((rule, index) => rule.ToDbModel(id, index)).ToList();

        var db = DbContext;
        await using var transaction = db.Database.CurrentTransaction == null
            ? await db.Database.BeginTransactionAsync() : null;
        var plan = await db.ComparisonPlans.AsTracking().SingleOrDefaultAsync(p => p.Id == id);
        if (plan == null) return;
        var tracked = new List<object> {plan};
        try
        {
            if (input.Name != null) plan.Name = input.Name;
            if (search != null) plan.SearchJson = search;
            if (input.Threshold.HasValue) plan.Threshold = input.Threshold.Value;
            if (weights != null) plan.PreferenceWeightsJson = weights;

            if (proposed != null)
            {
                var remaining = await db.ComparisonRules.AsTracking().Where(rule => rule.PlanId == id)
                    .OrderBy(rule => rule.Order).ThenBy(rule => rule.Id).ToListAsync();
                tracked.AddRange(remaining);
                foreach (var rule in proposed)
                {
                    // Saved comparison evidence refers to rule IDs. Keep an unchanged definition's
                    // identity across a reorder or retry, matching repeated definitions in order.
                    var match = remaining.FindIndex(existing => SameRule(existing, rule));
                    if (match >= 0)
                    {
                        remaining[match].Order = rule.Order;
                        remaining.RemoveAt(match);
                    }
                    else
                    {
                        db.ComparisonRules.Add(rule);
                        tracked.Add(rule);
                    }
                }
                db.ComparisonRules.RemoveRange(remaining);
            }

            await db.SaveChangesAsync();
            if (transaction != null) await transaction.CommitAsync();
        }
        finally
        {
            // A failed save can leave Added/Modified entries pending in this request's context.
            foreach (var entity in tracked) db.Entry(entity).State = EntityState.Detached;
        }
    }

    private static bool SameRule(ComparisonRuleDbModel saved, ComparisonRuleDbModel candidate)
    {
        if (saved with { Id = 0, Order = candidate.Order, Parameter = candidate.Parameter } != candidate) return false;
        if (saved.Parameter == candidate.Parameter) return true;
        if (saved.Parameter == null || candidate.Parameter == null) return false;
        try
        {
            return System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(saved.Parameter),
                System.Text.Json.Nodes.JsonNode.Parse(candidate.Parameter));
        }
        catch (System.Text.Json.JsonException) { return false; } // Legacy parameters may be plain text.
    }

    public async Task DeletePlanAsync(int id)
    {
        await using var transaction = await DbContext.Database.BeginTransactionAsync();
        await ClearResultsAsync(id);
        await DbContext.ComparisonRules.Where(r => r.PlanId == id).ExecuteDeleteAsync();
        await DbContext.ComparisonPlans.Where(p => p.Id == id).ExecuteDeleteAsync();
        await transaction.CommitAsync();
    }

    public async Task<ComparisonPlan> DuplicatePlanAsync(int id)
    {
        var plan = await GetByKey(id);
        if (plan == null)
            throw new ArgumentException($"Plan {id} not found");

        var rules = await DbContext.ComparisonRules.AsNoTracking().Where(r => r.PlanId == id)
            .OrderBy(r => r.Order).ThenBy(r => r.Id).ToListAsync();

        var newPlan = new ComparisonPlanDbModel
        {
            Name = $"{plan.Name} (Copy)",
            SearchJson = plan.SearchJson,
            Threshold = plan.Threshold,
            PreferenceWeightsJson = plan.PreferenceWeightsJson,
            CreatedAt = DateTime.Now
        };
        await Add(newPlan);

        var newRules = rules.Select(r => new ComparisonRuleDbModel
        {
            PlanId = newPlan.Id,
            Order = r.Order,
            PropertyPool = r.PropertyPool,
            PropertyId = r.PropertyId,
            PropertyValueScope = r.PropertyValueScope,
            Mode = r.Mode,
            Parameter = r.Parameter,
            Normalize = r.Normalize,
            Weight = r.Weight,
            IsVeto = r.IsVeto,
            VetoThreshold = r.VetoThreshold,
            OneNullBehavior = r.OneNullBehavior,
            BothNullBehavior = r.BothNullBehavior
        }).ToList();
        await _ruleOrm.AddRange(newRules);

        return await newPlan.ToDomainModel(newRules.Select(r => r.ToDomainModel()).ToList(), _propertyService);
    }

    #endregion

    #region Comparison Execution

    public async Task<string> StartComparisonTaskAsync(int planId)
    {
        var plan = await GetByKey(planId);
        if (plan == null)
            throw new ArgumentException($"Plan {planId} not found");

        var taskId = $"Comparison:{planId}";
        var conflictKey = $"Comparison:{planId}";
        var localizer = ServiceProvider.GetRequiredService<IBakabaseLocalizer>();

        var handler = BTaskBuilder.Create(taskId)
            .Named(() => localizer["BTask_Name_Comparison", plan.Name])
            .Describe(() => localizer["BTask_Description_Comparison", plan.Name])
            .ConflictsWith(conflictKey)
            .ReplaceIfExists()
            .Run(async args =>
            {
                await using var scope = args.RootServiceProvider.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<IComparisonService>();
                await service.ExecuteComparisonAsync(
                    planId,
                    async (percentage, process) =>
                    {
                        await args.UpdateTask(t =>
                        {
                            t.Percentage = percentage;
                            t.Process = process;
                        });
                    },
                    args.PauseToken,
                    args.CancellationToken);
            });

        await _taskManager.Enqueue(handler);
        return taskId;
    }

    public async Task ExecuteComparisonAsync(int planId, Func<int, string, Task> progressCallback, PauseToken pt, CancellationToken ct)
    {
        // 1. 加载方案
        var planDb = await GetByKey(planId);
        if (planDb == null)
            throw new ArgumentException($"Plan {planId} not found");

        var rulesDb = await _ruleOrm.GetAll(r => r.PlanId == planId);
        var plan = await planDb.ToDomainModel(rulesDb.Select(r => r.ToDomainModel()).ToList(), _propertyService);

        // 3. 获取资源列表
        var resourceService = GetRequiredService<IResourceService>();
        var resources = await GetFilteredResourcesAsync(plan.Search, resourceService, ct);

        // 4. 初始化缓存上下文
        using var context = new ComparisonContext(_textOps);

        // 5. 计算相似度矩阵
        var pairs = new List<(int r1, int r2, double score, List<RuleScoreDetail> details)>();
        var total = (long)resources.Count * (resources.Count - 1) / 2;
        long processed = 0;

        for (var i = 0; i < resources.Count; i++)
        {
            for (var j = i + 1; j < resources.Count; j++)
            {
                ct.ThrowIfCancellationRequested();
                await pt.WaitWhilePausedAsync(ct);

                var (score, details) = CalculateSimilarityWithDetails(resources[i], resources[j], plan, rulesDb, context);
                if (score >= plan.Threshold)
                {
                    pairs.Add((resources[i].Id, resources[j].Id, score, details));
                }

                processed++;
                if (processed % 100 == 0 || processed == total)
                {
                    await progressCallback((int)(processed * 100 / total), $"{processed}/{total}");
                }
            }
        }

        var groups = ComparisonResultCleanup.ConnectedGroups(resources.Select(r => r.Id), pairs.Select(p => (p.r1, p.r2)));
        var sizes = MeasureGroupMembers(groups, resources, ct);

        // Deletion and publication share SQLite's write boundary. A resource deleted while pairs were being
        // scored must never reappear in the published snapshot, even when its removal split a group.
        await using var transaction = await DbContext.Database.BeginTransactionAsync(ct);
        if (!await DbContext.ComparisonPlans.AsNoTracking().AnyAsync(p => p.Id == planId, ct)) return;
        var candidates = groups.SelectMany(g => g).ToArray();
        var live = await DbContext.Set<ResourceDbModel>().Where(r => candidates.Contains(r.Id))
            .Select(r => r.Id).ToListAsync(ct);
        if (live.Count != candidates.Length)
        {
            var remaining = live.ToHashSet();
            pairs.RemoveAll(p => !remaining.Contains(p.r1) || !remaining.Contains(p.r2));
            groups = ComparisonResultCleanup.ConnectedGroups(live, pairs.Select(p => (p.r1, p.r2)));
        }
        await ClearResultsAsync(planId);
        await SaveResultsAsync(planId, groups, resources, pairs, plan.PreferenceWeights, sizes, ct);
        var completedAt = DateTime.Now;
        await DbContext.ComparisonPlans.Where(p => p.Id == planId)
            .ExecuteUpdateAsync(s => s.SetProperty(p => p.LastRunAt, completedAt), ct);
        await transaction.CommitAsync(ct);
    }

    private async Task<List<Resource>> GetFilteredResourcesAsync(ResourceSearch? search, IResourceService resourceService, CancellationToken ct)
    {
        // 使用 ResourceSearch 过滤资源
        search ??= new ResourceSearch();
        search.PageSize = int.MaxValue;
        var result = await resourceService.Search(search);
        return result.Data?.ToList() ?? [];
    }

    private async Task SaveResultsAsync(int planId, List<List<int>> groups, List<Resource> resources,
        List<(int r1, int r2, double score, List<RuleScoreDetail> details)> pairs,
        IReadOnlyList<ComparisonPreferenceWeight> weights, IReadOnlyDictionary<int, long?> sizes, CancellationToken ct)
    {
        var resourceMap = resources.ToDictionary(r => r.Id);

        // Each edge is stored once, under its first endpoint in the connected component.
        var edgesByResource = pairs.ToLookup(p => p.r1);

        foreach (var group in groups)
        {
            var groupDb = new ComparisonResultGroupDbModel
            {
                PlanId = planId,
                MemberCount = group.Count,
                CreatedAt = DateTime.Now
            };
            DbContext.ComparisonResultGroups.Add(groupDb);
            await DbContext.SaveChangesAsync(ct);
            DbContext.Entry(groupDb).State = EntityState.Detached;

            var scores = ComparisonMemberScoring.Score(group, resourceMap, sizes, weights);
            var primaryId = group.OrderByDescending(id => scores[id]).ThenBy(id => id).First();

            var members = group.Select(resourceId => new ComparisonResultGroupMemberDbModel
            {
                GroupId = groupDb.Id,
                ResourceId = resourceId,
                SizeBytes = sizes[resourceId],
                PreferenceScore = scores[resourceId],
                IsSuggestedPrimary = resourceId == primaryId
            }).ToList();

            var groupPairs = group.SelectMany(id => edgesByResource[id]).Select(p => new ComparisonResultPairDbModel
            {
                GroupId = groupDb.Id,
                Resource1Id = p.r1,
                Resource2Id = p.r2,
                TotalScore = p.score,
                RuleScoresJson = System.Text.Json.JsonSerializer.Serialize(p.details, System.Text.Json.JsonSerializerOptions.Web),
                CreatedAt = groupDb.CreatedAt
            }).ToList();
            DbContext.ComparisonResultGroupMembers.AddRange(members);
            DbContext.ComparisonResultPairs.AddRange(groupPairs);
            await DbContext.SaveChangesAsync(ct);
            foreach (var member in members) DbContext.Entry(member).State = EntityState.Detached;
            foreach (var pair in groupPairs) DbContext.Entry(pair).State = EntityState.Detached;
        }
    }

    private Dictionary<int, long?> MeasureGroupMembers(List<List<int>> groups, List<Resource> resources, CancellationToken ct)
    {
        var storage = GetRequiredService<Bakabase.Abstractions.Components.FileSystem.IUserStoragePolicy>();
        var members = groups.SelectMany(group => group).ToHashSet();
        var sizes = new Dictionary<int, long?>();
        var byPath = new Dictionary<string, long?>(StringComparer.Ordinal);
        foreach (var resource in resources.Where(r => members.Contains(r.Id)))
        {
            ct.ThrowIfCancellationRequested();
            var path = resource.Path;
            if (string.IsNullOrWhiteSpace(path)) sizes[resource.Id] = null;
            else
            {
                if (!byPath.TryGetValue(path, out var size))
                    byPath[path] = size = ComparisonResourceSize.Read(path, storage, ct);
                sizes[resource.Id] = size;
            }
        }
        return sizes;
    }

    #endregion

    #region Results

    public async Task<ComparisonResultSearchResponse> SearchResultGroupsAsync(int planId, ComparisonResultSearchInputModel input, CancellationToken ct = default)
    {
        await RepairMissingMembersAsync(planId, ct);
        var baseQuery = DbContext.ComparisonResultGroups.AsNoTracking()
            .Where(g => g.PlanId == planId && g.MemberCount >= input.MinMemberCount);

        // Count hidden groups
        var hiddenCount = await baseQuery.CountAsync(g => g.IsHidden);

        var query = baseQuery;
        if (!input.IncludeHidden)
        {
            query = query.Where(g => !g.IsHidden);
        }

        query = query
            .OrderByDescending(g => g.MemberCount)
            .ThenByDescending(g => g.Id);

        var total = await query.CountAsync();
        var groups = await query
            .Skip(input.PageIndex * input.PageSize)
            .Take(input.PageSize)
            .ToListAsync();

        var groupIds = groups.Select(g => g.Id).ToList();
        var members = await DbContext.ComparisonResultGroupMembers.AsNoTracking().Where(m => groupIds.Contains(m.GroupId)).ToListAsync();

        await PopulateLegacyMeasurements(members, ct);
        var viewModels = groups.Select(g =>
        {
            var groupMembers = members.Where(m => m.GroupId == g.Id).ToList();
            return g.ToViewModel(groupMembers.Select(m => m.ToViewModel()).ToList());
        }).ToList();

        return new ComparisonResultSearchResponse(viewModels, total, hiddenCount, input.PageIndex, input.PageSize);
    }

    public async Task<ComparisonResultGroupViewModel?> GetResultGroupAsync(int groupId, CancellationToken ct = default)
    {
        var group = await DbContext.ComparisonResultGroups.AsNoTracking().SingleOrDefaultAsync(g => g.Id == groupId);
        if (group == null) return null;

        var members = await DbContext.ComparisonResultGroupMembers.AsNoTracking().Where(m => m.GroupId == groupId).ToListAsync();
        await PopulateLegacyMeasurements(members, ct);
        return group.ToViewModel(members.Select(m => m.ToViewModel()).ToList());
    }

    // Old snapshots predate size measurements. Populate only the requested groups, retaining the original keeper.
    private async Task PopulateLegacyMeasurements(List<ComparisonResultGroupMemberDbModel> members, CancellationToken ct)
    {
        var legacy = members.Where(m => m.PreferenceScore == null).GroupBy(m => m.GroupId).ToList();
        if (legacy.Count == 0) return;
        var ids = legacy.Select(g => g.Select(m => m.ResourceId).ToList()).ToList();
        var resources = await GetRequiredService<IResourceService>().GetByKeys(ids.SelectMany(g => g).Distinct().ToArray(),
            Bakabase.InsideWorld.Models.Constants.AdditionalItems.ResourceAdditionalItem.Properties);
        var byId = resources.ToDictionary(r => r.Id);
        var sizes = MeasureGroupMembers(ids, resources, ct);
        await using var tx = await DbContext.Database.BeginTransactionAsync(ct);
        foreach (var group in legacy)
        {
            var live = group.Where(m => byId.ContainsKey(m.ResourceId)).ToList();
            if (live.Count == 0) continue;
            var scores = ComparisonMemberScoring.Score(live.Select(m => m.ResourceId).ToArray(), byId, sizes,
                ComparisonPreferenceWeight.Defaults());
            foreach (var member in live)
            {
                member.SizeBytes = sizes[member.ResourceId];
                member.PreferenceScore = scores[member.ResourceId];
                await DbContext.ComparisonResultGroupMembers.Where(m => m.Id == member.Id &&
                    m.GroupId == member.GroupId && m.ResourceId == member.ResourceId && m.PreferenceScore == null)
                    .ExecuteUpdateAsync(u => u.SetProperty(m => m.SizeBytes, member.SizeBytes)
                        .SetProperty(m => m.PreferenceScore, member.PreferenceScore), ct);
            }
        }
        await tx.CommitAsync(ct);
    }

    public async Task<List<int>> GetResultGroupResourceIdsAsync(int groupId)
    {
        var members = await DbContext.ComparisonResultGroupMembers.AsNoTracking().Where(m => m.GroupId == groupId).ToListAsync();
        return members.Select(m => m.ResourceId).ToList();
    }

    public async Task ClearResultsAsync(int planId)
    {
        await using var transaction = DbContext.Database.CurrentTransaction == null
            ? await DbContext.Database.BeginTransactionAsync() : null;
        var groupIds = DbContext.ComparisonResultGroups.Where(g => g.PlanId == planId).Select(g => g.Id);
        await DbContext.ComparisonResultPairs.Where(p => groupIds.Contains(p.GroupId)).ExecuteDeleteAsync();
        await DbContext.ComparisonResultGroupMembers.Where(m => groupIds.Contains(m.GroupId)).ExecuteDeleteAsync();
        await DbContext.ComparisonResultGroups.Where(g => g.PlanId == planId).ExecuteDeleteAsync();
        if (transaction != null) await transaction.CommitAsync();
    }

    public async Task<ComparisonResultPairsResponse> GetResultGroupPairsAsync(int groupId, int limit = 1000)
    {
        var totalCount = await DbContext.ComparisonResultPairs.CountAsync(p => p.GroupId == groupId);

        var pairs = await DbContext.ComparisonResultPairs.AsNoTracking()
            .Where(p => p.GroupId == groupId)
            .OrderByDescending(p => p.TotalScore)
            .Take(limit)
            .ToListAsync();

        var viewModels = pairs.Select(p => p.ToViewModel()).ToList();
        return new ComparisonResultPairsResponse(viewModels, totalCount, limit);
    }

    public async Task HideResultGroupAsync(int groupId, bool hidden)
    {
        await DbContext.ComparisonResultGroups.Where(g => g.Id == groupId)
            .ExecuteUpdateAsync(s => s.SetProperty(g => g.IsHidden, hidden));
    }

    #endregion

    #region Similarity Calculation

    public double CalculateSimilarity(Resource r1, Resource r2, ComparisonPlan plan)
    {
        using var context = new ComparisonContext(_textOps);
        return CalculateSimilarityInternal(r1, r2, plan, context);
    }

    private double CalculateSimilarityInternal(Resource r1, Resource r2, ComparisonPlan plan, ComparisonContext context)
    {
        double totalScore = 0;
        double maxPossibleScore = 0;

        foreach (var rule in plan.Rules.OrderBy(r => r.Order))
        {
            var v1 = GetPropertyValue(r1, rule);
            var v2 = GetPropertyValue(r2, rule);

            // 1. 双边空值处理
            if (v1 == null && v2 == null)
            {
                switch (rule.BothNullBehavior)
                {
                    case NullValueBehavior.Skip:
                        continue;
                    case NullValueBehavior.Fail:
                        if (rule.IsVeto) return 0.0;
                        maxPossibleScore += rule.Weight;
                        continue;
                    case NullValueBehavior.Pass:
                        totalScore += 1.0 * rule.Weight;
                        maxPossibleScore += rule.Weight;
                        continue;
                }
            }

            // 2. 单边空值处理
            if (v1 == null || v2 == null)
            {
                switch (rule.OneNullBehavior)
                {
                    case NullValueBehavior.Skip:
                        continue;
                    case NullValueBehavior.Fail:
                        if (rule.IsVeto) return 0.0;
                        maxPossibleScore += rule.Weight;
                        continue;
                    case NullValueBehavior.Pass:
                        totalScore += 1.0 * rule.Weight;
                        maxPossibleScore += rule.Weight;
                        continue;
                }
            }

            // 3. 计算规则得分
            if (!_strategies.TryGetValue(rule.Mode, out var strategy))
                continue;

            // 3.1 预处理：文本标准化
            var processedV1 = v1;
            var processedV2 = v2;
            if (rule.Normalize)
            {
                var str1 = v1?.ToString();
                var str2 = v2?.ToString();
                if (!string.IsNullOrEmpty(str1))
                    processedV1 = context.GetNormalizedText(str1);
                if (!string.IsNullOrEmpty(str2))
                    processedV2 = context.GetNormalizedText(str2);
            }

            var ruleScore = strategy.Calculate(processedV1, processedV2, rule.Parameter, context);

            // 4. Veto 检查
            if (rule.IsVeto && ruleScore < rule.VetoThreshold)
            {
                return 0.0;
            }

            // 5. 权重累加
            totalScore += ruleScore * rule.Weight;
            maxPossibleScore += rule.Weight;
        }

        if (maxPossibleScore == 0) return 0;
        return (totalScore / maxPossibleScore) * 100;
    }

    private object? GetPropertyValue(Resource resource, ComparisonRule rule)
    {
        // Internal properties are unscoped; an explicitly pinned scope needs no resolution.
        if (rule.PropertyPool == PropertyPool.Internal || rule.PropertyValueScope.HasValue)
        {
            var (_, bizValue) = resource.GetPropertyValue(rule.PropertyPool, rule.PropertyId, rule.PropertyValueScope);
            return bizValue;
        }

        return _scopeResolver.Resolve(resource, rule.PropertyPool, rule.PropertyId)?.BizValue;
    }

    /// <summary>
    /// Calculates similarity and returns detailed information for each rule
    /// </summary>
    private (double Score, List<RuleScoreDetail> Details) CalculateSimilarityWithDetails(
        Resource r1, Resource r2, ComparisonPlan plan, List<ComparisonRuleDbModel> rulesDb, ComparisonContext context)
    {
        double totalScore = 0;
        double maxPossibleScore = 0;
        var details = new List<RuleScoreDetail>();

        foreach (var rule in plan.Rules.OrderBy(r => r.Order))
        {
            var ruleDb = rulesDb.FirstOrDefault(r => r.Id == rule.Id);
            var v1 = GetPropertyValue(r1, rule);
            var v2 = GetPropertyValue(r2, rule);

            var detail = new RuleScoreDetail
            {
                RuleId = rule.Id,
                Order = rule.Order,
                Weight = rule.Weight,
                Value1 = SerializeValue(v1),
                Value2 = SerializeValue(v2)
            };

            // 1. 双边空值处理
            if (v1 == null && v2 == null)
            {
                switch (rule.BothNullBehavior)
                {
                    case NullValueBehavior.Skip:
                        detail.IsSkipped = true;
                        details.Add(detail);
                        continue;
                    case NullValueBehavior.Fail:
                        if (rule.IsVeto)
                        {
                            detail.IsVetoed = true;
                            detail.Score = 0;
                            details.Add(detail);
                            return (0.0, details);
                        }
                        detail.Score = 0;
                        maxPossibleScore += rule.Weight;
                        details.Add(detail);
                        continue;
                    case NullValueBehavior.Pass:
                        detail.Score = 1.0;
                        totalScore += 1.0 * rule.Weight;
                        maxPossibleScore += rule.Weight;
                        details.Add(detail);
                        continue;
                }
            }

            // 2. 单边空值处理
            if (v1 == null || v2 == null)
            {
                switch (rule.OneNullBehavior)
                {
                    case NullValueBehavior.Skip:
                        detail.IsSkipped = true;
                        details.Add(detail);
                        continue;
                    case NullValueBehavior.Fail:
                        if (rule.IsVeto)
                        {
                            detail.IsVetoed = true;
                            detail.Score = 0;
                            details.Add(detail);
                            return (0.0, details);
                        }
                        detail.Score = 0;
                        maxPossibleScore += rule.Weight;
                        details.Add(detail);
                        continue;
                    case NullValueBehavior.Pass:
                        detail.Score = 1.0;
                        totalScore += 1.0 * rule.Weight;
                        maxPossibleScore += rule.Weight;
                        details.Add(detail);
                        continue;
                }
            }

            // 3. 计算规则得分
            if (!_strategies.TryGetValue(rule.Mode, out var strategy))
            {
                detail.IsSkipped = true;
                details.Add(detail);
                continue;
            }

            // 3.1 预处理：文本标准化
            var processedV1 = v1;
            var processedV2 = v2;
            if (rule.Normalize)
            {
                var str1 = v1?.ToString();
                var str2 = v2?.ToString();
                if (!string.IsNullOrEmpty(str1))
                    processedV1 = context.GetNormalizedText(str1);
                if (!string.IsNullOrEmpty(str2))
                    processedV2 = context.GetNormalizedText(str2);
            }

            var ruleScore = strategy.Calculate(processedV1, processedV2, rule.Parameter, context);
            detail.Score = ruleScore;

            // 4. Veto 检查
            if (rule.IsVeto && ruleScore < rule.VetoThreshold)
            {
                detail.IsVetoed = true;
                details.Add(detail);
                return (0.0, details);
            }

            // 5. 权重累加
            totalScore += ruleScore * rule.Weight;
            maxPossibleScore += rule.Weight;
            details.Add(detail);
        }

        var finalScore = maxPossibleScore == 0 ? 0 : (totalScore / maxPossibleScore) * 100;
        return (finalScore, details);
    }

    private static string? SerializeValue(object? value)
    {
        if (value == null) return null;
        if (value is string str) return str;
        try
        {
            return System.Text.Json.JsonSerializer.Serialize(value, System.Text.Json.JsonSerializerOptions.Web);
        }
        catch
        {
            return value.ToString();
        }
    }

    #endregion
}
