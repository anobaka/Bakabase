using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Reflection.Emit;
using System.Runtime.Loader;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Service.Components.DownloadIntents;
using Microsoft.Extensions.DependencyInjection;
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
    public async Task Damaged_state_does_not_reactivate_disabled_packages_or_prevent_core_startup()
    {
        using var temp = new TempAppDataDir();
        var layout = new PluginDirectoryLayout(temp.Path);
        layout.EnsureDirectories();
        await File.WriteAllTextAsync(layout.StateFilePath, "{");
        var catalog = PackageIntegrationCatalog.Prepare(new ServiceCollection(), temp.Path, NullLogger.Instance);
        Assert.IsNotNull(catalog.StateError);
        Assert.AreEqual(0, catalog.Assemblies.Count);
        Assert.AreEqual("{", await File.ReadAllTextAsync(layout.StateFilePath));
    }

    /// <summary>
    /// The desktop app builds its host on the UI thread, which waits there until the packages are
    /// prepared. Anything preparation posts back to that thread would never run: the app used to
    /// stay on its splash screen as soon as one package was staged or installed.
    /// </summary>
    [TestMethod]
    [DataRow(false, DisplayName = "staged")]
    [DataRow(true, DisplayName = "installed")]
    public async Task Preparing_packages_never_waits_for_the_ui_thread_that_called_it(bool alreadyInstalled)
    {
        using var temp = new TempAppDataDir();
        await using var db = await SqliteDbFixture.CreateAsync();
        var layout = new PluginDirectoryLayout(temp.Path);
        using (var registry = new ProviderSlotRegistry<BakabaseDbContext>(db.Factory))
        using (var host = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance))
        {
            await host.InitializeAsync();
            using var package = BuildTestBkpArchive(new PluginManifest
            {
                Id = "sample.catalog", Version = "1.0.0", Name = "Catalog", EntryFile = "Sample.Catalog.dll"
            }, failing: false);
            await host.StagePackageAsync(package);
        }

        if (alreadyInstalled) PackageIntegrationCatalog.Prepare(new ServiceCollection(), temp.Path, NullLogger.Instance);

        Exception? failure = null;
        var ui = new Thread(() =>
        {
            SynchronizationContext.SetSynchronizationContext(new BlockedUiContext());
            try
            {
                PackageIntegrationCatalog.Prepare(new ServiceCollection(), temp.Path, NullLogger.Instance);
            }
            catch (Exception e)
            {
                failure = e;
            }
        }) { IsBackground = true };
        ui.Start();

        Assert.IsTrue(ui.Join(TimeSpan.FromSeconds(20)), "Preparing packages waits for its own UI thread.");
        Assert.IsNull(failure, failure?.ToString());
        Assert.IsFalse(Directory.Exists(layout.GetStagingInstallDirectory("sample.catalog")));
        Assert.IsTrue(File.Exists(Path.Combine(layout.GetInstalledDirectory("sample.catalog"), "plugin.json")));
    }

    /// <summary>A UI thread's context while that thread is blocked: what is posted to it never runs.</summary>
    private sealed class BlockedUiContext : SynchronizationContext
    {
        public override void Post(SendOrPostCallback d, object? state)
        {
        }

        public override SynchronizationContext CreateCopy() => this;
    }

    [TestMethod]
    public async Task Install_rejects_missing_or_wrong_site_adapters_before_replacing_anything()
    {
        using var temp = new TempAppDataDir();
        await using var db = await SqliteDbFixture.CreateAsync();
        var layout = new PluginDirectoryLayout(temp.Path);
        using var registry = new ProviderSlotRegistry<BakabaseDbContext>(db.Factory);
        using var host = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance);
        await host.InitializeAsync();
        foreach (var file in new[] { "Bakabase.Integrations.catalog.dll", "Bakabase.Integrations.other.dll", "../other.dll" })
        {
            using var package = BuildTestBkpArchive(new PluginManifest
            {
                Id = "sample.catalog", Version = "1.0.0", Name = "Catalog",
                EntryFile = "Sample.Catalog.dll", IntegrationFile = file
            }, failing: false);
            await Assert.ThrowsExactlyAsync<InvalidDataException>(() => host.StagePackageAsync(package));
        }
        Assert.AreEqual(0, host.GetPluginStatuses().Count);
        Assert.IsFalse(Directory.Exists(layout.GetStagingInstallDirectory("sample.catalog")));
    }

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

        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.RebindLegacySlotsAsync([claimed1001], "alice.archive", "Archive"));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.RebindLegacySlotsAsync([builtinSlot], "alice.archive", "Archive"));
    }

    [TestMethod]
    public async Task Recovery_transfers_only_missing_plugins_with_matching_claims_as_a_group()
    {
        using var temp = new TempAppDataDir();
        await using var db = await SqliteDbFixture.CreateAsync();
        using var registry = new ProviderSlotRegistry<BakabaseDbContext>(db.Factory);
        var layout = new PluginDirectoryLayout(temp.Path);
        var original = new PluginManifest
        {
            Name = "Catalog", Id = "old.catalog", EntryFile = "Old.Catalog.dll",
            LegacyBindings = new PluginLegacyBindings { PropertyValueScope = 1001, EnhancerId = 2, ThirdPartyId = 3 }
        };
        using (var staging = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance))
        {
            await staging.InitializeAsync();
            await registry.EnsurePluginSlotsAsync(original, PluginCapabilityFlags.Enhancer | PluginCapabilityFlags.AuthHttp);
            using var full = BuildTestBkpArchive(original with { Id = "new.catalog", EntryFile = "New.Catalog.dll" }, false);
            using var partial = BuildTestBkpArchive(original with
            {
                Id = "other.catalog", EntryFile = "Other.Catalog.dll",
                LegacyBindings = new PluginLegacyBindings { PropertyValueScope = 1001 }
            }, false);
            await staging.StagePackageAsync(full);
            await staging.StagePackageAsync(partial);
        }

        using var host = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance);
        await host.InitializeAsync();
        var missing = host.GetMissingPluginSlots();
        Assert.AreEqual(3, missing.Count);
        Assert.IsTrue(missing.All(s => s.CompatiblePluginIds!.SequenceEqual(["new.catalog"])));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            host.RebindLegacySlotAsync(ProviderSlotKind.Enhancer, 2, "other.catalog"));
        await host.SetPluginEnabledAsync("new.catalog", false);
        Assert.IsTrue(host.GetMissingPluginSlots().All(s => s.CompatiblePluginIds!.Count == 0));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            host.RebindLegacySlotAsync(ProviderSlotKind.Enhancer, 2, "new.catalog"));

        await host.SetPluginEnabledAsync("new.catalog", true);
        var restored = await host.RebindLegacySlotAsync(ProviderSlotKind.Enhancer, 2, "new.catalog");
        Assert.AreEqual(ProviderSlotKind.Enhancer, restored.Kind);
        foreach (var item in missing)
        {
            var binding = registry.ResolveBySlotId(item.Kind, item.SlotId);
            Assert.AreEqual("new.catalog", binding.PluginId);
            Assert.IsTrue(binding.IsActive);
        }
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            host.RebindLegacySlotAsync(ProviderSlotKind.Enhancer, 2, "new.catalog"));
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

    [TestMethod]
    public async Task Instance_value_scope_toggles_protect_manual_and_manage_user_custom_scopes()
    {
        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);
        await registry.InitializeAsync();

        // Manual (0) can never be disabled.
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.SetSlotEnabledAsync(ProviderSlotKind.PropertyValueScope, 0, enabled: false));

        // Built-in non-manual scope (1005 Kodi) can be hidden on this instance and re-enabled.
        var disabledBuiltin = await registry.SetSlotEnabledAsync(ProviderSlotKind.PropertyValueScope, 1005, enabled: false);
        Assert.IsFalse(disabledBuiltin.IsEnabled);
        Assert.IsFalse(disabledBuiltin.IsActive);
        Assert.IsFalse(registry.GetEnabledValueScopes().Any(s => s.SlotId == 1005));

        // Unbound historical slot (1001) can also have its instance visibility persisted without installing its plugin.
        var hiddenLegacy = await registry.SetSlotEnabledAsync(ProviderSlotKind.PropertyValueScope, 1001, enabled: false);
        Assert.IsFalse(hiddenLegacy.IsEnabled);
        Assert.IsTrue(hiddenLegacy.IsUnboundLegacy);
        Assert.IsFalse(registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, 1001).IsEnabled);

        // User-created custom value scopes allocate dynamic slot IDs >= 10000 and support rename + delete.
        var custom1 = await registry.CreateCustomValueScopeAsync("Curated Notes");
        var custom2 = await registry.CreateCustomValueScopeAsync("Translation Layer");
        Assert.IsTrue(custom1.SlotId >= 10000);
        Assert.AreEqual(custom1.SlotId + 1, custom2.SlotId);
        Assert.IsTrue(custom1.IsUserCustom);
        Assert.IsTrue(custom1.IsActive);
        Assert.IsTrue(custom1.IsEnabled);
        Assert.AreEqual($"user.scope-{custom1.SlotId}", custom1.PluginId);

        var renamed = await registry.RenameCustomValueScopeAsync(custom1.SlotId, "Editorial Notes");
        Assert.AreEqual("Editorial Notes", renamed.DisplayName);
        Assert.AreEqual("Editorial Notes", renamed.EffectiveDisplayName);

        // Built-in slots reject custom rename/delete operations.
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.RenameCustomValueScopeAsync(1005, "Not Custom"));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            registry.DeleteCustomValueScopeAsync(1005));

        await registry.DeleteCustomValueScopeAsync(custom2.SlotId);
        Assert.IsFalse(registry.GetAllSlots(ProviderSlotKind.PropertyValueScope).Any(s => s.SlotId == custom2.SlotId));
        await registry.InitializeAsync();
        Assert.IsFalse(registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, custom2.SlotId).IsEnabled);
        await Assert.ThrowsExactlyAsync<KeyNotFoundException>(() =>
            registry.SetSlotEnabledAsync(ProviderSlotKind.PropertyValueScope, custom2.SlotId, true));
        var next = await registry.CreateCustomValueScopeAsync("New source");
        Assert.IsTrue(next.SlotId > custom2.SlotId);
    }

    [TestMethod]
    public async Task BuiltIn_plugins_host_tools_nine_capabilities_and_platform_holdings_service_work_end_to_end()
    {
        using var tempDir = new TempAppDataDir();
        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var layout = new PluginDirectoryLayout(tempDir.Path);
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);

        string? muxedOutput = null;
        var toolsOptions = new PluginHostToolsOptions
        {
            MediaStreamMerger = (video, audio, output, _) =>
            {
                muxedOutput = $"{video}+{audio}->{output}";
                return Task.CompletedTask;
            }
        };

        var builtInSample = new FullSpectrumBuiltInPlugin();
        var descriptor = new BuiltInPluginDescriptor(
            new PluginManifest
            {
                Id = "core.sample-store",
                Name = "Sample Store",
                Version = "2.5.0"
            },
            _ => builtInSample);

        using var host = new PluginHostService(
            layout,
            registry,
            new StubHttpClientFactory(),
            NullLoggerFactory.Instance,
            [descriptor],
            serviceProvider: null,
            toolsOptions: toolsOptions);
        await host.InitializeAsync();

        // 1. Built-in plugin is loaded, protected from external .bkp overwrite and uninstall, and exposes all 9 capabilities.
        var statuses = host.GetPluginStatuses();
        var storeStatus = statuses.Single(s => s.Id == "core.sample-store");
        Assert.IsTrue(storeStatus.IsBuiltIn);
        Assert.AreEqual(PluginLoadState.Loaded, storeStatus.State);

        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            host.StageUninstallAsync("core.sample-store"));

        using var hijackBkp = BuildJsRuleArchive("core.sample-store", "9.9.9");
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            host.StagePackageAsync(hijackBkp));

        var ui = host.GetActiveUiDescriptors().Single(d => d.Id == "core.sample-store");
        Assert.IsTrue(ui.IsBuiltIn);
        Assert.IsNotNull(ui.HoldingTableSchema);
        Assert.AreEqual(1, ui.WorkflowItemTypes.Count);
        Assert.AreEqual(1, ui.WorkflowActivities.Count);

        var loaded = host.TryGetLoadedPlugin("core.sample-store")!;
        Assert.IsNotNull(loaded.IdentityLookup);
        Assert.IsNotNull(loaded.Workflow);
        Assert.IsNotNull(loaded.Platform);
        var identityDetail = await loaded.IdentityLookup.LookupIdentityAsync("item-100");
        Assert.AreEqual("Sample Title 100", identityDetail!.Title);

        // Verify 4-way PluginFetchHandoff union factory contracts.
        Assert.AreEqual(PluginFetchHandoffKind.LocalFiles,
            (await loaded.Platform.FetchHoldingAsync("item-100", tempDir.Path)).Kind);
        Assert.AreEqual(PluginFetchHandoffKind.TorrentMetadata,
            (await loaded.Platform.FetchHoldingAsync("torrent-200", tempDir.Path)).Kind);
        Assert.AreEqual(PluginFetchHandoffKind.SharedLinks,
            (await loaded.Platform.FetchHoldingAsync("cloud-300", tempDir.Path)).Kind);
        Assert.AreEqual(PluginFetchHandoffKind.Suspended,
            (await loaded.Platform.FetchHoldingAsync("manual-400", tempDir.Path)).Kind);

        // Verify IPluginHostTools temp directory sandboxing & stream muxing callback.
        Assert.IsNotNull(builtInSample.CapturedTools);
        var scratch = builtInSample.CapturedTools.AllocateTempDirectory("dash-job");
        StringAssert.StartsWith(scratch, Path.GetFullPath(Path.Combine(tempDir.Path, "temp", "plugins", "core.sample-store")));
        Assert.IsTrue(Directory.Exists(scratch));
        await builtInSample.CapturedTools.MergeMediaStreamsAsync("v.m4s", "a.m4s", "out.mp4");
        Assert.AreEqual("v.m4s+a.m4s->out.mp4", muxedOutput);

        // 2. Unified PlatformHoldingService syncs, searches, preserves user state across re-sync, and runs holding actions.
        var sourceSlot = registry.TryGetByPluginId(ProviderSlotKind.ResourceSource, "core.sample-store")!;
        var holdingService = new PlatformHoldingService<BakabaseDbContext>(dbFixture.Factory, registry, host);

        var syncedCount = await holdingService.SyncFromPluginAsync(sourceSlot.SlotId);
        Assert.AreEqual(2, syncedCount);

        var searchAll = await holdingService.SearchAsync(new PlatformHoldingSearchRequest { PluginId = "core.sample-store" });
        Assert.AreEqual(2, searchAll.TotalCount);
        var first = searchAll.Items.Single(i => i.SourceKey == "item-100");
        Assert.AreEqual("/library/item-100", first.LocalPath);
        Assert.IsTrue(first.IsLocalAvailable);

        // Bind resource & hide holding, then re-sync: ResourceId and IsHidden must be preserved!
        await holdingService.BindResourceAsync(first.Id, resourceId: 42);
        await holdingService.SetHiddenAsync(first.Id, isHidden: true);

        var visibleOnly = await holdingService.SearchAsync(new PlatformHoldingSearchRequest { SourceSlotId = sourceSlot.SlotId });
        Assert.AreEqual(1, visibleOnly.TotalCount);

        await holdingService.SyncFromPluginAsync(sourceSlot.SlotId);
        var afterResync = await holdingService.GetBySourceKeyAsync(sourceSlot.SlotId, "item-100");
        Assert.IsNotNull(afterResync);
        Assert.AreEqual(42, afterResync.ResourceId);
        Assert.IsTrue(afterResync.IsHidden);

        // Execute holding action updates detected local path when plugin state changes.
        builtInSample.DynamicPaths["item-200"] = "/library/item-200-installed";
        var actionResp = await holdingService.InvokeHoldingActionAsync(
            visibleOnly.Items.Single().Id, "install", payload: null);
        Assert.IsNotNull(actionResp);
        Assert.AreEqual("installed", actionResp.Value.GetProperty("status").GetString());
        var updated200 = await holdingService.GetBySourceKeyAsync(sourceSlot.SlotId, "item-200");
        Assert.AreEqual("/library/item-200-installed", updated200!.LocalPath);
        Assert.IsTrue(updated200.IsLocalAvailable);
    }

    [TestMethod]
    public async Task JsScraperHost_executes_sandboxed_es_module_with_http_html_options_and_blocks_eval_and_clr()
    {
        using var tempDir = new TempAppDataDir();
        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var layout = new PluginDirectoryLayout(tempDir.Path);
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);

        const string sampleHtml = """
            <html><body>
              <article class="entry" data-id="BK-7788">
                <h1 class="title">Sandboxed Catalog Entry</h1>
                <img class="poster" src="https://catalog.example/covers/7788.jpg" />
                <ul class="tags"><li>Sci-Fi</li><li>Soundtrack</li></ul>
              </article>
            </body></html>
            """;

        const string jsSource = """
            export const requiresLocalFiles = false;
            export const targets = [
              { key: "title", label: "Title", isMultiple: false },
              { key: "tags", label: "Tags", isMultiple: true },
              { key: "cover", label: "Cover", isMultiple: true }
            ];
            export const auth = {
              supportsProxy: true,
              cookieCaptureStartUrl: "https://catalog.example/login"
            };

            export function tryParseSharedUrl(url) {
              const m = /catalog\.example\/items\/([A-Z0-9-]+)/i.exec(url);
              return m ? m[1] : null;
            }

            export function lookupIdentity(sourceKey) {
              const resp = baka.http.get("https://catalog.example/items/" + sourceKey);
              const title = baka.html.selectText(resp.text, "h1.title");
              const cover = baka.html.selectAttr(resp.text, "img.poster", "src");
              return { sourceKey, title, coverUrls: cover ? [cover] : [] };
            }

            export function validateCookie(cookie) {
              return { isValid: cookie.includes("session="), accountName: "js-user" };
            }

            export function enhance(req) {
              const saved = baka.options.get();
              baka.log("Enhancing " + req.keywordOrPath + " with prefix=" + (saved.prefix || "none"));
              const resp = baka.http.get("https://catalog.example/search?q=" + encodeURIComponent(req.keywordOrPath));
              const id = baka.html.selectAttr(resp.text, "article.entry", "data-id");
              const title = baka.html.selectText(resp.text, "h1.title");
              const tags = baka.html.select(resp.text, "ul.tags li").map(x => x.text);
              const cover = baka.html.selectAttr(resp.text, "img.poster", "src");
              return {
                matchedExternalId: id,
                values: {
                  title: (saved.prefix ? saved.prefix + " " : "") + title,
                  tags: tags,
                  cover: cover ? [cover] : []
                }
              };
            }

            export function invokeAction(name, payload) {
              if (name === "try-eval") {
                return eval("1 + 1");
              }
              return { echoed: name, input: payload };
            }
            """;

        var manifest = new PluginManifest
        {
            Id = "community.catalog-js",
            Name = "Catalog JS Rule",
            Version = "1.0.0",
            RuntimeKind = PluginRuntimeKind.JavaScriptRule,
            EntryFile = "rule.mjs"
        };

        using var archive = new MemoryStream();
        using (var zip = new ZipArchive(archive, ZipArchiveMode.Create, leaveOpen: true))
        {
            WriteZipEntry(zip, "plugin.json", JsonSerializer.SerializeToUtf8Bytes(manifest));
            WriteZipEntry(zip, "rule.mjs", Encoding.UTF8.GetBytes(jsSource));
        }
        archive.Position = 0;

        var httpMock = new StaticHtmlHttpFactory(sampleHtml);
        using (var stagingHost = new PluginHostService(layout, registry, httpMock, NullLoggerFactory.Instance))
        {
            await stagingHost.InitializeAsync();
            await stagingHost.StagePackageAsync(archive);
        }

        // Seed plugin options before restart to verify baka.options.get() reads plugin data directory options.json.
        var dataDir = layout.GetDataDirectory("community.catalog-js");
        Directory.CreateDirectory(dataDir);
        await File.WriteAllTextAsync(Path.Combine(dataDir, "options.json"), """{"prefix":"[Verified]"}""");

        using var host = new PluginHostService(
            layout,
            new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory),
            httpMock,
            NullLoggerFactory.Instance);
        await host.InitializeAsync();

        var loaded = host.TryGetLoadedPlugin("community.catalog-js")!;
        Assert.AreEqual(PluginLoadState.Loaded, loaded.State);
        Assert.IsNotNull(loaded.Enhancer);
        Assert.IsNotNull(loaded.IdentityLookup);
        Assert.IsNotNull(loaded.AuthHttp);
        Assert.IsNotNull(loaded.ActionHandler);
        Assert.AreEqual(3, loaded.Enhancer.Targets.Count);

        // Shared URL parse + HTTP/HTML identity lookup
        Assert.IsTrue(loaded.IdentityLookup.TryParseSharedUrl(new Uri("https://catalog.example/items/BK-7788"), out var parsedKey));
        Assert.AreEqual("BK-7788", parsedKey);
        var identity = await loaded.IdentityLookup.LookupIdentityAsync("BK-7788");
        Assert.IsNotNull(identity);
        Assert.AreEqual("Sandboxed Catalog Entry", identity.Title);

        // Cookie validation
        var validCookie = await loaded.AuthHttp.ValidateCookieAsync("session=abc");
        Assert.IsTrue(validCookie.IsValid);
        Assert.AreEqual("js-user", validCookie.AccountName);

        // Enhance execution with CsQuery HTML selectors + saved options + logs
        var enhanced = await loaded.Enhancer.EnhanceAsync(new PluginEnhanceRequest("BK-7788", null, null));
        Assert.AreEqual("BK-7788", enhanced.MatchedExternalId);
        Assert.AreEqual("[Verified] Sandboxed Catalog Entry",
            enhanced.Values.Single(v => v.TargetKey == "title").Value.GetString());
        Assert.AreEqual(2, enhanced.Values.Single(v => v.TargetKey == "tags").Value.GetArrayLength());
        Assert.IsTrue(enhanced.Logs!.Any(l => l.Contains("prefix=[Verified]")));

        // Custom action succeeds for normal JSON and blocks dynamic string compilation (eval)
        using var pingDoc = JsonDocument.Parse("""{"ok":true}""");
        var pingRes = await host.InvokePluginActionAsync("community.catalog-js", "ping", pingDoc.RootElement);
        Assert.AreEqual("ping", pingRes!.Value.GetProperty("echoed").GetString());

        await Assert.ThrowsAsync<Exception>(() =>
            host.InvokePluginActionAsync("community.catalog-js", "try-eval", pingDoc.RootElement));
    }

    [TestMethod]
    public async Task PackBkpScript_builds_and_loads_all_12_external_bkp_packages_in_isolated_PluginLoadContexts()
    {
        var repoRoot = FindRepoRoot();
        var packScript = Path.Combine(repoRoot, "plugins", "scripts", "pack-bkp.py");
        Assert.IsTrue(File.Exists(packScript), $"Expected pack-bkp.py at {packScript}");

        using var tempDir = new TempAppDataDir();
        var bkpOutDir = Path.Combine(tempDir.Path, "bkp-out");

        var psi = new ProcessStartInfo("python3")
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false
        };
        psi.ArgumentList.Add(packScript);
        psi.ArgumentList.Add("--out-dir");
        psi.ArgumentList.Add(bkpOutDir);

        using (var proc = Process.Start(psi)!)
        {
            var stdout = proc.StandardOutput.ReadToEndAsync();
            var stderr = proc.StandardError.ReadToEndAsync();
            await proc.WaitForExitAsync();
            Assert.AreEqual(0, proc.ExitCode, $"pack-bkp.py failed:\nSTDOUT:\n{await stdout}\nSTDERR:\n{await stderr}");
        }

        var indexPath = Path.Combine(bkpOutDir, "index.min.json");
        Assert.IsTrue(File.Exists(indexPath));
        var feed = JsonSerializer.Deserialize<PluginFeedIndex>(
            await File.ReadAllTextAsync(indexPath),
            new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
        Assert.IsNotNull(feed);
        Assert.AreEqual(12, feed.Packages.Count);

        await using var dbFixture = await SqliteDbFixture.CreateAsync();
        var data = Path.Combine(tempDir.Path, "appdata");
        var layout = new PluginDirectoryLayout(data);
        var entryHashes = new HashSet<string>();
        Assert.AreEqual(0, PackageIntegrationCatalog.Prepare(new ServiceCollection(), data, NullLogger.Instance)
            .Assemblies.Count);
        var registry = new ProviderSlotRegistry<BakabaseDbContext>(dbFixture.Factory);

        using (var initialHost = new PluginHostService(layout, registry, new StubHttpClientFactory(), NullLoggerFactory.Instance))
        {
            await initialHost.InitializeAsync();
            foreach (var pkg in feed.Packages)
            {
                var archivePath = Path.Combine(bkpOutDir, $"{pkg.Id}-{pkg.Version}.bkp");
                Assert.IsTrue(File.Exists(archivePath), $"Missing packed archive {archivePath}");
                var actualHash = Convert.ToHexStringLower(SHA256.HashData(await File.ReadAllBytesAsync(archivePath)));
                Assert.AreEqual(pkg.Sha256, actualHash, $"SHA-256 mismatch for {pkg.Id}");

                var slug = PluginIdentity.Parse(pkg.Id).Slug;
                using (var archive = ZipFile.OpenRead(archivePath))
                {
                    using var manifestStream = archive.GetEntry("plugin.json")!.Open();
                    var manifest = JsonSerializer.Deserialize<PluginManifest>(manifestStream)!;
                    Assert.AreEqual($"Bakabase.Plugins.External.{slug}.dll", manifest.EntryFile);
                    Assert.AreEqual($"Bakabase.Integrations.{slug}.dll", manifest.IntegrationFile);
                    CollectionAssert.AreEquivalent(
                        new[] { manifest.EntryFile, $"Bakabase.Integrations.{slug}.dll" },
                        archive.Entries.Select(e => e.FullName).Where(n => n.EndsWith(".dll")).ToArray());
                    using var dll = archive.GetEntry(manifest.EntryFile)!.Open();
                    Assert.IsTrue(entryHashes.Add(Convert.ToHexString(SHA256.HashData(dll))),
                        "Different plugins must never distribute the same aggregate DLL.");
                    Assert.IsNotNull(archive.GetEntry("ui.json"));
                    if (manifest.IconFile != null) Assert.IsNotNull(archive.GetEntry(manifest.IconFile));
                }

                await using var stream = new FileStream(archivePath, FileMode.Open, FileAccess.Read, FileShare.Read);
                var staged = await initialHost.StagePackageAsync(stream);
                Assert.AreEqual(PluginLoadState.StagedForInstall, staged.State);
                Assert.IsTrue(staged.PendingRestart);
            }
        }

        var services = new ServiceCollection();
        var catalog = PackageIntegrationCatalog.Prepare(services, data, NullLogger.Instance);
        using var activeHost = new PluginHostService(layout, registry, new StubHttpClientFactory(),
            NullLoggerFactory.Instance, integrations: catalog);
        await activeHost.InitializeAsync();

        var statuses = activeHost.GetPluginStatuses();
        Assert.AreEqual(12, statuses.Count);
        foreach (var status in statuses)
        {
            Assert.IsFalse(status.IsBuiltIn, $"Expected {status.Id} to load as external .bkp");
            Assert.AreEqual(PluginLoadState.Loaded, status.State, $"Plugin {status.Id} failed: {status.ErrorMessage}");
            Assert.IsNull(status.ErrorMessage);
        }

        Assert.AreEqual(12, catalog.Assemblies.Count);
        foreach (var adapter in catalog.Assemblies)
        {
            var context = (PluginLoadContext)AssemblyLoadContext.GetLoadContext(adapter)!;
            var plugin = activeHost.TryGetLoadedPlugin(context.PluginId)!;
            var entry = context.Assemblies.Single(a => a.GetName().Name + ".dll" == plugin.Manifest.EntryFile);
            var entryTypes = entry.GetExportedTypes().Where(t => !t.IsAbstract && typeof(IBakabasePlugin).IsAssignableFrom(t));
            Assert.AreEqual(plugin.Manifest.EntryType, entryTypes.Single().FullName);
            Assert.IsFalse(entry.GetReferencedAssemblies().Any(a => a.Name!.StartsWith("Bakabase.") &&
                a.Name != "Bakabase.Plugin.Abstractions"));
            Assert.AreEqual("Bakabase.Integrations." + plugin.Identity.Slug, adapter.GetName().Name);
            Assert.IsTrue(services.Any(s => !s.IsKeyedService && s.ImplementationType?.Assembly == adapter),
                $"No runtime registrations from {context.PluginId}");
            if (plugin.Userscript != null)
            {
                var contribution = await plugin.Userscript.GetUserscriptContributionAsync();
                Assert.IsNotNull(contribution);
                StringAssert.Contains(contribution.ModuleJavaScript, "registerSite(");
                Assert.IsTrue(plugin.Userscript.AllowedPageOrigins.Count > 0);
            }
        }

        var descriptors = activeHost.GetActiveUiDescriptors("zh-CN");
        Assert.AreEqual(12, descriptors.Count);
        Assert.AreEqual(2, descriptors.Count(d => d.HoldingTableSchema != null));
        Assert.IsTrue(descriptors.All(d => d.Ui is { ValueKind: JsonValueKind.Object }));
        using (var serialized = JsonDocument.Parse(Newtonsoft.Json.JsonConvert.SerializeObject(
                   descriptors[0], new Newtonsoft.Json.JsonSerializerSettings
                   { ContractResolver = new Newtonsoft.Json.Serialization.CamelCasePropertyNamesContractResolver() })))
        {
            var metadata = serialized.RootElement.GetProperty("ui");
            Assert.AreEqual(JsonValueKind.Object, metadata.ValueKind);
            Assert.IsFalse(metadata.TryGetProperty("valueKind", out _));
        }

        var channel = catalog.Assemblies.Single(a => a.GetName().Name == "Bakabase.Integrations.soulplus");
        Assert.IsTrue(PackageIntegrationCatalog.IsEnabled(channel, activeHost));
        await activeHost.SetPluginEnabledAsync("bakabase.soulplus", false);
        Assert.IsFalse(PackageIntegrationCatalog.IsEnabled(channel, activeHost));
        Assert.IsNull(activeHost.TryGetLoadedPlugin("bakabase.soulplus"));
        await activeHost.SetPluginEnabledAsync("bakabase.soulplus", true);
        Assert.IsTrue(PackageIntegrationCatalog.IsEnabled(channel, activeHost));

        foreach (var legacyScopeId in new[] { 1001, 1002, 1003, 1007 })
        {
            var slot = registry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, legacyScopeId);
            Assert.IsTrue(slot.IsActive, $"Expected legacy scope slot {legacyScopeId} to be active");
            Assert.IsFalse(string.IsNullOrWhiteSpace(slot.PluginId));
        }

        await using var provider = services.BuildServiceProvider();
        var resolver = new DownloadSourceResolver([], provider.GetServices<ISiteDownloadMethod>(), activeHost);
        var url = new DownloadCandidate { Id = "gallery", Url = "https://exhentai.org/g/12/abc/" };
        Assert.AreEqual("exHentai", (await resolver.ResolveAsync(url, default)).ProviderId);
        await activeHost.SetPluginEnabledAsync("bakabase.exhentai", false);
        Assert.AreEqual("unknown", (await resolver.ResolveAsync(url, default)).ProviderId);
        await activeHost.SetPluginEnabledAsync("bakabase.exhentai", true);
        Assert.AreEqual("exHentai", (await resolver.ResolveAsync(url, default)).ProviderId);

        var actionPlugin = descriptors.Single(d => d.Capabilities.HasFlag(PluginCapabilityFlags.Actions));
        using var emptyDoc = JsonDocument.Parse("{}");
        var sourcesResult = await activeHost.InvokePluginActionAsync(actionPlugin.Id, "sources", emptyDoc.RootElement);
        Assert.IsNotNull(sourcesResult);
        Assert.AreEqual(20, sourcesResult.Value.GetArrayLength());
    }

    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "plugins", "scripts", "pack-bkp.py")))
            {
                return dir.FullName;
            }

            dir = dir.Parent;
        }

        throw new DirectoryNotFoundException("Could not locate repository root containing plugins/scripts/pack-bkp.py.");
    }

    private sealed class StaticHtmlHttpFactory(string html) : HttpMessageHandler, IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(html, Encoding.UTF8, "text/html")
            });
    }

    private sealed class FullSpectrumBuiltInPlugin :
        IBakabasePlugin,
        IPluginIdentityLookupContributor,
        IPluginPlatformContributor,
        IPluginWorkflowContributor
    {
        public IPluginHostTools? CapturedTools { get; private set; }
        public Dictionary<string, string> DynamicPaths { get; } = new(StringComparer.Ordinal)
        {
            ["item-100"] = "/library/item-100"
        };

        public void Register(IPluginRegistrationBuilder builder, IPluginHostContext context)
        {
            CapturedTools = context.Tools;
            builder
                .AddIdentityLookup(this)
                .AddPlatform(this)
                .AddWorkflow(this);
        }

        public Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default) =>
            Task.FromResult<PluginExternalIdentityDetail?>(
                new PluginExternalIdentityDetail(sourceKey, $"Sample Title {sourceKey.Split('-').Last()}"));

        public bool CanFetchFiles => true;

        public PluginHoldingTableSchema? HoldingTableSchema => new()
        {
            ExtraColumns = [new PluginHoldingColumnSchema("playtime", "Playtime")],
            RowActions = [new PluginHoldingRowActionSchema("install", "Install")]
        };

        public Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default)
        {
            using var doc = JsonDocument.Parse("""{"playtime":120}""");
            IReadOnlyList<PluginPlatformHoldingItem> items =
            [
                new("item-100", "Alpha Project", AccountKey: "acct-1", Category: "App", Attributes: doc.RootElement.Clone()),
                new("item-200", "Beta Soundtrack", AccountKey: "acct-1", Category: "Audio")
            ];
            return Task.FromResult(items);
        }

        public Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default) =>
            Task.FromResult(DynamicPaths.GetValueOrDefault(sourceKey));

        public Task<PluginFetchHandoff> FetchHoldingAsync(
            string sourceKey,
            string workingDirectory,
            Func<int, string?, Task>? onProgress = null,
            CancellationToken ct = default) =>
            Task.FromResult(sourceKey switch
            {
                "item-100" => PluginFetchHandoff.FromLocalDirectory(workingDirectory, ["main.bin"]),
                "torrent-200" => PluginFetchHandoff.FromTorrent([1, 2, 3], "magnet:?xt=urn:btih:0000"),
                "cloud-300" => PluginFetchHandoff.FromSharedLinks(
                    [new PluginSharedLinkCandidate("https://drive.example/s/1", "abcd")], ["pw1"]),
                "manual-400" => PluginFetchHandoff.Suspend("Waiting for browser confirmation", "tok-1"),
                _ => PluginFetchHandoff.Refuse("Unsupported")
            });

        public Task<JsonElement?> ExecuteHoldingActionAsync(
            string sourceKey,
            string actionId,
            JsonElement? payload,
            CancellationToken ct = default)
        {
            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(new { sourceKey, actionId, status = "installed" }));
            return Task.FromResult<JsonElement?>(doc.RootElement.Clone());
        }

        public IReadOnlyList<PluginWorkflowItemTypeDescriptor> ItemTypes =>
            [new("core.sample-store.item", "Sample Store Item")];

        public IReadOnlyList<PluginWorkflowActivityDescriptor> Activities =>
            [new("fetch-items", "Fetch Items", null, "core.sample-store.item")];

        public Task<IReadOnlyList<JsonElement>> ExecuteActivityAsync(
            string activityId,
            JsonElement inputItem,
            JsonElement? config,
            CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<JsonElement>>([inputItem.Clone()]);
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
