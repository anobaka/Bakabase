using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Cover;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Network;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.Infrastructures.Components.Logging;
using Bakabase.Infrastructures.Components.Orm;
using Bakabase.Infrastructures.Components.Orm.Log;
using Bakabase.Infrastructures.Components.SystemService;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Business.Components.Artifacts;
using Bakabase.InsideWorld.Business.Components.Configurations;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.DataSync.Persistence;
using Bakabase.InsideWorld.Business.Components.Dependency.Abstractions;
using Bootstrap.Components.Configuration.Abstractions;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.SevenZip;
using Bakabase.InsideWorld.Business.Components.FileMover;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.Modules.DataSync.Abstractions;
using Bakabase.Modules.DataSync.Runtime;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;
using Bakabase.Modules.ThirdParty.Extensions;
using Bakabase.Service.Extensions;
using Bakabase.TestKit.DataSync;
using Bakabase.TestKit.Implementations;
using Bootstrap.Components.Configuration;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Logging.LogService.Extensions;
using Bootstrap.Components.Logging.LogService.Services;
using Bootstrap.Components.Orm.Extensions;
using Microsoft.Data.Sqlite;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Bakabase.TestKit.Utils;

/// <summary>
/// Test service builder that mirrors BakabaseStartup configuration
/// but replaces GUI and other non-testable components with test implementations.
/// </summary>
public static class TestServiceBuilder
{
    // The wrapper owns only implicit databases and the per-testhost template. Explicit
    // directories can outlive any provider and remain the caller's responsibility.
    private static readonly string? TestCommandRoot = Environment.GetEnvironmentVariable("BAKABASE_TEST_FIXTURE_ROOT");
    private static readonly Lazy<string> ImplicitDatabaseRoot = new(() =>
    {
        var root = TestCommandRoot;
        if (string.IsNullOrEmpty(root)) return Path.GetTempPath();
        if (!Path.IsPathFullyQualified(root) || !Directory.Exists(root) || new DirectoryInfo(root).LinkTarget is not null)
            throw new DirectoryNotFoundException("The test command's database directory is unavailable.");
        return Directory.CreateDirectory(Path.Combine(root, $"host-{Environment.ProcessId}-{Guid.NewGuid():N}")).FullName;
    });

    private static readonly Lazy<Task<string>> MigratedDatabaseTemplate = new(
        CreateMigratedDatabaseTemplate, LazyThreadSafetyMode.ExecutionAndPublication);

    private static readonly bool LogInitializationTiming =
        Environment.GetEnvironmentVariable("BAKABASE_TEST_SERVICE_TIMING") == "1";

    /// <summary>
    /// Build a fully wired test service provider against a fresh temp SQLite DB.
    /// </summary>
    /// <param name="configure">
    /// Optional callback to mutate the service collection after all production
    /// services and test stubs have been registered, but before the provider is
    /// built. Use this to swap a service for a test double — e.g. replace an
    /// <c>IResourceProfileService</c> implementation when a test needs to drive
    /// downstream consumers with synthetic profile data.
    /// </param>
    public static Task<IServiceProvider> BuildServiceProvider(
        Action<IServiceCollection>? configure = null) =>
        BuildServiceProviderCore(Path.Combine(ImplicitDatabaseRoot.Value, $"BakabaseTests_{Guid.NewGuid():N}"), configure, null, true);

    /// <summary>
    /// A fresh caller-owned path under the temp folder. A test can reopen the same database and data sync
    /// folder by passing this path to <see cref="BuildServiceProvider(string, Action{IServiceCollection})"/>.
    /// </summary>
    public static string NewTestDirectory()
    {
        // Use unique database file names to avoid conflicts between parallel tests
        var uniqueId = Guid.NewGuid().ToString("N");
        return Path.Combine(Path.GetTempPath(), $"BakabaseTests_{uniqueId}");
    }

