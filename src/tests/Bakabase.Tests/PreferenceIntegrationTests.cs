using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.Aos;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Models.Input;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public sealed class PreferenceIntegrationTests
{
    private string _testRoot = null!;
    private IServiceProvider _sp = null!;

    [TestInitialize]
    public async Task Setup()
    {
        _sp = await TestServiceBuilder.BuildServiceProvider();
        await _sp.GetRequiredService<IPreferenceCacheWarmer>().WarmAsync();
        _testRoot = Path.Combine(
            Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location)!,
            $"PreferenceIntegrationTests.{DateTime.Now:yyyyMMddHHmmssfff}.{Guid.NewGuid():N}");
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

    [TestMethod]
    public async Task EndToEnd_ProfileScoring_FeedbackUndo_SearchFilterSort_AndBatchEvaluate()
    {
        var folders = new[]
        {
            "[FavStudio] Beloved Series Vol.1",
            "[FavStudio] Beloved Series Vol.2",
            "[FavStudio] Beloved Series Vol.3",
            "[OtherGroup] Unrelated Filler Pack",
        };
        foreach (var f in folders)
        {
            Directory.CreateDirectory(Path.Combine(_testRoot, f));
        }

        var pathMarkService = _sp.GetRequiredService<IPathMarkService>();
        await pathMarkService.Add(new PathMark
        {
            Path = _testRoot,
            Type = PathMarkType.Resource,
            ConfigJson = JsonConvert.SerializeObject(new ResourceMarkConfig
            {
                MatchMode = PathMatchMode.Layer,
                Layer = 1,
                FsTypeFilter = PathFilterFsType.Directory
            }),
            Priority = 100,
        });
        var resourceSyncService = _sp.GetRequiredService<ResourceSyncService>();
        await resourceSyncService.SyncResources(
            ResourceSource.PathMark, null, null, new PauseToken(), CancellationToken.None);

        var resourceService = _sp.GetRequiredService<IResourceService>();
        var indexService = _sp.GetRequiredService<IResourceSearchIndexService>();
        await indexService.WaitForPendingUpdatesAsync();

        var all = await resourceService.GetAll();
        Assert.AreEqual(4, all.Count);

        var fav1 = all.Single(r => r.FileName!.Contains("Vol.1"));
        var fav2 = all.Single(r => r.FileName!.Contains("Vol.2"));
        var fav3 = all.Single(r => r.FileName!.Contains("Vol.3"));
        var filler = all.Single(r => r.FileName!.Contains("Filler"));

        var prefService = _sp.GetRequiredService<IPreferenceService>();
        var profile = await prefService.Add("Anime Manga Profile");
        Assert.IsTrue(profile.Id > 0);

        // Give explicit Like feedback on Vol.1 & Vol.2, and Not Interested on Filler
        await prefService.RecordFeedback(new PreferenceFeedbackInputModel
        {
            ResourceId = fav1.Id,
            Verdict = PreferenceFeedbackVerdict.Like,
        });
        await prefService.RecordFeedback(new PreferenceFeedbackInputModel
        {
            ResourceId = fav2.Id,
            Verdict = PreferenceFeedbackVerdict.Like,
        });
        var fillerFb = await prefService.RecordFeedback(new PreferenceFeedbackInputModel
        {
            ResourceId = filler.Id,
            Verdict = PreferenceFeedbackVerdict.Dislike,
        });

        await prefService.RunScoring(null);
        await indexService.WaitForPendingUpdatesAsync();

        // Unseen Vol.3 by [FavStudio] should score significantly higher than Filler
        var sorted = await resourceService.Search(new ResourceSearch
        {
            PageIndex = 1,
            PageSize = 20,
            Orders = [new ResourceSearchOrderInputModel { Property = ResourceSearchSortableProperty.PreferenceScore, Asc = false }],
        });

        Assert.IsNotNull(sorted.Data);
        var scoredFav3 = sorted.Data.Single(r => r.Id == fav3.Id);
        var scoredFiller = sorted.Data.Single(r => r.Id == filler.Id);
        Assert.IsNotNull(scoredFav3.PreferenceScore);
        Assert.IsNotNull(scoredFav3.PreferenceTier);
        Assert.IsTrue(scoredFav3.PreferenceScore > scoredFiller.PreferenceScore);
        Assert.IsTrue(scoredFiller.PreferenceDismissed);
        Assert.AreEqual(scoredFiller.Id, sorted.Data.Last().Id);

        // Diagnosis & Similar Resources
        var diag = await prefService.GetDiagnosisForResource(fav3.Id);
        Assert.AreEqual(1, diag.Count);
        var similar = await prefService.GetSimilarResources(fav1.Id, 5);
        Assert.IsTrue(similar.Any(s => s.ResourceId == fav3.Id));

        // Undo filler's Not Interested feedback and verify atomic restoration
        var revoked = await prefService.RevokeFeedbackById(fillerFb.Id);
        Assert.IsTrue(revoked);
        var refreshedFiller = await resourceService.Get(filler.Id, InsideWorld.Models.Constants.AdditionalItems.ResourceAdditionalItem.None);
        Assert.IsFalse(refreshedFiller!.PreferenceDismissed);

        // Stateless batch evaluation for external candidates (userscript / post-parser)
        var batchEval = await prefService.EvaluateBatch(new PreferenceBatchEvaluateInputModel
        {
            TargetTier = PreferenceTier.Maybe,
            Candidates =
            [
                new PreferenceCandidateInputModel { Key = "eh:1001", Title = "[FavStudio] Beloved Series Vol.4" },
                new PreferenceCandidateInputModel { Key = "eh:1002", Title = "[OtherGroup] Unrelated Filler 2" },
            ]
        });
        Assert.AreEqual(2, batchEval.Results.Count);
        Assert.IsTrue(batchEval.Results[0].Score > batchEval.Results[1].Score);
    }
}
