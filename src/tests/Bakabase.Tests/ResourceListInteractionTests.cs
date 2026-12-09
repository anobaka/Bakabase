using Bakabase.Abstractions.Components.Events;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.TestKit.Utils;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public class ResourceListInteractionTests
{
    [TestMethod]
    public async Task ConcurrentLikesAndRepeatedSightingsSurviveAStaleResourceSave()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider();
        var resources = provider.GetRequiredService<IResourceService>();
        var stale = ResourceFactory.CreateWithoutIdentity("An unseen work");
        await resources.AddOrPutRange([stale]);

        var counts = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(async () =>
        {
            using var scope = provider.CreateScope();
            return await scope.ServiceProvider.GetRequiredService<IResourceService>().ChangeLikeCount(stale.Id, false);
        })));
        CollectionAssert.AreEquivalent(Enumerable.Range(1, 8).Select(i => (int?)i).ToArray(), counts);
        var notifications = new List<int>();
        provider.GetRequiredService<IResourceDataChangeEvent>().OnResourceDataChanged +=
            e =>
            {
                if (!e.ShowIndexNotification) notifications.AddRange(e.ResourceIds);
            };
        var firstSession = Guid.NewGuid();
        await resources.MarkSeenInList([stale.Id, stale.Id], firstSession);
        await resources.MarkSeenInList([stale.Id], Guid.NewGuid());
        CollectionAssert.AreEqual(new[] {stale.Id}, notifications);

        stale.IsFile = true;
        await resources.AddOrPutRange([stale]);
        var cached = await resources.Get(stale.Id);
        Assert.AreEqual(8, cached!.LikeCount);
        Assert.IsTrue(cached.SeenInList);
        var stored = await provider.GetRequiredService<BakabaseDbContext>().ResourcesV2.AsNoTracking().SingleAsync();
        Assert.AreEqual(8, stored.LikeCount);
        Assert.AreEqual(firstSession, stored.FirstSeenInListSessionId);
        Assert.AreEqual(0, await resources.ChangeLikeCount(stale.Id, true));
        Assert.IsNull(await resources.ChangeLikeCount(stale.Id + 1000, false));
    }

    [TestMethod]
    public async Task MergeTransfersHistoryOnceAndExcludesExplicitDiscards()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider();
        var resources = provider.GetRequiredService<IResourceService>();
        var target = ResourceFactory.CreateWithoutIdentity("Target");
        var source = ResourceFactory.CreateWithoutIdentity("Source");
        var discarded = ResourceFactory.CreateWithoutIdentity("Discarded");
        await resources.AddOrPutRange([target, source, discarded]);
        foreach (var r in new[] {target, source, discarded})
            await resources.ChangeLikeCount(r.Id, false);
        await resources.MarkSeenInList([source.Id]);

        var merge = new ResourceMergeInputModel
        {
            TargetResourceId = target.Id,
            SourceResourceIds = [source.Id, source.Id],
            DeleteResourceIds = [discarded.Id]
        };
        await resources.MergeResources(merge);
        await resources.MergeResources(merge);
        var result = await resources.Get(target.Id);
        Assert.AreEqual(2, result!.LikeCount);
        Assert.IsTrue(result.SeenInList);
        Assert.IsNull(await resources.Get(source.Id));
        Assert.IsNull(await resources.Get(discarded.Id));
    }

    [TestMethod]
    public void CoverLikeVisibilityOptionsSerializeIndependentlyAndIgnoreLegacyCombinedFlag()
    {
        var restored = JsonConvert.DeserializeObject<UIOptions>(
            """{"Resource":{"HideCoverLikes":true,"HideCoverLikeButton":true,"HideCoverLikeCount":false}}""")!;
        Assert.IsTrue(restored.Resource.HideCoverLikeButton);
        Assert.IsFalse(restored.Resource.HideCoverLikeCount);

        var roundTripped = JsonConvert.DeserializeObject<UIOptions>(JsonConvert.SerializeObject(new UIOptions
        {
            Resource = new UIOptions.UIResourceOptions
            {
                HideCoverLikeButton = false,
                HideCoverLikeCount = true
            }
        }))!;
        Assert.IsFalse(roundTripped.Resource.HideCoverLikeButton);
        Assert.IsTrue(roundTripped.Resource.HideCoverLikeCount);
    }
}