    /// <summary>
    /// Build a fully wired test service provider whose database (<c>test.db</c>) and data sync folders live in
    /// <paramref name="testDir"/>; a database already there (left by an earlier provider, so copied from the same
    /// migrated template) is kept, not replaced.
    /// </summary>
    /// <param name="options">How the provider validates its registrations; none by default.</param>
    public static Task<IServiceProvider> BuildServiceProvider(string testDir,
        Action<IServiceCollection>? configure = null, ServiceProviderOptions? options = null) =>
        BuildServiceProviderCore(testDir, configure, options, false);

    public static Task<IServiceProvider> BuildCoreOnlyServiceProvider() =>
        BuildServiceProviderCore(Path.Combine(ImplicitDatabaseRoot.Value, $"BakabaseTests_{Guid.NewGuid():N}"),
            null, null, true, withSitePackages: false);

    // The original fixtures exercise real site integrations, including old persisted data.
    // Production never scans a test output folder for plugins.
    public static void AddSitePackages(IServiceCollection services)
    {
        foreach (var assembly in new[]
        {
            typeof(Bakabase.Integrations.av.Integration).Assembly,
            typeof(Bakabase.Integrations.bangumi.Integration).Assembly,
            typeof(Bakabase.Integrations.bilibili.Integration).Assembly,
            typeof(Bakabase.Integrations.cien.Integration).Assembly,
            typeof(Bakabase.Integrations.dlsite.Integration).Assembly,
            typeof(Bakabase.Integrations.exhentai.Integration).Assembly,
            typeof(Bakabase.Integrations.fanbox.Integration).Assembly,
            typeof(Bakabase.Integrations.fantia.Integration).Assembly,
            typeof(Bakabase.Integrations.patreon.Integration).Assembly,
            typeof(Bakabase.Integrations.pixiv.Integration).Assembly,
            typeof(Bakabase.Integrations.soulplus.Integration).Assembly,
            typeof(Bakabase.Integrations.vndb.Integration).Assembly,
        })
            Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog.RegisterServices(services, assembly);
    }

