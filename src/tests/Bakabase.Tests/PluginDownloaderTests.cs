using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Extensions;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Configuration.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Http;

namespace Bakabase.Tests;

[TestClass]
public sealed class PluginDownloaderTests
{
    [TestMethod]
    public async Task LoadingRuntimeAssembliesDoesNotRegisterThemGloballyOrBypassAnInactiveOwner()
    {
        var enabled = await TestServiceBuilder.BuildServiceProvider(services =>
            services.AddSingleton<Microsoft.Extensions.Hosting.IHostEnvironment>(
                sp => sp.GetRequiredService<Microsoft.AspNetCore.Hosting.IWebHostEnvironment>()));
        await using var enabledScope = (IAsyncDisposable)enabled;
        var factory = enabled.GetRequiredService<IDownloaderFactory>();
        var registrations = enabled.GetServices<PluginDownloaderRegistration>().ToArray();
        Assert.AreEqual(19, registrations.Length);
        Assert.AreEqual(7, registrations.Select(r => r.PluginId).Distinct().Count());
        foreach (var registration in registrations)
        {
            var definition = registration.Definition;
            Assert.IsTrue(factory.IsAvailable(definition.ThirdPartyId, definition.TaskType));
            Assert.AreEqual("Bakabase.Integrations." + registration.PluginId.Split('.')[1],
                definition.DownloaderType.Assembly.GetName().Name);
            Assert.AreSame(definition.DownloaderType.Assembly, definition.HelperType.Assembly);
            using var downloader = factory.GetDownloader(definition.ThirdPartyId, definition.TaskType);
            Assert.AreEqual(definition.TaskType, downloader.TaskType);
            Assert.AreEqual(definition.ThirdPartyId, downloader.ThirdPartyId);
        }

        var clean = await TestServiceBuilder.BuildCoreOnlyServiceProvider();
        await using var cleanScope = (IAsyncDisposable)clean;
        var cleanFactory = clean.GetRequiredService<IDownloaderFactory>();
        Assert.IsTrue(cleanFactory.IsAvailable(ThirdPartyId.BaiduNetdisk, 1));
        Assert.IsFalse(cleanFactory.IsAvailable(ThirdPartyId.ExHentai, 1));
        Assert.ThrowsExactly<InvalidOperationException>(() => cleanFactory.GetDownloader(ThirdPartyId.Bilibili, 1));

        // Even registered runtime types cannot be reached through persisted tasks or
        // helper APIs when their packages were not actually activated.
        var host = enabled.GetRequiredService<IPluginHostService>();
        await host.InitializeAsync();
        Assert.IsFalse(factory.IsAvailable(ThirdPartyId.Pixiv, 1));
        Assert.ThrowsExactly<InvalidOperationException>(() => factory.GetHelper(ThirdPartyId.Bilibili, 1));
        Assert.ThrowsExactly<InvalidOperationException>(() => factory.GetDownloader(ThirdPartyId.ExHentai, 1));
        Assert.IsTrue(factory.IsAvailable(ThirdPartyId.BaiduNetdisk, 1));
    }

