using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Reflection.Emit;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Feeds;
using Bakabase.Modules.PluginHost.Registry;
using Bakabase.Modules.PluginHost.Services;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

namespace Bakabase.Modules.PluginHost.Tests;

/// <summary>
/// Reference implementation copied into dynamically emitted on-disk test <c>.bkp</c> assemblies
/// to exercise real <see cref="System.Runtime.Loader.AssemblyLoadContext"/> loading and type identity.
/// </summary>
public static class SyntheticPluginBridge
{
    public static void RegisterSample(IPluginRegistrationBuilder builder, IPluginHostContext context)
    {
        builder
            .AddAuthHttp(new SampleAuthContributor())
            .AddEnhancer(new SampleEnhancerContributor())
            .AddActionHandler(new SampleActionHandler(context));
    }

    public static void RegisterFailing(IPluginRegistrationBuilder builder, IPluginHostContext context) =>
        throw new InvalidOperationException("Simulated plugin initialization failure.");

    private sealed class SampleAuthContributor : IPluginAuthHttpContributor
    {
        public bool SupportsProxy => true;
        public string? CookieCaptureStartUrl => "https://archive.example/login";

        public PluginFormSchema? ConfigurationSchema => new()
        {
            Title = "Archive Settings",
            Fields =
            [
                new PluginFormFieldSchema
                {
                    Key = "cookie",
                    Label = "Session Cookie",
                    Kind = PluginSchemaFieldKind.CookieCapture,
                    CookieCaptureUrl = "https://archive.example/login",
                    Required = true
                }
            ]
        };

        public Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default) =>
            Task.FromResult(new PluginCookieValidationResult(!string.IsNullOrWhiteSpace(cookie), "tester"));
    }

    private sealed class SampleEnhancerContributor : IPluginEnhancerContributor
    {
        public IReadOnlyList<PluginEnhancerTargetDescriptor> Targets =>
        [
            new("title", "Title"),
            new("tags", "Tags", IsMultiple: true)
        ];

        public Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default) =>
            Task.FromResult(new PluginEnhanceResult(request.ExternalId ?? "id-1", []));
    }

    private sealed class SampleActionHandler(IPluginHostContext context) : IPluginActionHandler
    {
        public async Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default)
        {
            if (actionName == "write-option")
            {
                await context.WriteOptionsJsonAsync(payload, ct);
            }

            using var existing = await context.ReadOptionsJsonAsync(ct);
            var hasSaved = existing != null;
            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(new
            {
                pluginId = context.PluginId,
                action = actionName,
                hasSavedOptions = hasSaved
            }));
            return doc.RootElement.Clone();
        }
    }
}

[TestClass]
public sealed class PluginHostTests
{
    [TestMethod]
    public void PluginIdentity_enforces_lowercase_namespaced_ids_and_prevents_path_traversal()
    {
        Assert.IsTrue(PluginIdentity.TryParse("community.archive", out var parsed));
        Assert.AreEqual("community", parsed!.Publisher);
        Assert.AreEqual("archive", parsed.Slug);
        Assert.IsTrue(PluginIdentity.IsValid("acme.media-catalog.v2"));

        foreach (var invalid in new[]
                 {
                     "", " ", "archive", "Community.Archive", ".community.archive", "community.archive.",
                     "community..archive", "../community.archive", "community/archive.one", "community\\archive.one",
                     "community:archive.one", "community.-archive"
                 })
        {
            Assert.IsFalse(PluginIdentity.IsValid(invalid), $"Expected '{invalid}' to be rejected.");
        }

        Assert.IsTrue(PluginContractVersion.IsCompatible("1.0"));
        Assert.IsTrue(PluginContractVersion.IsCompatible("1.0.4"));
        Assert.IsFalse(PluginContractVersion.IsCompatible("2.0"));
        Assert.IsFalse(PluginContractVersion.IsCompatible("1.1"));
        Assert.IsFalse(PluginContractVersion.IsCompatible("invalid"));
    }

    [TestMethod]
    public async Task ProviderSlotRegistry_preserves_unbound_legacy_slots_claims_valid_bindings_and_disambiguates_collisions()
    {
        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);
        await registry.InitializeAsync();