    private static async Task<IServiceProvider> BuildServiceProviderCore(string testDir,
        Action<IServiceCollection>? configure, ServiceProviderOptions? options, bool implicitDirectory, bool withSitePackages = true)
    {
        ArgumentException.ThrowIfNullOrEmpty(testDir);
        var started = Stopwatch.GetTimestamp();
        Directory.CreateDirectory(testDir);

        var dbFilePath = Path.Combine(testDir, "test.db");
        var templatePath = await MigratedDatabaseTemplate.Value;
        var templateReady = Stopwatch.GetTimestamp();
        if (!File.Exists(dbFilePath))
        {
            File.Copy(templatePath, dbFilePath);
            if (implicitDirectory) RecordOwnedDatabase(dbFilePath);
        }
        var databaseReady = Stopwatch.GetTimestamp();

        var services = new ServiceCollection();

        // === Basic Services ===
        services.AddLogging(builder => builder.AddConsole().SetMinimumLevel(LogLevel.Warning));
        services.AddLocalization();
        services.AddSingleton<Bakabase.Abstractions.Components.FileSystem.IUserStoragePolicy>(
            new Bakabase.Abstractions.Components.FileSystem.UserStoragePolicy(isContainer: false));
        services.AddSignalR(x => { });

        // === Database ===
        services.AddBootstrapServices<BakabaseDbContext>(c =>
            c.UseBootstrapSqLite(testDir, "test"));
        services.AddSingleton<LogService, SqliteLogService>();
        services.AddBootstrapLogService<LogDbContext>(c =>
            c.UseBootstrapSqLite(testDir, "bootstrap_log"));

        // === Core Business Services (from BakabaseStartup) ===
        if (withSitePackages) AddSitePackages(services);
        services.AddInsideWorldBusinesses();

        // === HTTP Client ===
        services.AddBakabaseHttpClient<BakabaseHttpClientHandler>(InternalOptions.HttpClientNames.Default);

        // === Cookie Validators ===
        services.RegisterAllRegisteredTypeAs<ICookieValidator>();

        // === Options Manager Pool ===
        services.AddSingleton<BakabaseOptionsManagerPool>();

        // === Third Party Logger ===
        services.AddSingleton<ThirdPartyHttpRequestLogger>();

        // === Dependency Services ===
        services.TryAddSingleton<FfMpegService>();
        services.TryAddSingleton<HardwareAccelerationService>();
        services.TryAddSingleton<SevenZipService>();
        services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.TeraBoxCli.TeraBoxCliService>();
        services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.LocaleEmulator.LocaleEmulatorService>();
        services.RegisterAllRegisteredTypeAs<IDependentComponentService>();

        // === Compression ===
        services.TryAddSingleton<CompressedFileService>();
        services.TryAddSingleton<IArchiveExtractionService, ArchiveExtractionService>();

        // === File Mover ===
        services.TryAddSingleton<IFileMover, FileMover>();
        services.AddSingleton<TestFileMover>();

        // === Web Proxy ===
        services.TryAddSingleton<BakabaseWebProxy>();

        // === MediaLibrary Template (includes PathMark services) ===
        services.AddMediaLibraryTemplate<BakabaseDbContext>();

        // === BTask ===
        services.AddBTask<TestBTaskEventHandler>();

        // ==========================
        // TEST IMPLEMENTATIONS
        // ==========================

        // GUI Adapter - use test implementation
        services.AddSingleton<IGuiAdapter, TestGuiAdapter>();

        // Web host environment - minimal stub so the compression / FfMpeg chain resolves
        services.AddSingleton<IWebHostEnvironment>(new TestWebHostEnvironment());

        // Localizer - use test implementation
        services.AddTransient<IBakabaseLocalizer, TestBakabaseLocalizer>();
        services.AddTransient<IDependencyLocalizer, TestDependencyLocalizer>();

        // System Service - use test implementation
        services.AddSingleton<ISystemService, TestSystemService>();

        // Cover Discoverer - use test implementation
        services.AddSingleton<ICoverDiscoverer, TestCoverDiscoverer>();

        // System Player - use test implementation
        services.AddSingleton<ISystemPlayer, TestSystemPlayer>();

        // PrepareCache Trigger - use test implementation
        services.AddSingleton<IPrepareCacheTrigger, TestPrepareCacheTrigger>();

        // File Manager
        services.AddSingleton<IFileManager, FileManager>();

        // FileSystem Options
        services.AddSingleton<IOptionsMonitor<FileSystemOptions>>(
            new TestOptionsMonitor<FileSystemOptions>(new FileSystemOptions()));
        services.AddSingleton<AspNetCoreOptionsManager<FileSystemOptions>>(sp =>
            new AspNetCoreOptionsManager<FileSystemOptions>("filesystem", "filesystem",
                sp.GetRequiredService<IOptionsMonitor<FileSystemOptions>>(),
                sp.GetRequiredService<ILogger<AspNetCoreOptionsManager<FileSystemOptions>>>()));

        // Task Options
        services.AddSingleton<IOptionsMonitor<TaskOptions>>(
            new TestOptionsMonitor<TaskOptions>(new TaskOptions()));
        services.AddSingleton<AspNetCoreOptionsManager<TaskOptions>>(sp =>
            new AspNetCoreOptionsManager<TaskOptions>("task", "task",
                sp.GetRequiredService<IOptionsMonitor<TaskOptions>>(),
                sp.GetRequiredService<ILogger<AspNetCoreOptionsManager<TaskOptions>>>()));

        // Resource Options
        services.AddSingleton<IBOptions<ResourceOptions>>(
            new TestBOptions<ResourceOptions>(new ResourceOptions()));
        services.AddSingleton<IBOptionsManager<ResourceOptions>>(sp =>
            new TestBOptionsManager<ResourceOptions>(sp.GetRequiredService<IBOptions<ResourceOptions>>().Value));

        // UI Options
        services.AddSingleton<IBOptions<UIOptions>>(
            new TestBOptions<UIOptions>(new UIOptions()));
        services.AddSingleton<IBOptionsManager<UIOptions>>(sp =>
            new TestBOptionsManager<UIOptions>(sp.GetRequiredService<IBOptions<UIOptions>>().Value));

        // App Options
        services.AddSingleton<IBOptionsManager<AppOptions>>(
            new TestBOptionsManager<AppOptions>(new AppOptions()));

        // AppService (used by SevenZipService and other dependency components)
        services.AddSingleton<Bakabase.Infrastructures.Components.App.AppService>();

        // Data sync (spec §2.11, §4.7): a per-provider device identity and a desktop host kind, with TryAdd, and
        // this provider's own data sync folders, with AddSingleton so they win over AddDataSync()'s default
        // (AppService's data directory is shared by every provider of the process).
        services.TryAddSingleton<IDataSyncDeviceIdentity>(_ => new TestDataSyncDeviceIdentity());
        services.TryAddSingleton<IDataSyncHostKind>(_ => new TestDataSyncHostKind());
        services.AddSingleton<IDataSyncDataDirectory>(FixedDataSyncDataDirectory.Under(testDir));
        // Durable BT history must have the same isolation as this provider's database.
        services.AddSingleton<Bakabase.Modules.Bittorrent.Abstractions.IBtDownloadManager>(sp =>
            new Bakabase.Modules.Bittorrent.Components.BtDownloadManager(
                sp.GetRequiredService<Bakabase.Modules.Downloader.Abstractions.ITorrentDownloader>(),
                () => Path.Combine(testDir, "bt-downloads"),
                () => sp.GetRequiredService<IBOptions<NetworkOptions>>().Value.BtMaxConcurrentDownloads));
        services.AddSingleton<Bakabase.Modules.HttpDownloads.Abstractions.IHttpDownloadManager>(sp =>
            new Bakabase.Modules.HttpDownloads.Components.HttpDownloadManager(
                sp.GetRequiredService<Bakabase.Modules.Downloader.Abstractions.IHttpDownloader>(),
                () => Path.Combine(testDir, "http-downloads")));

        // Auto-register all [Options]-attributed types as default IBOptions/IBOptionsManager
        // (mirrors what ConfigurationRegistrations does in production, but with empty values).
        // TryAdd so manual registrations above (FileSystemOptions, ResourceOptions, etc.) win.
        RegisterAllOptionsTypes(services);

        // Source health checks in ordinary service tests are offline. Probe-specific fixtures
        // explicitly install bounded fake transports/providers through their override below.
        services.RemoveAll<Bakabase.Modules.Downloader.Cloud.ISourceAvailabilityProbe>();
        services.AddSingleton(new Bakabase.Service.Components.SourceAvailability.SourceAvailabilityStore(
            Path.Combine(testDir, "source-availability")));

        // Isolate plugin host directories (installed/staging/data/temp) per test provider.
        services.AddSingleton(new Bakabase.Modules.PluginHost.Storage.PluginDirectoryLayout(testDir));

        // Per-test overrides last so they win over both production and stubs.
        configure?.Invoke(services);

        // Build provider against its private copy of the fully migrated database.
        var sp = services.BuildServiceProvider(options ?? new ServiceProviderOptions());
        var scope = sp.CreateAsyncScope();
        var scopeSp = scope.ServiceProvider;

        if (LogInitializationTiming)
        {
            Console.WriteLine(
                $"TestServiceBuilder: template wait {Stopwatch.GetElapsedTime(started, templateReady).TotalMilliseconds:F0} ms, " +
                $"database copy {Stopwatch.GetElapsedTime(templateReady, databaseReady).TotalMilliseconds:F0} ms, " +
                $"service setup {Stopwatch.GetElapsedTime(databaseReady).TotalMilliseconds:F0} ms");
        }

        return scopeSp;
    }

