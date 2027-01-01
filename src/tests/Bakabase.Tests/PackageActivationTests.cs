using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;
using Bakabase.InsideWorld.Business.Components.PostParser.Workflow;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Extensions;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Modules.ThirdParty.ThirdParties.Vndb;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Service.Components.Acquisition.Planning;
using Bakabase.Service.Components.IdentityLookups;
using Bakabase.TestKit.Utils;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;

namespace Bakabase.Tests;

[TestClass]
public sealed class PackageActivationTests
{
    private const string FixtureId = "test.adapter";

    private sealed class Fixture : IBakabasePlugin
    {
        public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context) { }
    }

    private sealed class IdentityApi : HttpMessageHandler, IHttpClientFactory
    {
        public int Calls;
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"results":[],"more":false}""")
            });
        }
    }

    // Copy only the package DLL, exactly as the packer does. All contract types
    // have to resolve from the default host while the adapter has its own context.
    private static Assembly Sidecar(Type type)
    {
        var dir = Directory.CreateTempSubdirectory("adapter-");
        try
        {
            var path = Path.Combine(dir.FullName, Path.GetFileName(type.Assembly.Location));
            File.Copy(type.Assembly.Location, path);
            var context = new PluginLoadContext(FixtureId, path);
            return context.LoadAssemblyWithoutFileLock(path);
        }
        finally { dir.Delete(recursive: true); }
    }

    [TestMethod]
    public async Task DisablingARegisteredPackageBlocksExistingReadersBuildersAndIdentityLookupsUntilReenabled()
    {
        using var api = new IdentityApi();
        var services = await TestServiceBuilder.BuildServiceProvider(s =>
        {
            s.AddBakabaseBuiltInPlugin(new PluginManifest { Id = FixtureId, Name = "Fixture" }, _ => new Fixture());
            s.RemoveAll<IExternalIdentityLookup>();
            var module = Sidecar(typeof(VndbIdentityLookup));
            var client = Activator.CreateInstance(module.GetType(typeof(VndbClient).FullName!)!, api, NullLoggerFactory.Instance);
            s.AddSingleton((IExternalIdentityLookup)Activator.CreateInstance(
                module.GetType(typeof(VndbIdentityLookup).FullName!)!, client)!);
        });
        await using var lifetime = (IAsyncDisposable)services;
        var host = services.GetRequiredService<IPluginHostService>();
        await host.InitializeAsync();
        var placeholders = services.GetRequiredService<IPlaceholderResourceService>();
        var module = Sidecar(typeof(SoulPlusContentFetcher));
        var reader = (ISharedContentReader)Activator.CreateInstance(module.GetType(typeof(SoulPlusContentFetcher).FullName!)!, null, host)!;
        var purchaser = (ISharedContentPurchaser)Activator.CreateInstance(module.GetType(typeof(SoulPlusPurchaser).FullName!)!, null, host)!;
        var legacy = new LegacyPostContentService([reader], host);
        var resolver = new SharedContentReaderResolver([reader], host);
        var type = typeof(ExHentaiAcquisitionPlanBuilder);
        var builder = (IAcquisitionPlanBuilder)Activator.CreateInstance(Sidecar(type).GetType(type.FullName!)!, (object?)null)!;
        var plans = new AcquisitionPlanService(null!, [builder], null!, null!, null!, null!, pluginHost: host);
        const string link = "https://www.north-plus.net/read.php?tid=123";

        var key = 100;
        foreach (var active in new[] { true, false, true })
        {
            await host.SetPluginEnabledAsync(FixtureId, active);
            Assert.AreEqual(active, legacy.CanRead(link, "SoulPlus"));
            Assert.AreEqual(active, resolver.Resolve(link) != null);
            Assert.AreEqual(active, PostParserPurchaseRules.SupportsSource("SoulPlus", [purchaser]));
            Assert.AreEqual(active, plans.Builders.Any(b => b.Id == "exhentai.search"));
            var calls = api.Calls;
            await placeholders.CreateOrMatchByExternalIdentity(ThirdPartyId.Vndb, $"v{++key}");
            Assert.AreEqual(active ? calls + 1 : calls, api.Calls);
            if (!active)
                await Assert.ThrowsExactlyAsync<NotSupportedException>(() => legacy.ReadAsync(link, "SoulPlus"));
        }
    }
}
