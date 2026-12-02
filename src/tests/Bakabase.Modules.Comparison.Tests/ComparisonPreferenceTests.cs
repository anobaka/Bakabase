using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Comparison.Abstractions.Services;
using Bakabase.Modules.Comparison.Extensions;
using Bakabase.Modules.Comparison.Models.Db;
using Bakabase.Modules.Comparison.Models.Domain;
using Bakabase.Modules.Comparison.Models.Domain.Constants;
using Bakabase.Modules.Comparison.Models.Input;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Orm;
using Bootstrap.Components.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ReservedValue = Bakabase.Abstractions.Models.Domain.ReservedPropertyValue;

namespace Bakabase.Modules.Comparison.Tests;

[TestClass]
public class ComparisonPreferenceTests
{
    private IServiceProvider _services = null!;
    private IComparisonService _comparison = null!;
    private BakabaseDbContext _db = null!;
    private string _root = null!;

    [TestInitialize]
    public async Task Start()
    {
        _services = await TestServiceBuilder.BuildServiceProvider();
        _comparison = _services.GetRequiredService<IComparisonService>();
        _db = _services.GetRequiredService<BakabaseDbContext>();
        _root = Directory.CreateDirectory(TestServiceBuilder.NewTestDirectory()).FullName;
    }

    [TestCleanup]
    public void Finish()
    {
        (_services as IDisposable)?.Dispose();
        Directory.Delete(_root, true);
    }

    private static List<ComparisonPreferenceWeight> Weights(int metadata, int size) =>
        [new(ComparisonPreferenceDimension.MetadataCoverage, metadata), new(ComparisonPreferenceDimension.Size, size)];

    private async Task AddResources(params ResourceDbModel[] rows) =>
        await _services.GetRequiredService<FullMemoryCacheResourceService<BakabaseDbContext, ResourceDbModel, int>>()
            .AddRange(rows.ToList());

    private Task Execute(int id) => _comparison.ExecuteComparisonAsync(id, (_, _) => Task.CompletedTask,
        new PauseToken(), CancellationToken.None);

    [TestMethod]
    public async Task ChangingRelativeWeightsFlipsKeeperButRetainsPairAndRuleScore()
    {
        var richRoot = Directory.CreateDirectory(Path.Combine(_root, "rich")).FullName;
        var rich = new ResourceDbModel { Path = Path.Combine(richRoot, "Album"), IsFile = true };
        File.WriteAllBytes(rich.Path, new byte[10]);
        var large = new ResourceDbModel { Path = Directory.CreateDirectory(Path.Combine(_root, "large", "Album")).FullName };
        var nested = Directory.CreateDirectory(Path.Combine(large.Path, "nested")).FullName;
        File.WriteAllBytes(Path.Combine(large.Path, "first"), new byte[75]);
        File.WriteAllBytes(Path.Combine(nested, "second"), new byte[25]);
        if (!OperatingSystem.IsWindows())
        {
            var outside = Path.Combine(_root, "outside");
            File.WriteAllBytes(outside, new byte[4000]);
            File.CreateSymbolicLink(Path.Combine(nested, "external"), outside);
            Directory.CreateSymbolicLink(Path.Combine(nested, "cycle"), large.Path);
        }

        await AddResources(rich, large);
        var reserved = _services.GetRequiredService<IReservedPropertyValueService>();
        await reserved.Add(new ReservedValue {ResourceId = rich.Id, Scope = (int)PropertyValueScope.Manual, Rating = 0, Introduction = "Reviewed"});
        await reserved.Add(new ReservedValue {ResourceId = rich.Id, Scope = (int)PropertyValueScope.Synchronization, Introduction = "Same field"});
        await reserved.Add(new ReservedValue {ResourceId = large.Id, Scope = (int)PropertyValueScope.Manual, Name = "Edition", Introduction = "  ", CoverPaths = []});
        var plan = await _comparison.CreatePlanAsync(new()
        {
            Name = "weighted", PreferenceWeights = Weights(90, 10), Threshold = 99,
            Rules = [new() {PropertyPool = PropertyPool.Internal, PropertyId = (int)InternalProperty.Filename,
                Mode = ComparisonMode.StrictEqual, Weight = 1}]
        });
        await Execute(plan.Id);
        var first = (await _comparison.SearchResultGroupsAsync(plan.Id, new())).Data!.Single();
        var before = (await _comparison.GetResultGroupPairsAsync(first.Id)).Pairs.Single();
        var firstMembers = first.Members!.ToDictionary(m => m.ResourceId);
        Assert.AreEqual(10L, firstMembers[rich.Id].SizeBytes);
        Assert.AreEqual(100L, firstMembers[large.Id].SizeBytes);
        Assert.AreEqual(rich.Id, firstMembers.Values.Single(m => m.IsSuggestedPrimary).ResourceId);
        Assert.AreEqual(91d, firstMembers[rich.Id].PreferenceScore!.Value, 1e-8);
        Assert.AreEqual(55d, firstMembers[large.Id].PreferenceScore!.Value, 1e-8);

        await _comparison.UpdatePlanAsync(plan.Id, new() {PreferenceWeights = Weights(10, 90)});
        await _comparison.UpdatePlanAsync(plan.Id, new() {Name = "prefer size"});
        var copy = await _comparison.DuplicatePlanAsync(plan.Id);
        CollectionAssert.AreEqual(Weights(10, 90), copy.PreferenceWeights);
        await Execute(plan.Id);
        var second = (await _comparison.SearchResultGroupsAsync(plan.Id, new())).Data!.Single();
        var secondMembers = second.Members!.ToDictionary(m => m.ResourceId);
        Assert.AreEqual(large.Id, secondMembers.Values.Single(m => m.IsSuggestedPrimary).ResourceId);
        Assert.AreEqual(19d, secondMembers[rich.Id].PreferenceScore!.Value, 1e-8);
        Assert.AreEqual(95d, secondMembers[large.Id].PreferenceScore!.Value, 1e-8);
        var after = (await _comparison.GetResultGroupPairsAsync(second.Id)).Pairs.Single();
        CollectionAssert.AreEquivalent(new[]{before.Resource1Id, before.Resource2Id}, new[]{after.Resource1Id, after.Resource2Id});
        Assert.AreEqual(100d, before.TotalScore);
        Assert.AreEqual(before.TotalScore, after.TotalScore);
        Assert.AreEqual(before.RuleScores!.Single().Score, after.RuleScores!.Single().Score);

        // An unavailable member must not compete as a zero-byte file with an otherwise trusted size.
        File.Delete(rich.Path);
        await Execute(plan.Id);
        var incomplete = (await _comparison.SearchResultGroupsAsync(plan.Id, new())).Data!.Single()
            .Members!.ToDictionary(m => m.ResourceId);
        Assert.IsNull(incomplete[rich.Id].SizeBytes);
        Assert.AreEqual(100L, incomplete[large.Id].SizeBytes);
        Assert.AreEqual(100d, incomplete[rich.Id].PreferenceScore!.Value, 1e-8);
        Assert.AreEqual(50d, incomplete[large.Id].PreferenceScore!.Value, 1e-8);
        Assert.IsTrue(incomplete[rich.Id].IsSuggestedPrimary);
    }