    private static async Task<string> CreateMigratedDatabaseTemplate()
    {
        var started = Stopwatch.GetTimestamp();
        var templateDir = Path.Combine(ImplicitDatabaseRoot.Value, $"BakabaseTests_Template_{Guid.NewGuid():N}");
        Directory.CreateDirectory(templateDir);
        var templatePath = Path.Combine(templateDir, "template.db");

        // The migration provider is short lived. Disabling connection pooling ensures that
        // its last connection closes before we checkpoint and copy the database file.
        var connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = templatePath,
            Pooling = false
        }.ToString();
        var services = new ServiceCollection();
        services.AddBootstrapServices<BakabaseDbContext>(options =>
        {
            options.UseSqlite(connectionString, sqlite => sqlite.CommandTimeout(10));
            options.EnableSensitiveDataLogging();
        });

        await using (var provider = services.BuildServiceProvider())
        {
            // Use the same migrations and database pragmas as production initialization.
            await provider.MigrateSqliteDbContexts<BakabaseDbContext>();
        }

        // Migrations can leave committed pages in the WAL. Flush them into template.db
        // before copying only that main file into isolated per-test directories.
        using (var connection = new SqliteConnection(connectionString))
        {
            await connection.OpenAsync();
            using var command = connection.CreateCommand();
            command.CommandText = "PRAGMA wal_checkpoint(TRUNCATE)";
            using var reader = await command.ExecuteReaderAsync();
            if (!await reader.ReadAsync() || reader.GetInt32(0) != 0)
            {
                throw new InvalidOperationException("Could not checkpoint the test database template");
            }
        }

