using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Channels;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Service.Components.Tasks;
using Bakabase.Service.Services;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;

namespace Bakabase.Tests;

[TestClass]
public sealed class ResourceDiscoveryPriorityTests
{
    private static DiscoveryRequest Cover(int id) => new(id, DataOrigin.FileSystem, ResourceDataType.Cover);

    [TestMethod]
    public async Task NewViewportPromotesQueuedWorkWithoutDuplicatingItOrBlockingOtherResources()
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var queue = new ResourceDiscoveryQueue();
        var old = Enumerable.Range(1, 1000).Select(Cover).ToArray();
        queue.Enqueue(old);
        var cover = Cover(800);
        var files = cover with {DataType = ResourceDataType.PlayableItem};
        queue.Enqueue([cover, files, Cover(900)]);
        Assert.AreEqual(cover, await queue.TakeAsync(deadline.Token));
        queue.Enqueue([cover]); // Same request already running on behalf of a different viewer.
        Assert.AreEqual(files, await queue.TakeAsync(deadline.Token));
        queue.Complete(cover);
        var other = await queue.TakeAsync(deadline.Token);
        Assert.AreEqual(Cover(900), other);
        queue.Complete(other);
        queue.Complete(files);

        var expected = old.Except([cover, other]).ToHashSet();
        while (expected.Count > 0)
        {
            var request = await queue.TakeAsync(deadline.Token);
            Assert.IsTrue(expected.Remove(request), $"Unexpected duplicate {request}");
            queue.Complete(request);
        }
        var empty = queue.TakeAsync(deadline.Token).AsTask();
        Assert.IsFalse(empty.IsCompleted);
        await deadline.CancelAsync();
        await Assert.ThrowsExceptionAsync<TaskCanceledException>(() => empty);
    }

    [TestMethod]
    public async Task FirstVisibleLocalCoverDoesNotWaitForFullDetailsOrExternalProviders()
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var queue = new ResourceDiscoveryQueue();
        var visible = new[] {Cover(92), Cover(150), Cover(21)};
        queue.Enqueue(Enumerable.Range(1000, 800).Select(Cover));
        queue.Enqueue(visible);
        var external = visible[0] with {Origin = DataOrigin.Steam};
        queue.Enqueue([external, .. visible.Select(item => item with {DataType = ResourceDataType.PlayableItem})]);
        Assert.AreEqual(visible[0], await queue.TakeAsync(deadline.Token));
        Assert.AreEqual(external, await queue.TakeAsync(deadline.Token));
        queue.Complete(visible[0]);
        Assert.AreEqual(visible[1], await queue.TakeAsync(deadline.Token));
        queue.Complete(visible[1]);
        Assert.AreEqual(visible[2], await queue.TakeAsync(deadline.Token));
    }

    [TestMethod]
    public async Task PriorityHintsOnlyMovePendingRequestsAndNeverRepeatCompletedWork()
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var queue = new ResourceDiscoveryQueue();
        queue.Enqueue([Cover(10), Cover(25), Cover(8)]);
        var active = await queue.TakeAsync(deadline.Token);
        var done = await queue.TakeAsync(deadline.Token);
        queue.Complete(done);
        queue.Enqueue([Cover(32), Cover(28)]);
        queue.Enqueue(new[] {active, done, Cover(8), Cover(404)}.Select(x => x with {PromoteOnly = true}));
        queue.Complete(active);
        foreach (var id in new[] {8, 32, 28})
        {
            var next = await queue.TakeAsync(deadline.Token);
            Assert.AreEqual(id, next.ResourceId);
            queue.Complete(next);
        }
        var empty = queue.TakeAsync(deadline.Token).AsTask();
        Assert.IsFalse(empty.IsCompleted);
        await deadline.CancelAsync();
        await Assert.ThrowsExceptionAsync<TaskCanceledException>(() => empty);
    }

    [TestMethod]
    public async Task OnlyLocalCoversCanUseTheExtraSlotWhenBothWorkersAreBlocked()
    {
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var queue = new ResourceDiscoveryQueue();
        var slowPlay = Cover(5) with {DataType = ResourceDataType.PlayableItem};
        var slowExternal = Cover(6) with {Origin = DataOrigin.ExternalIdentity};
        queue.Enqueue([slowPlay, slowExternal, Cover(7) with {DataType = ResourceDataType.PlayableItem}]);
        Assert.AreEqual(slowPlay, await queue.TakeAsync(deadline.Token));
        Assert.AreEqual(slowExternal, await queue.TakeAsync(deadline.Token));
        var waiting = queue.TakeAsync(deadline.Token).AsTask();
        Assert.IsFalse(waiting.IsCompleted);
        queue.Enqueue([Cover(75), Cover(41)]);
        Assert.AreEqual(Cover(75), await waiting);
        var next = queue.TakeAsync(deadline.Token).AsTask();
        Assert.IsFalse(next.IsCompleted);
        queue.Complete(Cover(75));
        Assert.AreEqual(Cover(41), await next);
    }

    [TestMethod]
    public async Task ContinuousScrollingStillLetsAnOlderViewerMakeProgress()
    {
        var queue = new ResourceDiscoveryQueue();
        queue.Enqueue([Cover(1)]);
        for (var id = 2; id < 15; id++)
        {
            queue.Enqueue([Cover(id)]);
            var request = await queue.TakeAsync(CancellationToken.None);
            queue.Complete(request);
            if (request == Cover(1)) return;
        }
        Assert.Fail("New arrivals starved an existing request.");
    }

    [TestMethod]
    public async Task VisibleCardCanFinishDuringWarmupAndTwoSlowScansInIndependentDatabaseScopes()
    {
        var calls = Channel.CreateUnbounded<(int Id, Guid Context)>();
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var visibleId = 0;
        var services = await TestServiceBuilder.BuildServiceProvider(collection =>
        {
            collection.RemoveAll<ICoverProvider>();
            collection.AddScoped<ICoverProvider>(sp =>
                new SlowCovers(sp.GetRequiredService<BakabaseDbContext>(), calls.Writer,
                    id => id == visibleId ? Task.CompletedTask : release.Task));
        });
        await using var lifetime = (IAsyncDisposable)services;
        var placeholders = services.GetRequiredService<IPlaceholderResourceService>();
        var ids = new List<int>();
        for (var index = 0; index < 4; index++)
            ids.Add((await placeholders.CreateByTitle($"Viewer {index}")).ResourceId);
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using var discovery = new ResourceDiscoveryService(NullLogger<ResourceDiscoveryService>.Instance,
            services.GetRequiredService<IServiceScopeFactory>());
        using var first = new FirstMessage();
        using var second = new FirstMessage();
        foreach (var stream in new[] {first, second})
        {
            var context = new DefaultHttpContext();
            context.Response.Body = stream;
            discovery.RegisterConnection(context.Response);
        }
        await discovery.StartAsync(deadline.Token);
        var task = new BTask("test", () => "test");
        var warmup = new ResourceDataTask(services, services.GetRequiredService<IBakabaseLocalizer>())
            .RunAsync(new BTaskArgs(new PauseToken(), deadline.Token, task, update =>
            {
                update(task);
                return Task.CompletedTask;
            }, services));
        try
        {
            var background = await calls.Reader.ReadAsync(deadline.Token);
            ids.Remove(background.Id);
            await discovery.EnqueueRequests([Cover(ids[0])]);
            var slow = await calls.Reader.ReadAsync(deadline.Token);
            await discovery.EnqueueRequests([Cover(ids[1])]);
            var secondSlow = await calls.Reader.ReadAsync(deadline.Token);
            visibleId = ids[2];
            await discovery.EnqueueRequests([Cover(visibleId)]);
            var visible = await calls.Reader.ReadAsync(deadline.Token);
            Assert.AreEqual(visibleId, visible.Id);
            Assert.AreEqual(4, new[] {background.Context, slow.Context, secondSlow.Context, visible.Context}.Distinct().Count());
            foreach (var stream in new[] {first, second})
            {
                var message = await stream.Received.Task.WaitAsync(deadline.Token);
                StringAssert.Contains(message, "event: result");
                StringAssert.Contains(message, $"\"resourceId\":{visibleId}");
            }
            Assert.IsFalse(warmup.IsCompleted);
        }
        finally
        {
            release.TrySetResult();
            await discovery.StopAsync(CancellationToken.None);
            await warmup;
        }
        Assert.AreEqual("4/4", task.Process);
        Assert.AreEqual(100, task.Percentage);
    }

    private sealed class FirstMessage : MemoryStream
    {
        public TaskCompletionSource<string> Received { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public override Task FlushAsync(CancellationToken cancellationToken)
        {
            var text = Encoding.UTF8.GetString(ToArray());
            if (text.EndsWith("\n\n", StringComparison.Ordinal)) Received.TrySetResult(text);
            return Task.CompletedTask;
        }
    }

    private sealed class SlowCovers(BakabaseDbContext db, ChannelWriter<(int, Guid)> calls, Func<int, Task> wait)
        : ICoverProvider
    {
        public DataOrigin Origin => DataOrigin.FileSystem;
        public int Priority => 1;
        public bool AppliesTo(Resource resource) => true;
        public DataStatus GetStatus(Resource resource) => DataStatus.NotStarted;
        public Task InvalidateAsync(int resourceId) => Task.CompletedTask;

        public async Task<List<string>?> GetCoversAsync(Resource resource, CancellationToken ct)
        {
            calls.TryWrite((resource.Id, db.ContextId.InstanceId));
            await wait(resource.Id).WaitAsync(ct);
            return null;
        }
    }
}