    [TestMethod]
    public async Task OpeningOldResultsRetainsKeeperAndDistinguishesEmptyFilesAndFoldersFromUnavailableSizes()
    {
        var plan = new ComparisonPlanDbModel {Name = "saved before weights"};
        _db.ComparisonPlans.Add(plan);
        await _db.SaveChangesAsync();
        CollectionAssert.AreEqual(Weights(1, 0), (await _comparison.GetPlanDbModelAsync(plan.Id))!.Value.Plan.GetPreferenceWeights());
        CollectionAssert.AreEqual(Weights(1, 0), (await _comparison.DuplicatePlanAsync(plan.Id)).PreferenceWeights);

        var emptyFile = new ResourceDbModel {Path = Path.Combine(_root, "zero"), IsFile = true};
        var emptyFolder = new ResourceDbModel {Path = Directory.CreateDirectory(Path.Combine(_root, "empty")).FullName};
        var missing = new ResourceDbModel {Path = Path.Combine(_root, "offline"), IsFile = true};
        var placeholder = new ResourceDbModel {Path = null};
        File.WriteAllBytes(emptyFile.Path, []);
        await AddResources(emptyFile, emptyFolder, missing, placeholder);
        var group = new ComparisonResultGroupDbModel {PlanId = plan.Id, MemberCount = 4};
        _db.ComparisonResultGroups.Add(group);
        await _db.SaveChangesAsync();
        var ids = new[] {emptyFile.Id, emptyFolder.Id, missing.Id, placeholder.Id};
        _db.ComparisonResultGroupMembers.AddRange(ids.Select(id => new ComparisonResultGroupMemberDbModel
            {GroupId = group.Id, ResourceId = id, IsSuggestedPrimary = id == missing.Id}));
        await _db.SaveChangesAsync();

        var rows = (await _comparison.SearchResultGroupsAsync(plan.Id, new())).Data!.Single().Members!.ToDictionary(m => m.ResourceId);
        Assert.AreEqual(0L, rows[emptyFile.Id].SizeBytes);
        Assert.AreEqual(0L, rows[emptyFolder.Id].SizeBytes);
        Assert.IsNull(rows[missing.Id].SizeBytes);
        Assert.IsNull(rows[placeholder.Id].SizeBytes);
        Assert.IsTrue(rows[missing.Id].IsSuggestedPrimary);
        Assert.IsTrue(rows.Values.All(m => m.PreferenceScore.HasValue));
        File.WriteAllBytes(missing.Path, new byte[500]);
        var saved = await _db.ComparisonResultGroupMembers.AsNoTracking().SingleAsync(m => m.GroupId == group.Id && m.ResourceId == missing.Id);
        Assert.IsNull(saved.SizeBytes);
        Assert.IsNotNull(saved.PreferenceScore);
        Assert.IsNull((await _comparison.GetResultGroupAsync(group.Id))!.Members!.Single(m => m.ResourceId == missing.Id).SizeBytes);
    }
}