    private sealed class SourceFixture : IBakabasePlugin, IPluginDownloaderContributor
    {
        public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; } =
            [new("favorites", "Favorites") { TaskType = 1 }];
        public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) => builder.AddDownloader(this);
    }

    [TestMethod]
    public async Task ActivationControlsDefinitionsAndDispatchWithoutRebuildingTheServiceProvider()
    {
        const string id = "bakabase.bilibili";
        var services = await TestServiceBuilder.BuildServiceProvider(s => s.AddBakabaseBuiltInPlugin(
            new PluginManifest
            {
                Id = id, Name = "Fixture", LegacyBindings = new PluginLegacyBindings { ThirdPartyId = (int)ThirdPartyId.Bilibili }
            }, _ => new SourceFixture()));
        await using var lifetime = (IAsyncDisposable)services;
        var host = services.GetRequiredService<IPluginHostService>();
        await host.InitializeAsync();
        var factory = services.GetRequiredService<IDownloaderFactory>();
        Assert.IsTrue(factory.GetDefinitions().Any(d => d.ThirdPartyId == ThirdPartyId.Bilibili));
        Assert.IsNotNull(factory.GetHelper(ThirdPartyId.Bilibili, 1));
        await host.SetPluginEnabledAsync(id, false);
        Assert.IsFalse(factory.GetDefinitions().Any(d => d.ThirdPartyId == ThirdPartyId.Bilibili));
        Assert.ThrowsExactly<InvalidOperationException>(() => factory.GetHelper(ThirdPartyId.Bilibili, 1));
        await host.SetPluginEnabledAsync(id, true);
        Assert.IsNotNull(factory.GetHelper(ThirdPartyId.Bilibili, 1));
    }

    [TestMethod]
    public async Task MissingAdapterPreservesHistoryAndRefusesExplicitAndAutomaticRestarts()
    {
        var services = await TestServiceBuilder.BuildServiceProvider(c => c.AddTransient<BakabaseLocalizer>());
        await using var lifetime = (IAsyncDisposable)services;
        await services.GetRequiredService<IPluginHostService>().InitializeAsync();
        var tasks = services.GetRequiredService<DownloadTaskService>();
        var row = new DownloadTask
        {
            ThirdPartyId = ThirdPartyId.ExHentai, Type = 1, Key = "existing",
            DownloadPath = Path.GetTempPath(), Status = DownloadTaskStatus.Disabled,
            AutoRetry = true, Checkpoint = "checkpoint", Options = "{\"PreferTorrent\":true}"
        };
        var id = (await tasks.AddRange([row])).Data!.Single().Id;
        Assert.AreNotEqual(0, (await tasks.Start(t => t.Id == id, targeted: true)).Code);
        Assert.AreNotEqual(0, (await tasks.DirectDownload(id)).Code);
        await tasks.Start();
        var saved = await tasks.GetDto(id);
        Assert.AreEqual(DownloadTaskStatus.Disabled, saved.Status);
        Assert.AreEqual(row.Options, saved.Options);
        Assert.AreEqual(row.Checkpoint, saved.Checkpoint);
        Assert.IsFalse(saved.CanStart);
        Assert.IsFalse(saved.AvailableActions.Contains(DownloadTaskAction.StartAutomatically));
    }

    private sealed class PublishedPostServer(ThirdPartyId site, bool blocked) : HttpMessageHandler
    {
        public List<(Uri Url, bool HasCookie)> Requests { get; } = [];
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            Requests.Add((uri, request.Headers.Contains("Cookie")));
            HttpContent body;
            if (uri.AbsolutePath.EndsWith(".png"))
                body = new ByteArrayContent([1, 2, 3, 4]);
            else if (blocked)
                body = new StringContent("""<a download href="https://example.invalid/no-access.png">File</a>""");
            else if (site == ThirdPartyId.Fanbox)
                body = new StringContent("""{"body":{"id": "123","title":"Post","creatorId":"artist","body":{"imageMap":{"cover":{"originalUrl":"https://downloads.fanbox.cc/image.png"}}}}}""");
            else
                body = new StringContent("""<title>Post</title><a download href="/files/image.png">File</a>""");
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = body });
        }
    }

    [TestMethod]
    [DataRow(ThirdPartyId.Fanbox, "https://artist.fanbox.cc/posts/123", false)]
    [DataRow(ThirdPartyId.Patreon, "https://www.patreon.com/posts/title-123", false)]
    [DataRow(ThirdPartyId.Fantia, "https://fantia.jp/posts/123", false)]
    [DataRow(ThirdPartyId.Cien, "https://ci-en.dlsite.com/creator/1/article/123", false)]
    [DataRow(ThirdPartyId.Fantia, "https://fantia.jp/posts/123", true)]
    public async Task CreatorTasksRequireAnAccessibleAttachmentAndNeverSendCookiesToTheCdn(
        ThirdPartyId site, string key, bool blocked)
    {
        var wire = new PublishedPostServer(site, blocked);
        var services = await TestServiceBuilder.BuildServiceProvider(collection =>
        {
            var name = "bakabase." + site.ToString().ToLowerInvariant() + ".attachments";
            collection.Configure<HttpClientFactoryOptions>(name, options => options.HttpMessageHandlerBuilderActions.Clear());
            collection.AddHttpClient(name).ConfigurePrimaryHttpMessageHandler(() => wire);
        });
        await using var lifetime = (IAsyncDisposable)services;
        ISimpleDownloaderOptionsHolder options = site switch
        {
            ThirdPartyId.Fantia => services.GetRequiredService<IBOptions<FantiaOptions>>().Value,
            ThirdPartyId.Fanbox => services.GetRequiredService<IBOptions<FanboxOptions>>().Value,
            ThirdPartyId.Cien => services.GetRequiredService<IBOptions<CienOptions>>().Value,
            ThirdPartyId.Patreon => services.GetRequiredService<IBOptions<PatreonOptions>>().Value,
            _ => throw new ArgumentOutOfRangeException(nameof(site))
        };
        options.Cookie = "fixture=active";
        options.RequestInterval = 0;
        var directory = Directory.CreateTempSubdirectory("attachment-");
        try
        {
            var factory = services.GetRequiredService<IDownloaderFactory>();
            using var downloader = factory.GetDownloader(site, 3);
            var task = new DownloadTask { Key = key, Type = 3, ThirdPartyId = site, DownloadPath = directory.FullName };
            Assert.IsTrue(await downloader.Start(task));
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            while (downloader.Status is DownloaderStatus.Starting or DownloaderStatus.Downloading)
                await Task.Delay(10, timeout.Token);
            Assert.IsTrue(wire.Requests[0].HasCookie);
            if (blocked)
            {
                Assert.AreEqual(DownloaderStatus.Failed, downloader.Status);
                Assert.AreEqual(1, wire.Requests.Count);
                Assert.IsFalse(directory.EnumerateFiles("*", SearchOption.AllDirectories).Any());
            }
            else
            {
                Assert.AreEqual(DownloaderStatus.Complete, downloader.Status, downloader.Message);
                Assert.AreEqual(2, wire.Requests.Count);
                if (site == ThirdPartyId.Fanbox) Assert.IsFalse(wire.Requests[1].HasCookie);
                var file = directory.EnumerateFiles("*", SearchOption.AllDirectories).Single();
                Assert.AreEqual(".png", file.Extension);
                CollectionAssert.AreEqual(new byte[] { 1, 2, 3, 4 }, await File.ReadAllBytesAsync(file.FullName));
            }
        }
        finally
        {
            directory.Delete(true);
        }
    }
}