        if (LogInitializationTiming)
        {
            Console.WriteLine(
                $"TestServiceBuilder: one-time database migration {Stopwatch.GetElapsedTime(started).TotalMilliseconds:F0} ms");
        }

        RecordOwnedDatabase(templatePath);
        return templatePath;
    }

    private static void RecordOwnedDatabase(string file)
    {
        if (string.IsNullOrEmpty(TestCommandRoot)) return;
        // The receipt lives outside the test's data directory. Bind it to the
        // original filesystem object so replacement databases cannot be removed.
        var directory = Path.GetDirectoryName(file)!;
        var receipt = Path.Combine(ImplicitDatabaseRoot.Value, Path.GetFileName(directory) + ".sqlite-owner");
        try
        {
            var identity = ArtifactFileIdentity.Read(file);
            using var writer = new StreamWriter(new FileStream(receipt, FileMode.CreateNew, FileAccess.Write));
            writer.Write($"{Path.GetFileName(file)}\n{identity}");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"TestServiceBuilder: could not register the temporary database for cleanup: {ex.Message}");
        }
    }

    private static void RegisterAllOptionsTypes(IServiceCollection services)
    {
        var assemblies = AppDomain.CurrentDomain.GetAssemblies()
            .Where(a => !a.IsDynamic &&
                        (a.FullName?.StartsWith("Bakabase", StringComparison.Ordinal) == true ||
                         a.FullName?.StartsWith("Bootstrap", StringComparison.Ordinal) == true));

        foreach (var assembly in assemblies)
        {
            Type[] types;
            try
            {
                types = assembly.GetTypes();
            }
            catch
            {
                continue;
            }

            foreach (var t in types)
            {
                if (!t.IsPublic || t.IsAbstract || !t.IsClass) continue;
                if (t.GetCustomAttribute<OptionsAttribute>() == null) continue;
                if (t.GetConstructor(Type.EmptyTypes) == null) continue;

                var optionsType = typeof(IBOptions<>).MakeGenericType(t);
                var managerType = typeof(IBOptionsManager<>).MakeGenericType(t);
                var testOptionsType = typeof(TestBOptions<>).MakeGenericType(t);
                var testManagerType = typeof(Implementations.TestBOptionsManager<>).MakeGenericType(t);

                var instance = Activator.CreateInstance(t)!;
                var testOptionsInstance = Activator.CreateInstance(testOptionsType, instance)!;
                var testManagerInstance = Activator.CreateInstance(testManagerType, instance)!;

                services.TryAddSingleton(optionsType, _ => testOptionsInstance);
                services.TryAddSingleton(managerType, _ => testManagerInstance);
            }
        }
    }
}
