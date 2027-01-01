using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Platform;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Slots;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.PluginHost;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Registry;
using Bakabase.Modules.PluginHost.Services;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Service.Controllers;
using Bakabase.TestKit.Utils;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests.RemoteAccess.Service;

[TestClass]
public sealed class PluginsHttpTests
{
    [TestMethod]
    public async Task Recovery_distinguishes_unused_registrations_from_retained_values_and_accepts_custom_priority()
    {
        var sp = await TestServiceBuilder.BuildCoreOnlyServiceProvider();
        await using var scope = sp.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
        var host = sp.GetRequiredService<IPluginHostService>();
        var slots = sp.GetRequiredService<IProviderSlotRegistry>();
        await host.InitializeAsync();
        var controller = new PluginsController(host, slots);
        var bindings = await slots.EnsurePluginSlotsAsync(
            new PluginManifest { Id = "old.catalog", Name = "Catalog" }, PluginCapabilityFlags.Enhancer);
        var source = bindings.Single(b => b.Kind == ProviderSlotKind.PropertyValueScope);
        var unused = await controller.GetSlots(db, CancellationToken.None);
        Assert.IsTrue(unused.Data!.Where(s => s.PluginId == "old.catalog").All(s => s.HasHistoricalData == false));
        db.ReservedPropertyValues.Add(new Bakabase.Abstractions.Models.Db.ReservedPropertyValue
            { ResourceId = 10, Scope = source.SlotId, Introduction = "Existing data" });
        await db.SaveChangesAsync();
        var retained = await controller.GetSlots(db, CancellationToken.None);
        Assert.IsTrue(retained.Data!.Single(s => s.PluginId == "old.catalog" && s.Kind == source.Kind).HasHistoricalData == true);

        var custom = await slots.CreateCustomValueScopeAsync("Proofread");
        var order = new ResourcePropertyValueScopePreferencePutInputModel
        {
            PropertyPool = PropertyPool.All,
            Priorities = [new() { Scope = (PropertyValueScope)custom.SlotId }, new() { Scope = PropertyValueScope.Manual }]
        };
        Assert.IsTrue(ResourceOptions.ValidPropertyOrder(order, slots));
        order.Priorities[0].Scope = (PropertyValueScope)987654;
        Assert.IsFalse(ResourceOptions.ValidPropertyOrder(order, slots));
    }

