using System.Reflection;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.InsideWorld.Models.Constants.Aos;
using Bakabase.Modules.Comparison.Abstractions.Services;
using Bakabase.Modules.Comparison.Models.Domain;
using Bakabase.Modules.Comparison.Models.Domain.Constants;
using Bakabase.Modules.Comparison.Models.Input;
using Bakabase.Modules.Comparison.Extensions;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Abstractions.Services;
using ComparisonApi = Bakabase.Service.Extensions.ComparisonExtensions;
using ServiceInput = Bakabase.Service.Models.Input;
using ServiceView = Bakabase.Service.Models.View;

namespace Bakabase.Modules.Comparison.Tests;

/// <summary>
/// Integration coverage for ComparisonService: plan CRUD, the public
/// CalculateSimilarity scoring contract (weights, veto, null-value behaviors),
/// and end-to-end ExecuteComparisonAsync grouping over path-mark-synced resources.
/// </summary>
[TestClass]
public sealed class ComparisonServiceTests
{
    private string _testRoot = null!;
    private IServiceProvider _sp = null!;
    private IComparisonService _service = null!;
    private const double Delta = 1e-9;

    [TestInitialize]
    public async Task Setup()
    {
        _sp = await TestServiceBuilder.BuildServiceProvider();
        _service = _sp.GetRequiredService<IComparisonService>();
        _testRoot = Path.Combine(
            Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)!,
            $"ComparisonServiceTests.{DateTime.Now:yyyyMMddHHmmssfff}.{Guid.NewGuid():N}");
        Directory.CreateDirectory(_testRoot);
    }

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_testRoot))
        {
            try { Directory.Delete(_testRoot, true); } catch { }
        }
    }

    /// <summary>
    /// Creates directory resources two layers deep (testRoot/{parent}/{name}) via a
    /// layer-2 resource path mark + sync. Distinct parents let two resources share a
    /// filename, which is what the comparison-by-filename tests rely on.
    /// </summary>
    private async Task SeedResources(params (string Parent, string[] Names)[] groups)
    {
        foreach (var (parent, names) in groups)
        {
            foreach (var name in names)
            {
                Directory.CreateDirectory(Path.Combine(_testRoot, parent, name));
            }
        }

        await _sp.GetRequiredService<IPathMarkService>().Add(new PathMark
        {
            Path = _testRoot,
            Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer,
                Layer = 2,
                FsTypeFilter = PathFilterFsType.Directory
            }),
            Priority = 100
        });

        await _sp.GetRequiredService<ResourceSyncService>().SyncResources(
            ResourceSource.PathMark, null, null, new PauseToken(), CancellationToken.None);
    }

    private static Resource Res(string path, DateTime? playedAt = null)
        => new() { Path = path, PlayedAt = playedAt };

    private static ComparisonPlan Plan(params ComparisonRule[] rules)
        => new() { Threshold = 80, Rules = rules.ToList() };

    private static ComparisonRule Rule(
        InternalProperty property,
        ComparisonMode mode,
        int weight = 1,
        int order = 0,
        bool isVeto = false,
        double vetoThreshold = 1.0,
        NullValueBehavior bothNull = NullValueBehavior.Skip,
        NullValueBehavior oneNull = NullValueBehavior.Skip)
        => new()
        {
            Order = order,
            PropertyPool = PropertyPool.Internal,
            PropertyId = (int)property,
            Mode = mode,
            Weight = weight,
            IsVeto = isVeto,
            VetoThreshold = vetoThreshold,
            BothNullBehavior = bothNull,
            OneNullBehavior = oneNull
        };

    private static ComparisonRuleInputModel FilenameRuleInput(int order = 0, int weight = 1)
        => new()
        {
            Order = order,
            PropertyPool = PropertyPool.Internal,
            PropertyId = (int)InternalProperty.Filename,
            Mode = ComparisonMode.StrictEqual,
            Weight = weight
        };

    private Task ExecutePlan(int planId) => _service.ExecuteComparisonAsync(
        planId, (_, _) => Task.CompletedTask, new PauseToken(), CancellationToken.None);

    #region Plan CRUD

    [TestMethod]
    public async Task CreatePlan_PersistsNameThresholdAndRules()
    {
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "dedupe",
            Threshold = 65,
            Rules = [FilenameRuleInput(0), FilenameRuleInput(1)]
        });

        Assert.IsTrue(plan.Id > 0);
        var fetched = await _service.GetPlanDbModelAsync(plan.Id);
        Assert.IsNotNull(fetched);
        Assert.AreEqual("dedupe", fetched!.Value.Plan.Name);
        Assert.AreEqual(65, fetched.Value.Plan.Threshold, Delta);
        Assert.AreEqual(2, fetched.Value.Rules.Count);
    }

    [TestMethod]
    public async Task GetPlanDbModel_NonExistent_ReturnsNull()
        => Assert.IsNull(await _service.GetPlanDbModelAsync(999999));

    [TestMethod]
    public async Task GetAllPlanDbModels_ReturnsEveryCreatedPlan()
    {
        await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel { Name = "p1", Rules = [FilenameRuleInput()] });
        await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel { Name = "p2", Rules = [FilenameRuleInput()] });
        await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel { Name = "p3", Rules = [FilenameRuleInput()] });

        Assert.AreEqual(3, (await _service.GetAllPlanDbModelsAsync()).Count);
    }

    [TestMethod]
    public async Task UpdatePlan_ChangesNameAndThreshold_LeavesRulesUntouchedWhenNull()
    {
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "before", Threshold = 50, Rules = [FilenameRuleInput()]
        });

        await _service.UpdatePlanAsync(plan.Id, new ComparisonPlanPatchInputModel
        {
            Name = "after", Threshold = 90
        });

        var fetched = await _service.GetPlanDbModelAsync(plan.Id);
        Assert.AreEqual("after", fetched!.Value.Plan.Name);
        Assert.AreEqual(90, fetched.Value.Plan.Threshold, Delta);
        Assert.AreEqual(1, fetched.Value.Rules.Count);
    }

    [TestMethod]
    public async Task UpdatePlan_AllFieldsAndReorderingPreserveUnchangedRuleIdsAcrossRetries()
    {
        var first = FilenameRuleInput(weight: 4) with {Parameter = """{"one":1,"two":2}"""};
        var second = FilenameRuleInput(weight: 2);
        var plan = await _service.CreatePlanAsync(new() {Name = "original", Rules = [first, second]});
        var originalIds = plan.Rules.Select(rule => rule.Id).ToArray();
        var weights = new List<ComparisonPreferenceWeight> {new(ComparisonPreferenceDimension.Size, 70)};
        var patch = new ComparisonPlanPatchInputModel
        {
            Name = "edited", Search = new ResourceSearch {Tags = [ResourceTag.Pinned]}, Threshold = 74,
            Rules = [second, first with {Parameter = """{ "two":2,"one":1}"""}, FilenameRuleInput(weight: 9)],
            PreferenceWeights = weights,
        };

        await _service.UpdatePlanAsync(plan.Id, patch);
        var edited = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
        Assert.AreEqual("edited", edited.Plan.Name);
        Assert.AreEqual(74d, edited.Plan.Threshold);
        CollectionAssert.AreEqual(new[] {ResourceTag.Pinned},
            JsonConvert.DeserializeObject<Bakabase.Modules.Search.Models.Db.ResourceSearchDbModel>(edited.Plan.SearchJson!)!.Tags);
        CollectionAssert.AreEqual(weights, edited.Plan.GetPreferenceWeights());
        var ids = edited.Rules.Select(rule => rule.Id).ToArray();
        Assert.AreEqual(originalIds[1], ids[0]);
        Assert.AreEqual(originalIds[0], ids[1]);
        Assert.IsFalse(originalIds.Contains(ids[2]));
        CollectionAssert.AreEqual(new[] {0, 1, 2}, edited.Rules.Select(rule => rule.Order).ToArray());

        await _service.UpdatePlanAsync(plan.Id, patch);
        await _service.UpdatePlanAsync(plan.Id, new() {PreferenceWeights = ComparisonPreferenceWeight.Defaults()});
        var final = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
        CollectionAssert.AreEqual(ids, final.Rules.Select(r => r.Id).ToArray());
        CollectionAssert.AreEqual(ComparisonPreferenceWeight.Defaults(), final.Plan.GetPreferenceWeights());
        Assert.AreEqual(edited.Plan.SearchJson, final.Plan.SearchJson);
        Assert.AreEqual(edited.Plan.Name, final.Plan.Name);
        Assert.AreEqual(edited.Plan.Threshold, final.Plan.Threshold);
        var list = (await _service.GetAllPlanDbModelsAsync()).Single(p => p.Plan.Id == plan.Id);
        CollectionAssert.AreEqual(ids, list.Rules.Select(rule => rule.Id).ToArray());
    }

    [TestMethod]
    public async Task FailingRuleWriteRollsBackFieldsAndRulesAndAllowsRetryInSameScope()
    {
        var plan = await _service.CreatePlanAsync(new() { Name = "before", Threshold = 41,
            Search = new ResourceSearch { Tags = [ResourceTag.Pinned] }, Rules = [FilenameRuleInput(weight: 2)] });
        var before = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
        var db = _sp.GetRequiredService<BakabaseDbContext>();
        await db.Database.ExecuteSqlRawAsync("""
            CREATE TRIGGER FailComparisonRuleInsert BEFORE INSERT ON ComparisonRules WHEN NEW.Weight = 8
            BEGIN SELECT RAISE(ABORT, 'simulated rule write failure'); END;
            """);
        var draft = new ComparisonPlanPatchInputModel { Name = "retry", Threshold = 85, Search = new ResourceSearch(),
            PreferenceWeights = [new(ComparisonPreferenceDimension.Size, 100)], Rules = [FilenameRuleInput(weight: 8)] };
        try
        {
            await Assert.ThrowsExceptionAsync<DbUpdateException>(() => _service.UpdatePlanAsync(plan.Id, draft));
        }
        finally { await db.Database.ExecuteSqlRawAsync("DROP TRIGGER FailComparisonRuleInsert"); }

        var unchanged = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
        Assert.AreEqual(before.Plan, unchanged.Plan);
        CollectionAssert.AreEqual(before.Rules, unchanged.Rules);
        await _service.UpdatePlanAsync(plan.Id, draft);
        var retried = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
        Assert.AreEqual("retry", retried.Plan.Name);
        Assert.AreEqual(8, retried.Rules.Single().Weight);
        Assert.AreNotEqual(before.Rules.Single().Id, retried.Rules.Single().Id);
    }

    [TestMethod]
    public async Task KeywordsRoundTripSeparatelyFromFiltersAndCanBeReplacedOrCleared()
    {
        await SeedResources(("kept-a", ["Mango", "Apple"]), ("kept-b", ["Mango", "Apple"]), ("excluded", ["Mango", "Apple"]));
        var properties = _sp.GetRequiredService<IPropertyService>();
        var localizer = _sp.GetRequiredService<IPropertyLocalizer>();
        var resources = _sp.GetRequiredService<IResourceService>();
        var create = new ServiceInput.ComparisonPlanCreateInputModel
        {
            Name = "Keyword plan", Rules = [FilenameRuleInput()],
            Search = new ServiceInput.ResourceSearchInputModel {Keyword = "Mango"}
        };
        var plan = await _service.CreatePlanAsync(await ComparisonApi.ToModuleInputModel(create, properties));
        var explicitGroup = new ServiceInput.ResourceSearchFilterGroupInputModel
        {
            Combinator = SearchCombinator.And, Filters = [new() { PropertyPool = PropertyPool.Internal,
                PropertyId = (int)InternalProperty.DirectoryPath, Operation = SearchOperation.Contains, DbValue = "kept-" }]
        };

        async Task<ServiceView.ResourceSearchViewModel> ReadSavedQuery()
        {
            var saved = (await _service.GetPlanDbModelAsync(plan.Id))!.Value;
            var view = await ComparisonApi.ToServiceViewModel(
                saved.Plan, saved.Rules.Select(r => r.ToViewModel()).ToList(), properties, localizer, resources);
            return view.Search!;
        }
        async Task SetSearch(string? keyword, ServiceInput.ResourceSearchFilterGroupInputModel? group)
        {
            var patch = new ServiceInput.ComparisonPlanPatchInputModel { Search = new() {Keyword = keyword, Group = group} };
            await _service.UpdatePlanAsync(plan.Id, await ComparisonApi.ToModuleInputModel(patch, properties));
        }
        async Task<string[]> MatchedPaths()
        {
            await ExecutePlan(plan.Id);
            var groups = (await _service.SearchResultGroupsAsync(plan.Id, new())).Data!;
            var ids = groups.SelectMany(g => g.Members!).Select(m => m.ResourceId).ToArray();
            return (await resources.GetByKeys(ids)).Select(r => Path.GetRelativePath(_testRoot, r.Path!).Replace('\\', '/')).ToArray();
        }

        var saved = await ReadSavedQuery();
        Assert.AreEqual("Mango", saved.Keyword);
        Assert.IsNull(saved.Group);
        CollectionAssert.AreEquivalent(new[] {"kept-a/Mango", "kept-b/Mango", "excluded/Mango"}, await MatchedPaths());

        await SetSearch("Apple", explicitGroup);
        saved = await ReadSavedQuery();
        Assert.AreEqual("Apple", saved.Keyword);
        Assert.AreEqual((int)InternalProperty.DirectoryPath, saved.Group!.Filters!.Single().PropertyId);
        Assert.IsFalse(saved.Group.Groups?.Any() == true);
        CollectionAssert.AreEquivalent(new[] {"kept-a/Apple", "kept-b/Apple"}, await MatchedPaths());

        await SetSearch(null, explicitGroup);
        saved = await ReadSavedQuery();
        Assert.IsNull(saved.Keyword);
        Assert.AreEqual((int)InternalProperty.DirectoryPath, saved.Group!.Filters!.Single().PropertyId);
        CollectionAssert.AreEquivalent(new[] {"kept-a/Apple", "kept-b/Apple", "kept-a/Mango", "kept-b/Mango"}, await MatchedPaths());

        // An old plan with a filename condition contains no evidence that it was originally typed as a keyword.
        explicitGroup.Filters![0].PropertyId = (int)InternalProperty.Filename;
        explicitGroup.Filters[0].DbValue = "Apple";
        await SetSearch(null, explicitGroup);
        saved = await ReadSavedQuery();
        Assert.IsNull(saved.Keyword);
        Assert.AreEqual("Apple", saved.Group!.Filters!.Single().DbValue);
        CollectionAssert.AreEquivalent(new[] {"kept-a/Apple", "kept-b/Apple", "excluded/Apple"}, await MatchedPaths());
    }

    [TestMethod]
    public async Task UpdatePlan_NonNullRules_ReplacesEntireRuleSet()
    {
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "p", Rules = [FilenameRuleInput(0), FilenameRuleInput(1), FilenameRuleInput(2)]
        });

        await _service.UpdatePlanAsync(plan.Id, new ComparisonPlanPatchInputModel
        {
            Rules = [FilenameRuleInput(0)]
        });

        Assert.AreEqual(1, (await _service.GetPlanDbModelAsync(plan.Id))!.Value.Rules.Count);
    }

    [TestMethod]
    public async Task DeletePlan_RemovesPlan()
    {
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "doomed", Rules = [FilenameRuleInput()]
        });

        await _service.DeletePlanAsync(plan.Id);
        Assert.IsNull(await _service.GetPlanDbModelAsync(plan.Id));
    }

    [TestMethod]
    public async Task DuplicatePlan_CopiesRulesAndMarksCopy()
    {
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "original", Threshold = 70, Rules = [FilenameRuleInput(0), FilenameRuleInput(1)]
        });

        var copy = await _service.DuplicatePlanAsync(plan.Id);
        Assert.AreNotEqual(plan.Id, copy.Id);
        Assert.AreEqual("original (Copy)", copy.Name);
        Assert.AreEqual(70, copy.Threshold, Delta);
        Assert.AreEqual(2, copy.Rules.Count);
        Assert.AreEqual(2, (await _service.GetAllPlanDbModelsAsync()).Count);
    }

    #endregion

    #region CalculateSimilarity

    [TestMethod]
    public void CalculateSimilarity_IdenticalFilename_Returns100()
        => Assert.AreEqual(100, _service.CalculateSimilarity(
            Res("/lib/Title"), Res("/other/Title"),
            Plan(Rule(InternalProperty.Filename, ComparisonMode.StrictEqual))), Delta);

    [TestMethod]
    public void CalculateSimilarity_DifferentFilename_ReturnsZero()
        => Assert.AreEqual(0, _service.CalculateSimilarity(
            Res("/lib/Alpha"), Res("/lib/Beta"),
            Plan(Rule(InternalProperty.Filename, ComparisonMode.StrictEqual))), Delta);

    [TestMethod]
    public void CalculateSimilarity_TextSimilarity_ScoresPartialOverlap()
        // char sets {a,b,c} vs {a,b,d}: Jaccard 2/4 -> 0.5 -> 50%.
        => Assert.AreEqual(50, _service.CalculateSimilarity(
            Res("/lib/abc"), Res("/lib/abd"),
            Plan(Rule(InternalProperty.Filename, ComparisonMode.TextSimilarity))), Delta);

    [TestMethod]
    public void CalculateSimilarity_WeightedRules_AverageByWeight()
    {
        // Filename matches (weight 3), directory differs (weight 1): 3/4 -> 75%.
        var score = _service.CalculateSimilarity(
            Res("/libA/Same"), Res("/libB/Same"),
            Plan(
                Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, weight: 3, order: 0),
                Rule(InternalProperty.DirectoryPath, ComparisonMode.StrictEqual, weight: 1, order: 1)));
        Assert.AreEqual(75, score, Delta);
    }

    [TestMethod]
    public void CalculateSimilarity_VetoRuleBelowThreshold_ZerosWholeScore()
    {
        // The veto rule (filename) fails -> 0 regardless of the matching directory rule.
        var score = _service.CalculateSimilarity(
            Res("/lib/Alpha"), Res("/lib/Beta"),
            Plan(
                Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, isVeto: true, order: 0),
                Rule(InternalProperty.DirectoryPath, ComparisonMode.StrictEqual, order: 1)));
        Assert.AreEqual(0, score, Delta);
    }

    [TestMethod]
    public void CalculateSimilarity_VetoRuleMet_DoesNotZeroScore()
    {
        // The veto rule passes -> normal weighted scoring applies.
        var score = _service.CalculateSimilarity(
            Res("/lib/Same"), Res("/lib/Same"),
            Plan(
                Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, isVeto: true, order: 0),
                Rule(InternalProperty.DirectoryPath, ComparisonMode.StrictEqual, order: 1)));
        Assert.AreEqual(100, score, Delta);
    }

    [TestMethod]
    public void CalculateSimilarity_BothNullSkip_OnlyRuleSkipped_ReturnsZero()
        // PlayedAt is null on both, the sole rule is skipped -> no scorable rule -> 0.
        => Assert.AreEqual(0, _service.CalculateSimilarity(
            Res("/lib/A"), Res("/lib/B"),
            Plan(Rule(InternalProperty.PlayedAt, ComparisonMode.StrictEqual,
                bothNull: NullValueBehavior.Skip))), Delta);

    [TestMethod]
    public void CalculateSimilarity_BothNullPassVsFail_DiffersByBehavior()
    {
        var pass = Plan(
            Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, order: 0),
            Rule(InternalProperty.PlayedAt, ComparisonMode.StrictEqual, order: 1,
                bothNull: NullValueBehavior.Pass));
        var fail = Plan(
            Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, order: 0),
            Rule(InternalProperty.PlayedAt, ComparisonMode.StrictEqual, order: 1,
                bothNull: NullValueBehavior.Fail));

        // Filename matches; the null PlayedAt rule counts as a match (Pass) or a miss (Fail).
        Assert.AreEqual(100, _service.CalculateSimilarity(Res("/lib/X"), Res("/lib/X"), pass), Delta);
        Assert.AreEqual(50, _service.CalculateSimilarity(Res("/lib/X"), Res("/lib/X"), fail), Delta);
    }

    [TestMethod]
    public void CalculateSimilarity_OneNullFail_CountsAsMissNotVeto()
    {
        // One resource has PlayedAt, the other does not: OneNull=Fail adds weight to the
        // denominator only. The filename rule still matches -> 1/2 -> 50%.
        var score = _service.CalculateSimilarity(
            Res("/lib/X", DateTime.Now), Res("/lib/X"),
            Plan(
                Rule(InternalProperty.Filename, ComparisonMode.StrictEqual, order: 0),
                Rule(InternalProperty.PlayedAt, ComparisonMode.StrictEqual, order: 1,
                    oneNull: NullValueBehavior.Fail)));
        Assert.AreEqual(50, score, Delta);
    }

    #endregion

    #region ExecuteComparison

    [TestMethod]
    public async Task Execute_GroupsResourcesWithIdenticalFilename()
    {
        // Two "Alpha" directories under different parents -> one duplicate pair.
        await SeedResources(("g1", ["Alpha", "Beta"]), ("g2", ["Alpha", "Gamma"]));

        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "by-name", Threshold = 50, Rules = [FilenameRuleInput()]
        });
        await ExecutePlan(plan.Id);

        var results = await _service.SearchResultGroupsAsync(plan.Id, new ComparisonResultSearchInputModel());
        Assert.AreEqual(1, results.Data!.Count);
        Assert.AreEqual(2, results.Data![0].MemberCount);

        var memberIds = await _service.GetResultGroupResourceIdsAsync(results.Data![0].Id);
        Assert.AreEqual(2, memberIds.Count);
        Assert.AreEqual(2, memberIds.Distinct().Count());
    }

    [TestMethod]
    public async Task InterruptedRerunKeepsOldSnapshotAndDeletionWhileScoringCannotResurrectMembers()
    {
        await SeedResources(("one", ["Dup"]), ("two", ["Dup"]), ("three", ["Dup"]));
        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "rerun", Threshold = 90, Rules = [FilenameRuleInput()]
        });
        await ExecutePlan(plan.Id);
        var original = (await _service.SearchResultGroupsAsync(plan.Id, new())).Data!.Single();
        Assert.AreEqual(3, original.MemberCount);
        using var cancel = new CancellationTokenSource();
        await Assert.ThrowsExceptionAsync<OperationCanceledException>(async () =>
            await _service.ExecuteComparisonAsync(plan.Id, (_, _) => { cancel.Cancel(); return Task.CompletedTask; },
                new PauseToken(), cancel.Token));
        var retained = (await _service.SearchResultGroupsAsync(plan.Id, new())).Data!.Single();
        Assert.AreEqual(original.Id, retained.Id);
        Assert.AreEqual(3, retained.MemberCount);

        var removed = original.Members!.First().ResourceId;
        await _service.ExecuteComparisonAsync(plan.Id, async (_, _) =>
        {
            using var other = _sp.CreateScope();
            await other.ServiceProvider.GetRequiredService<IResourceService>().DeleteByKeys([removed]);
        }, new PauseToken(), CancellationToken.None);
        var current = (await _service.SearchResultGroupsAsync(plan.Id, new())).Data!.Single();
        Assert.AreEqual(2, current.MemberCount);
        Assert.IsFalse(current.Members!.Any(m => m.ResourceId == removed));
        Assert.AreEqual(1, (await _service.GetResultGroupPairsAsync(current.Id)).TotalCount);
    }

    [TestMethod]
    public async Task Execute_NoDuplicateFilenames_ProducesNoGroups()
    {
        await SeedResources(("g1", ["A", "B", "C"]));

        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "by-name", Threshold = 50, Rules = [FilenameRuleInput()]
        });
        await ExecutePlan(plan.Id);

        var results = await _service.SearchResultGroupsAsync(plan.Id, new ComparisonResultSearchInputModel());
        Assert.AreEqual(0, results.Data!.Count);
    }

    [TestMethod]
    public async Task Execute_SetsLastRunAt()
    {
        await SeedResources(("g1", ["A", "B"]));

        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "p", Threshold = 50, Rules = [FilenameRuleInput()]
        });
        Assert.IsNull((await _service.GetPlanDbModelAsync(plan.Id))!.Value.Plan.LastRunAt);

        await ExecutePlan(plan.Id);

        Assert.IsNotNull((await _service.GetPlanDbModelAsync(plan.Id))!.Value.Plan.LastRunAt);
    }

    [TestMethod]
    public async Task Execute_ClearResults_RemovesGroups()
    {
        await SeedResources(("g1", ["Dup"]), ("g2", ["Dup"]));

        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "p", Threshold = 50, Rules = [FilenameRuleInput()]
        });
        await ExecutePlan(plan.Id);
        Assert.AreEqual(1,
            (await _service.SearchResultGroupsAsync(plan.Id, new ComparisonResultSearchInputModel())).Data!.Count);

        await _service.ClearResultsAsync(plan.Id);
        Assert.AreEqual(0,
            (await _service.SearchResultGroupsAsync(plan.Id, new ComparisonResultSearchInputModel())).Data!.Count);
    }

    [TestMethod]
    public async Task Execute_FewerThanTwoResources_ProducesNoGroups()
    {
        await SeedResources(("g1", ["Only"]));

        var plan = await _service.CreatePlanAsync(new ComparisonPlanCreateInputModel
        {
            Name = "p", Threshold = 50, Rules = [FilenameRuleInput()]
        });
        await ExecutePlan(plan.Id);

        var results = await _service.SearchResultGroupsAsync(plan.Id, new ComparisonResultSearchInputModel());
        Assert.AreEqual(0, results.Data!.Count);
    }

    #endregion
}
