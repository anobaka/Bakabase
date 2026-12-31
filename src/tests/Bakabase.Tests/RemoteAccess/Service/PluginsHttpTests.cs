using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Registry;
using Bakabase.Modules.PluginHost.Services;
using Bakabase.Modules.PluginHost.Storage;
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
    public async Task Production_di_container_resolves_and_initializes_plugin_host_and_slot_registry()
    {
        var sp = await TestServiceBuilder.BuildServiceProvider();
        var host = sp.GetRequiredService<IPluginHostService>();
        var slots = sp.GetRequiredService<IProviderSlotRegistry>();
        await host.InitializeAsync();
        Assert.IsTrue(slots.GetAllSlots().Count >= 5);
    }

    [TestMethod]
    public async Task Remote_descriptor_reads_are_allowed_while_unpaired_management_routes_are_forbidden()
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

            await using var host = await ServiceGateHost.StartAsync(
                [typeof(PluginsController)],
                services =>
                {
                    services.AddSingleton<IProviderSlotRegistry>(registry);
                    services.AddSingleton<IPluginHostService>(pluginHost);
                });

            host.Remote.Mode = RemoteAccessMode.Enabled;

            foreach (var readablePath in new[] { "/plugins/descriptors", "/plugins/slots" })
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
                         (HttpMethod.Post, "/plugins/community.archive/actions/ping"),
                         (HttpMethod.Post, "/plugins/slots/rebind")
                     })
            {
                using var req = host.Request(method, adminPath);
                req.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
                if (method == HttpMethod.Post)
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