    [TestMethod]
    public async Task Production_di_container_resolves_plugin_host_slots_holdings_scopes_and_legacy_importer()
    {
        var sp = await TestServiceBuilder.BuildCoreOnlyServiceProvider();
        var host = sp.GetRequiredService<IPluginHostService>();
        var slots = sp.GetRequiredService<IProviderSlotRegistry>();
        var holdings = sp.GetRequiredService<IPlatformHoldingService>();
        var importer = sp.GetRequiredService<LegacyPlatformHoldingImporter>();
        var scopeResolver = sp.GetRequiredService<IPropertyValueScopeResolver>();

        await host.InitializeAsync();
        Assert.IsTrue(slots.GetAllSlots().Count >= 18);

        // 1. Dynamic custom PropertyValueScope integrates with PropertyValueScopeResolver & instance scope disable filters.
        var customScope = await slots.CreateCustomValueScopeAsync("Curated Layer");
        await slots.SetSlotEnabledAsync(Bakabase.Plugin.Abstractions.Slots.ProviderSlotKind.PropertyValueScope,
            (int)PropertyValueScope.Kodi, enabled: false);

        var resource = new Resource
        {
            Id = 1,
            Properties = new Dictionary<int, Dictionary<int, Resource.Property>>
            {
                [(int)PropertyPool.Reserved] = new()
                {
                    [(int)ReservedProperty.Introduction] = new Resource.Property(
                        "Introduction",
                        PropertyType.SingleLineText,
                        [
                            new Resource.Property.PropertyValue((int)PropertyValueScope.Kodi, "from-disabled-kodi", "from-disabled-kodi", "from-disabled-kodi"),
                            new Resource.Property.PropertyValue(customScope.SlotId, "from-custom-scope", "from-custom-scope", "from-custom-scope")
                        ],
                        Visible: true)
                }
            }
        };

        var priority = scopeResolver.GetPriority(resource, PropertyPool.Reserved, (int)ReservedProperty.Introduction);
        Assert.IsFalse(priority.Contains(PropertyValueScope.Kodi));
        Assert.IsTrue(priority.Contains((PropertyValueScope)customScope.SlotId));
        var resolved = scopeResolver.Resolve(resource, PropertyPool.Reserved, (int)ReservedProperty.Introduction);
        Assert.IsNotNull(resolved);
        Assert.AreEqual("from-custom-scope", resolved.BizValue);

        // 2. LegacyPlatformHoldingImporter projects SteamApps, DLsiteWorks (without DrmKey!), and ExHentaiGalleries idempotently.
        await using (var scope = sp.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
            db.SteamApps.Add(new SteamAppDbModel
            {
                AppId = 620,
                Name = "Portal 2",
                Account = "gabe",
                IsInstalled = true,
                InstallPath = "/games/Portal 2",
                PlaytimeForever = 480
            });
            db.DLsiteWorks.Add(new DLsiteWorkDbModel
            {
                WorkId = "RJ000001",
                Title = "Sample Audio Drama",
                Circle = "Studio Sample",
                WorkType = "SOU",
                DrmKey = "SUPER_SECRET_DRM_KEY_DO_NOT_COPY",
                IsPurchased = true,
                IsDownloaded = false
            });
            db.ExHentaiGalleries.Add(new ExHentaiGalleryDbModel
            {
                GalleryId = 999999,
                GalleryToken = "abcdef1234",
                Title = "Sample Artbook",
                Category = "Non-H",
                IsDownloaded = true,
                LocalPath = "/archive/999999"
            });
            await db.SaveChangesAsync();
        }

        var importedFirst = await importer.ImportMissingHoldingsAsync();
        Assert.AreEqual(3, importedFirst);
        var importedSecond = await importer.ImportMissingHoldingsAsync();
        Assert.AreEqual(0, importedSecond);

        var allHoldings = await holdings.SearchAsync(new PlatformHoldingSearchRequest { ShowHidden = true, PageSize = 50 });
        Assert.AreEqual(3, allHoldings.TotalCount);

        var rjHolding = allHoldings.Items.Single(h => h.SourceKey == "RJ000001");
        Assert.IsNotNull(rjHolding.AttributesJson);
        Assert.IsFalse(rjHolding.AttributesJson.Contains("SUPER_SECRET_DRM_KEY_DO_NOT_COPY", StringComparison.Ordinal));
        Assert.IsFalse(rjHolding.AttributesJson.Contains("drmKey", StringComparison.OrdinalIgnoreCase));

        // 3. Core ships exclusively with the 2 neutral built-in IBakabasePlugin modules (core.steam, core.tmdb);
        //    all third-party site integrations live outside Core as standalone .bkp packages.
        var statuses = host.GetPluginStatuses();
        Assert.AreEqual(2, statuses.Count, $"Expected 2 built-in Core plugins, got: {string.Join(", ", statuses.Select(s => s.Id))}");
        Assert.IsTrue(statuses.All(s => s.IsBuiltIn && s.State == PluginLoadState.Loaded));
        CollectionAssert.AreEquivalent(new[] { "core.steam", "core.tmdb" }, statuses.Select(s => s.Id).ToArray());

        var uiDescriptors = host.GetActiveUiDescriptors("zh-CN");
        Assert.AreEqual(2, uiDescriptors.Count);
        Assert.IsTrue(uiDescriptors.All(d => d.IsBuiltIn));
        Assert.IsTrue(uiDescriptors.Any(d => d.Id == "core.steam" && d.HoldingTableSchema != null));
        Assert.IsTrue(uiDescriptors.Any(d => d.Id == "core.tmdb" && d.HoldingTableSchema == null));

        // Verify isolated plugin options JSON persistence round-trips cleanly.
        using (var optDoc = System.Text.Json.JsonDocument.Parse("""{"apiKey":"tmdb-test-token","language":"ja-JP"}"""))
        {
            await host.SavePluginOptionsAsync("core.tmdb", optDoc.RootElement);
        }

        var loadedOptions = await host.GetPluginOptionsAsync("core.tmdb");
        Assert.AreEqual("tmdb-test-token", loadedOptions.GetProperty("apiKey").GetString());
        Assert.AreEqual("ja-JP", loadedOptions.GetProperty("language").GetString());

        // 4. Dynamic visibility across Enhancers, Downloaders, Subscriptions, and Platform Connectors:
        //    uninstalled external site slots are hidden, and toggling built-in plugins updates visibility live.
        var enhancerDescriptors = sp.GetRequiredService<IEnhancerDescriptors>();
        var downloaderFactory = sp.GetRequiredService<IDownloaderFactory>();
        var subscriptionProviders = sp.GetRequiredService<ISubscriptionProviderRegistry>();
        var platformConnectors = sp.GetRequiredService<IPlatformConnectorRegistry>();

        var activeEnhancerIds = enhancerDescriptors.Descriptors.Select(d => d.Id).ToHashSet();
        Assert.IsTrue(activeEnhancerIds.Contains((int)EnhancerId.Bakabase));
        Assert.IsTrue(activeEnhancerIds.Contains((int)EnhancerId.Regex));
        Assert.IsTrue(activeEnhancerIds.Contains((int)EnhancerId.Kodi));
        Assert.IsTrue(activeEnhancerIds.Contains((int)EnhancerId.AI));
        Assert.IsTrue(activeEnhancerIds.Contains((int)EnhancerId.Tmdb));
        Assert.IsFalse(activeEnhancerIds.Contains((int)EnhancerId.Bangumi));
        Assert.IsFalse(activeEnhancerIds.Contains((int)EnhancerId.ExHentai));
        Assert.IsFalse(activeEnhancerIds.Contains((int)EnhancerId.DLsite));
        Assert.IsFalse(activeEnhancerIds.Contains((int)EnhancerId.Av));

        var activeDownloaderThirdParties = downloaderFactory.GetDefinitions().Select(d => d.ThirdPartyId).ToHashSet();
        Assert.IsFalse(activeDownloaderThirdParties.Contains(ThirdPartyId.Bilibili));
        Assert.IsFalse(activeDownloaderThirdParties.Contains(ThirdPartyId.ExHentai));
        Assert.IsFalse(activeDownloaderThirdParties.Contains(ThirdPartyId.Pixiv));
        Assert.IsTrue(activeDownloaderThirdParties.Contains(ThirdPartyId.BaiduNetdisk));

        Assert.IsTrue(subscriptionProviders.All.Any(p => p.ThirdPartyId == ThirdPartyId.Steam));
        Assert.IsFalse(subscriptionProviders.All.Any(p => p.ThirdPartyId == ThirdPartyId.ExHentai));
        Assert.IsFalse(subscriptionProviders.All.Any(p => p.ThirdPartyId == ThirdPartyId.DLsite));

        CollectionAssert.AreEquivalent(new[] { ResourceSource.Steam }, platformConnectors.Sources.ToArray());
        Assert.IsNotNull(platformConnectors.Get(ResourceSource.Steam));
        Assert.IsNull(platformConnectors.Get(ResourceSource.DLsite));
        Assert.IsNull(platformConnectors.Get(ResourceSource.ExHentai));

        // Disabling core.tmdb and core.steam immediately hides their enhancer, subscription, and platform entries.
        await host.SetPluginEnabledAsync("core.tmdb", false);
        await host.SetPluginEnabledAsync("core.steam", false);
        Assert.IsFalse(enhancerDescriptors.Descriptors.Any(d => d.Id == (int)EnhancerId.Tmdb));
        Assert.IsTrue(enhancerDescriptors.Descriptors.Any(d => d.Id == (int)EnhancerId.Bakabase));
        Assert.IsFalse(subscriptionProviders.All.Any(p => p.ThirdPartyId == ThirdPartyId.Steam));
        Assert.AreEqual(0, platformConnectors.Sources.Count);
        Assert.IsNull(platformConnectors.Get(ResourceSource.Steam));

        // Re-enabling restores them immediately.
        await host.SetPluginEnabledAsync("core.tmdb", true);
        await host.SetPluginEnabledAsync("core.steam", true);
        Assert.IsTrue(enhancerDescriptors.Descriptors.Any(d => d.Id == (int)EnhancerId.Tmdb));
        Assert.IsTrue(subscriptionProviders.All.Any(p => p.ThirdPartyId == ThirdPartyId.Steam));
        CollectionAssert.AreEquivalent(new[] { ResourceSource.Steam }, platformConnectors.Sources.ToArray());
    }