        // 1. Unbound historical slot degrades gracefully in read-only mode before any plugin is installed.
        var unbound = registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, 1001);
        Assert.IsTrue(unbound.IsUnboundLegacy);
        Assert.IsTrue(unbound.IsLegacySlot);
        Assert.IsFalse(unbound.IsActive);
        Assert.IsNull(unbound.PluginId);
        Assert.AreEqual("#1001", unbound.EffectiveDisplayName);

        // 2. Built-in slot cannot be hijacked by a rogue plugin declaring legacyBindings=1000.
        var rogueManifest = new PluginManifest
        {
            Id = "rogue.hijacker",
            Name = "Hijacker",
            EntryFile = "Rogue.dll",
            LegacyBindings = new PluginLegacyBindings { PropertyValueScope = 1000 }
        };
        var rogueSlots = await registry.EnsurePluginSlotsAsync(rogueManifest, PluginCapabilityFlags.Enhancer);
        var builtinSlot = registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, 1000);
        Assert.AreEqual("core.bakabase", builtinSlot.PluginId);
        Assert.IsTrue(builtinSlot.IsBuiltin);
        Assert.AreEqual(10000, rogueSlots.Single(s => s.Kind == ProviderSlotKind.PropertyValueScope).SlotId);

        // 3. First valid plugin claims historical slot 1001; second plugin with same display name & same legacy claim
        //    receives dynamic slot >= 10001 and both names are disambiguated by publisher namespace.
        var first = new PluginManifest
        {
            Id = "community.archive",
            Name = "Archive",
            EntryFile = "CommunityArchive.dll",
            LegacyBindings = new PluginLegacyBindings { PropertyValueScope = 1001, EnhancerId = 2 }
        };
        var second = new PluginManifest
        {
            Id = "alice.archive",
            Name = "Archive",
            EntryFile = "AliceArchive.dll",
            LegacyBindings = new PluginLegacyBindings { PropertyValueScope = 1001, EnhancerId = 2 }
        };

        await registry.EnsurePluginSlotsAsync(first, PluginCapabilityFlags.Enhancer);
        await registry.EnsurePluginSlotsAsync(second, PluginCapabilityFlags.Enhancer);
        await registry.SetActivePluginsAsync(new HashSet<string> { "community.archive", "alice.archive" });

        var claimed1001 = registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, 1001);
        Assert.AreEqual("community.archive", claimed1001.PluginId);
        Assert.IsTrue(claimed1001.IsActive);
        Assert.AreEqual("Archive (community)", claimed1001.EffectiveDisplayName);

        var aliceSlot = registry.TryGetByPluginId(ProviderSlotKind.PropertyValueScope, "alice.archive");
        Assert.IsNotNull(aliceSlot);
        Assert.IsTrue(aliceSlot.SlotId >= 10000);
        Assert.AreEqual("Archive (alice)", aliceSlot.EffectiveDisplayName);

        // 4. Explicit legacy slot rebinding transfers #1001 ownership to alice.archive cleanly.
        var rebound = await registry.RebindLegacySlotAsync(
            ProviderSlotKind.PropertyValueScope, 1001, "alice.archive", "Archive");
        Assert.AreEqual("alice.archive", rebound.PluginId);
        Assert.AreEqual(1001, registry.TryGetByPluginId(ProviderSlotKind.PropertyValueScope, "alice.archive")!.SlotId);

        // Built-in slots still refuse explicit rebind attempts.
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.RebindLegacySlotAsync(ProviderSlotKind.PropertyValueScope, 1000, "alice.archive", "Archive"));
    }

    [TestMethod]
    public async Task EndToEnd_bkp_staging_alc_loading_key_pinning_legacy_options_seed_and_fault_isolation()
    {
        using var tempDir = new TempAppDataDir();
        await using var dbFixture = await SqliteDbFixture.CreateAsync();

        // Pre-populate a legacy AppData config file to verify one-way non-destructive option seeding.
        var configsDir = Path.Combine(tempDir.Path, "configs");
        Directory.CreateDirectory(configsDir);
        var legacyFile = Path.Combine(configsDir, "legacy-third-party.json");
        await File.WriteAllTextAsync(legacyFile, """{"archiveLegacy":{"cookie":"sid=legacy123","rateLimitMs":500}}""");

        var layout = new PluginDirectoryLayout(tempDir.Path);
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);

        // Stage two plugins: one healthy signed plugin and one broken plugin to prove fault isolation.
        using (var initialHost = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance))
        {
            await initialHost.InitializeAsync();

            using var goodBkp = BuildTestBkpArchive(new PluginManifest
            {
                Id = "community.archive",
                Name = "Archive Hub",
                LocalizedNames = new Dictionary<string, string> { ["zh-CN"] = "归档中心" },
                Version = "1.0.0",
                EntryFile = "Community.Archive.Plugin.dll",
                IconFile = "assets/icon.png",
                PublicKey = "ed25519-pub-key-alpha",
                LegacyBindings = new PluginLegacyBindings
                {
                    PropertyValueScope = 1001,
                    EnhancerId = 2,
                    LegacyOptionsJsonKey = "archiveLegacy"
                }
            }, failing: false);

            var staged = await initialHost.StagePackageAsync(goodBkp);
            Assert.AreEqual(PluginLoadState.StagedForInstall, staged.State);
            Assert.IsTrue(staged.PendingRestart);
            Assert.IsTrue(staged.HasPinnedPublicKey);

            // Spoofed update with missing or mismatched publicKey is rejected before touching staging/installed.
            using var spoofedBkp = BuildTestBkpArchive(new PluginManifest
            {
                Id = "community.archive",
                Name = "Spoofed Archive",
                Version = "1.0.1",
                EntryFile = "Community.Archive.Plugin.dll",
                PublicKey = "ed25519-pub-key-attacker"
            }, failing: false);

            await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
                initialHost.StagePackageAsync(spoofedBkp));

            using var brokenBkp = BuildTestBkpArchive(new PluginManifest
            {
                Id = "community.broken",
                Name = "Broken Plugin",
                Version = "1.0.0",
                EntryFile = "Community.Broken.Plugin.dll"
            }, failing: true);

            await initialHost.StagePackageAsync(brokenBkp);
        }

        // Simulate service restart: staged packages are promoted and loaded into isolated ALCs.
        var restartedRegistry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);
        var host = new PluginHostService(layout, restartedRegistry, new StubHttpClientFactory(), NullLoggerFactory.Instance);
        await host.InitializeAsync();

        var statuses = host.GetPluginStatuses("zh-CN");
        Assert.AreEqual(2, statuses.Count);

        var loadedGood = statuses.Single(s => s.Id == "community.archive");
        Assert.AreEqual(PluginLoadState.Loaded, loadedGood.State);
        Assert.AreEqual("归档中心", loadedGood.Name);
        Assert.IsTrue(loadedGood.HasIcon);
        Assert.IsFalse(loadedGood.PendingRestart);

        var loadedBroken = statuses.Single(s => s.Id == "community.broken");
        Assert.AreEqual(PluginLoadState.Failed, loadedBroken.State);
        StringAssert.Contains(loadedBroken.ErrorMessage, "Simulated plugin initialization failure");

        // UI descriptors include only healthy active plugins.
        var uiDescriptors = host.GetActiveUiDescriptors("zh-CN");
        Assert.AreEqual(1, uiDescriptors.Count);
        Assert.AreEqual("community.archive", uiDescriptors[0].Id);
        Assert.AreEqual(2, uiDescriptors[0].EnhancerTargets.Count);
        Assert.IsNotNull(uiDescriptors[0].ConfigurationSchema);

        // Icon stream resolves safely.
        var icon = host.OpenPluginIcon("community.archive");
        Assert.IsNotNull(icon);
        await using (icon.Value.Stream)
        {
            Assert.AreEqual("image/png", icon.Value.ContentType);
            Assert.IsTrue(icon.Value.Stream.Length > 0);
        }

        // Legacy options were seeded into plugins/data/community.archive/options.json, and custom action can read them.
        using var payloadDoc = JsonDocument.Parse("{}");
        var actionResult = await host.InvokePluginActionAsync("community.archive", "check", payloadDoc.RootElement);
        Assert.IsNotNull(actionResult);
        Assert.IsTrue(actionResult.Value.GetProperty("hasSavedOptions").GetBoolean());

        // Stage uninstall with deleteData=false: restart removes installed/ while preserving user options.json.
        await host.StageUninstallAsync("community.archive", deleteData: false);
        var afterUninstallHost = new PluginHostService(layout, new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory),
            new StubHttpClientFactory(), NullLoggerFactory.Instance);
        await afterUninstallHost.InitializeAsync();
        Assert.IsFalse(afterUninstallHost.GetPluginStatuses().Any(p => p.Id == "community.archive"));
        Assert.IsTrue(File.Exists(Path.Combine(layout.GetDataDirectory("community.archive"), "options.json")));
    }

    [TestMethod]
    public async Task Malicious_zip_paths_and_tampered_feed_sha256_are_rejected()
    {
        using var tempDir = new TempAppDataDir();
        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var layout = new PluginDirectoryLayout(tempDir.Path);
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);

        // 1. Zip-Slip path traversal rejected.
        using var zipSlip = new MemoryStream();
        using (var archive = new ZipArchive(zipSlip, ZipArchiveMode.Create, leaveOpen: true))
        {
            var entry = archive.CreateEntry("../escape.txt");
            await using var writer = new StreamWriter(entry.Open());
            await writer.WriteAsync("escaped");
        }
        zipSlip.Position = 0;

        var host = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance);
        await host.InitializeAsync();
        await Assert.ThrowsExactlyAsync<InvalidDataException>(() => host.StagePackageAsync(zipSlip));

        // 2. Feed URL policy & SHA-256 verification.
        Assert.ThrowsExactly<ArgumentException>(() =>
            PluginFeedManager.NormalizeFeedUrl("http://public-insecure.example/index.min.json"));
        Assert.AreEqual("https://extensions.example/index.min.json",
            PluginFeedManager.NormalizeFeedUrl("https://extensions.example/index.min.json"));
        Assert.AreEqual("http://127.0.0.1:18080/index.min.json",
            PluginFeedManager.NormalizeFeedUrl("http://127.0.0.1:18080/index.min.json"));

        using var validPackage = BuildJsRuleArchive("community.jsrule", "1.2.0");
        var packageBytes = validPackage.ToArray();
        var realSha256 = Convert.ToHexStringLower(SHA256.HashData(packageBytes));

        var fakeTransport = new FakeFeedHttpHandler(packageBytes, realSha256);
        var feedHost = new PluginHostService(layout, registry, fakeTransport, NullLoggerFactory.Instance);
        await feedHost.InitializeAsync();

        var feed = await feedHost.AddFeedAsync("https://extensions.example/index.min.json", "Community Feed");
        var installed = await feedHost.InstallFromFeedAsync(feed.Id, "community.jsrule");
        Assert.AreEqual("1.2.0", installed.Version);

        // Corrupt the served bytes without updating SHA-256 -> must fail verification.
        fakeTransport.CorruptPayload = true;
        await Assert.ThrowsExactlyAsync<InvalidDataException>(() =>
            feedHost.InstallFromFeedAsync(feed.Id, "community.jsrule"));
    }

    private static MemoryStream BuildJsRuleArchive(string id, string version)
    {
        var manifest = new PluginManifest
        {
            Id = id,
            Name = "JS Rule Sample",
            Version = version,
            RuntimeKind = PluginRuntimeKind.JavaScriptRule,
            EntryFile = "scraper.js"
        };
        var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteZipEntry(zip, "plugin.json", JsonSerializer.SerializeToUtf8Bytes(manifest));
            WriteZipEntry(zip, "scraper.js", "export function search(q) { return []; }"u8.ToArray());
        }

        ms.Position = 0;
        return ms;
    }

    private static MemoryStream BuildTestBkpArchive(PluginManifest manifest, bool failing)
    {
        var assemblyName = new AssemblyName(Path.GetFileNameWithoutExtension(manifest.EntryFile));
        var ab = new PersistedAssemblyBuilder(assemblyName, typeof(object).Assembly);
        var module = ab.DefineDynamicModule(manifest.EntryFile);
        var tb = module.DefineType(
            "DynamicTestPlugin.EntryPlugin",
            TypeAttributes.Public | TypeAttributes.Class,
            typeof(object),
            [typeof(IBakabasePlugin)]);

        tb.DefineDefaultConstructor(MethodAttributes.Public);

        var registerInterfaceMethod = typeof(IBakabasePlugin).GetMethod(nameof(IBakabasePlugin.Register))!;
        var targetBridgeMethod = typeof(SyntheticPluginBridge).GetMethod(
            failing ? nameof(SyntheticPluginBridge.RegisterFailing) : nameof(SyntheticPluginBridge.RegisterSample),
            BindingFlags.Public | BindingFlags.Static)!;

        var mb = tb.DefineMethod(
            nameof(IBakabasePlugin.Register),
            MethodAttributes.Public | MethodAttributes.Final | MethodAttributes.HideBySig |
            MethodAttributes.NewSlot | MethodAttributes.Virtual,
            typeof(void),
            [typeof(IPluginRegistrationBuilder), typeof(IPluginHostContext)]);
        var il = mb.GetILGenerator();
        il.Emit(OpCodes.Ldarg_1);
        il.Emit(OpCodes.Ldarg_2);
        il.Emit(OpCodes.Call, targetBridgeMethod);
        il.Emit(OpCodes.Ret);
        tb.DefineMethodOverride(mb, registerInterfaceMethod);
        tb.CreateType();

        using var dllStream = new MemoryStream();
        ab.Save(dllStream);

        var zipStream = new MemoryStream();
        using (var zip = new ZipArchive(zipStream, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteZipEntry(zip, "plugin.json", JsonSerializer.SerializeToUtf8Bytes(manifest));
            WriteZipEntry(zip, manifest.EntryFile, dllStream.ToArray());
            if (!string.IsNullOrWhiteSpace(manifest.IconFile))
            {
                // Minimal 1x1 PNG header bytes
                WriteZipEntry(zip, manifest.IconFile,
                    [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
            }
        }

        zipStream.Position = 0;
        return zipStream;
    }

    private static void WriteZipEntry(ZipArchive archive, string path, byte[] bytes)
    {
        var entry = archive.CreateEntry(path, CompressionLevel.Fastest);
        using var s = entry.Open();
        s.Write(bytes, 0, bytes.Length);
    }

    private sealed class TempAppDataDir : IDisposable
    {
        public string Path { get; } =
            System.IO.Path.Combine(System.IO.Path.GetTempPath(), $"BakabasePluginHostTests_{Guid.NewGuid():N}");

        public TempAppDataDir() => Directory.CreateDirectory(Path);

        public void Dispose()
        {
            if (Directory.Exists(Path))
            {
                Directory.Delete(Path, recursive: true);
            }
        }
    }

    private sealed class SqliteDbFixture : IAsyncDisposable
    {
        private readonly SqliteConnection _connection;
        public IDbContextFactory<BakabaseDbContext> Factory { get; }

        private SqliteDbFixture(SqliteConnection connection, IDbContextFactory<BakabaseDbContext> factory)
        {
            _connection = connection;
            Factory = factory;
        }

        public static async Task<SqliteDbFixture> CreateAsync()
        {
            var connection = new SqliteConnection("DataSource=:memory:");
            await connection.OpenAsync();
            var options = new DbContextOptionsBuilder<BakabaseDbContext>()
                .UseSqlite(connection)
                .Options;
            var factory = new PooledFactory(options);
            await using var db = factory.CreateDbContext();
            await db.Database.EnsureCreatedAsync();
            return new SqliteDbFixture(connection, factory);
        }

        public async ValueTask DisposeAsync() => await _connection.DisposeAsync();

        private sealed class PooledFactory(DbContextOptions<BakabaseDbContext> options)
            : IDbContextFactory<BakabaseDbContext>
        {
            public BakabaseDbContext CreateDbContext() => new(options);
        }
    }

    private sealed class StubHttpClientFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new FailingHandler());

        private sealed class FailingHandler : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
                throw new HttpRequestException("Unexpected outbound HTTP call in offline plugin test.");
        }
    }

    private sealed class FakeFeedHttpHandler(byte[] packageBytes, string sha256) : HttpMessageHandler, IHttpClientFactory
    {
        public bool CorruptPayload { get; set; }

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var uri = request.RequestUri!.AbsoluteUri;
            if (uri.EndsWith("index.min.json", StringComparison.Ordinal))
            {
                var catalog = new PluginFeedIndex
                {
                    Name = "Test Feed",
                    Packages =
                    [
                        new PluginFeedPackageEntry
                        {
                            Id = "community.jsrule",
                            Name = "JS Rule Sample",
                            Version = "1.2.0",
                            RuntimeKind = PluginRuntimeKind.JavaScriptRule,
                            DownloadUrl = "packages/community.jsrule-1.2.0.bkp",
                            Sha256 = sha256
                        }
                    ]
                };
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent(JsonSerializer.Serialize(catalog), Encoding.UTF8, "application/json")
                });
            }

            var bytes = CorruptPayload ? [..packageBytes, (byte) 0xFF] : packageBytes;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(bytes)
            });
        }
    }
}