    [TestMethod]
    public async Task Remote_descriptor_scope_and_holding_reads_are_allowed_while_unpaired_mutations_are_forbidden()
    {
        var tempPath = Path.Combine(Path.GetTempPath(), $"BakabasePluginsHttp_{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempPath);
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();
        try
        {
            var dbOptions = new DbContextOptionsBuilder<BakabaseDbContext>().UseSqlite(connection).Options;
            var dbFactory = new InlineDbFactory(dbOptions);
            await using (var db = dbFactory.CreateDbContext())
            {
                await db.Database.EnsureCreatedAsync();
            }

            var layout = new PluginDirectoryLayout(tempPath);
            var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFactory);
            var pluginHost = new PluginHostService(layout, registry, new OfflineHttpFactory(), NullLoggerFactory.Instance);
            await pluginHost.InitializeAsync();
            var holdingService = new PlatformHoldingService<BakabaseDbContext>(dbFactory, registry, pluginHost);
            var stubBtm = (BTaskManager)System.Runtime.CompilerServices.RuntimeHelpers.GetUninitializedObject(typeof(BTaskManager));

            await using var host = await ServiceGateHost.StartAsync(
                [typeof(PluginsController), typeof(PlatformHoldingsController)],
                services =>
                {
                    services.AddScoped(_ => dbFactory.CreateDbContext());
                    services.AddSingleton<IProviderSlotRegistry>(registry);
                    services.AddSingleton<IPluginHostService>(pluginHost);
                    services.AddSingleton<IPlatformHoldingService>(holdingService);
                    services.AddSingleton<LegacyPlatformHoldingImporter>();
                    services.AddSingleton(stubBtm);
                });

            host.Remote.Mode = RemoteAccessMode.Enabled;

            foreach (var readablePath in new[]
                     {
                         "/plugins/descriptors",
                         "/plugins/slots",
                         "/plugins/scopes",
                         "/platform-holdings",
                         "/platform-holdings/1",
                         "/platform-holdings/sources/2/by-key?sourceKey=620"
                     })
            {
                using var req = host.Request(HttpMethod.Get, readablePath);
                req.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
                using var resp = await host.SendAsync(req);
                Assert.AreEqual(HttpStatusCode.OK, resp.StatusCode, $"Expected 200 for {readablePath}");
            }

            foreach (var (method, adminPath) in new[]
                     {
                         (HttpMethod.Get, "/plugins"),
                         (HttpMethod.Get, "/plugins/feeds"),
                         (HttpMethod.Get, "/plugins/community.archive/options"),
                         (HttpMethod.Put, "/plugins/community.archive/options"),
                         (HttpMethod.Post, "/plugins/community.archive/actions/ping"),
                         (HttpMethod.Post, "/plugins/community.archive/validate-cookie"),
                         (HttpMethod.Post, "/plugins/slots/rebind"),
                         (HttpMethod.Post, "/plugins/scopes"),
                         (HttpMethod.Put, "/plugins/scopes/1005/enabled"),
                         (HttpMethod.Put, "/plugins/scopes/10000"),
                         (HttpMethod.Delete, "/plugins/scopes/10000"),
                         (HttpMethod.Put, "/platform-holdings/1/hidden"),
                         (HttpMethod.Put, "/platform-holdings/1/resource"),
                         (HttpMethod.Delete, "/platform-holdings/1"),
                         (HttpMethod.Post, "/platform-holdings/sources/2/sync"),
                         (HttpMethod.Post, "/platform-holdings/1/actions/launch"),
                         (HttpMethod.Post, "/platform-holdings/import-legacy")
                     })
            {
                using var req = host.Request(method, adminPath);
                req.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
                if (method == HttpMethod.Post || method == HttpMethod.Put)
                {
                    req.Content = new StringContent("{}", Encoding.UTF8, "application/json");
                }

                using var resp = await host.SendAsync(req);
                Assert.AreEqual(HttpStatusCode.Forbidden, resp.StatusCode, $"Expected 403 for unpaired {method} {adminPath}");
            }
        }
        finally
        {
            if (Directory.Exists(tempPath))
            {
                Directory.Delete(tempPath, recursive: true);
            }
        }
    }

    private sealed class InlineDbFactory(DbContextOptions<BakabaseDbContext> options) : IDbContextFactory<BakabaseDbContext>
    {
        public BakabaseDbContext CreateDbContext() => new(options);
    }

    private sealed class OfflineHttpFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new RejectingHandler());

        private sealed class RejectingHandler : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
                throw new HttpRequestException("Unexpected network call.");
        }
    }
}
