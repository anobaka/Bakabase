using System;
using System.Threading.Tasks;
using Bakabase.Modules.RemoteAccess.Components.Management;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Service.Components.ServerData;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Network;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Exceptions;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.App;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;
using Bakabase.Infrastructures.Components.Orm;
using Bakabase.InsideWorld.Business;
using Sentry;
using Sentry.Extensions.Logging;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Business.Components.Configurations;
using Bakabase.InsideWorld.Business.Components.Dependency.Abstractions;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.LocaleEmulator;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.SevenZip;
using Bakabase.InsideWorld.Business.Components.FileMover;
using Bakabase.InsideWorld.Business.Components.Gui;
using Bakabase.InsideWorld.Business.Components.Gui.Extensions;
using Bakabase.InsideWorld.Business.Components.PostParser.Extensions;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.Migrations;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;
using Bakabase.Modules.ThirdParty.ThirdParties.Bilibili;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.Modules.ThirdParty.ThirdParties.Pixiv;
using Bakabase.Modules.ThirdParty.ThirdParties.Fanbox;
using Bakabase.Modules.ThirdParty.ThirdParties.Fantia;
using Bakabase.Modules.ThirdParty.ThirdParties.Cien;
using Bakabase.Modules.ThirdParty.ThirdParties.Patreon;
using Bakabase.Modules.ThirdParty.ThirdParties.Bangumi;
using Bakabase.Modules.ThirdParty.ThirdParties.SoulPlus;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Modules.RemoteAccess.Extensions;
using Bakabase.Service.Components;
using Bakabase.Service.Components.Mcp;
using Bakabase.Service.Components.Access;
using Bakabase.Service.Components.ModelBinding;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Components.DataSync;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Components.Tasks;
using Bakabase.Service.Extensions;
using Bakabase.Service.Services;
using Bakabase.Service.Services.Telemetry;
using Bakabase.Abstractions.Components.Telemetry;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Orm.Extensions;
using Bootstrap.Components.Storage.OneDrive;
using Bootstrap.Models.Constants;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Cors.Infrastructure;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;
using StackExchange.Profiling;

namespace Bakabase.Service.Components
{
    public class BakabaseStartup : AppStartup<BakabaseSwaggerCustomModelDocumentFilter>
    {
        private Func<bool> _analyticsAllowed = () => false;

        public BakabaseStartup(IConfiguration configuration, IWebHostEnvironment env) : base(configuration, env)
        {
        }

        protected override void ConfigureServicesBeforeOthers(IServiceCollection services)
        {
            services.AddInsideWorldBusinesses();

            // The Velopack feed URL is a Bakabase deployment detail, kept out of the
            // generic Bakabase.Infrastructures lib. AppUpdater consumes it via the
            // IAppUpdateSource abstraction.
            services.AddSingleton<BakabaseUpdateSource>();
            services.AddSingleton<IAppUpdateSource>(sp => sp.GetRequiredService<BakabaseUpdateSource>());
            services.AddSingleton<DesktopAppUpdater>(sp => new(sp.GetRequiredService<BakabaseUpdateSource>(),
                source => ActivatorUtilities.CreateInstance<Bakabase.Infrastructures.Components.App.Upgrade.AppUpdater>(sp, source)));
            services.AddSingleton<IAppUpdaterState>(sp => sp.GetRequiredService<DesktopAppUpdater>());

            //services.TryAddSingleton<SimpleBiliBiliFavoritesCollector>();
            services.AddSingleton<OneDriveService>();

            services.AddBootstrapServices<BakabaseDbContext>(c =>
                c.UseBootstrapSqLite(AppDataPath, "bakabase_insideworld"));

            services.AddBakabaseHttpClient<BakabaseHttpClientHandler>(InternalOptions.HttpClientNames.Default);

            // services.AddBakabaseHttpClient<JavLibraryThirdPartyHttpMessageHandler>(InternalOptions.HttpClientNames
            //     .JavLibrary);
            // services.AddSimpleProgressor<JavLibraryDownloader>();


            services.TryAddSingleton<BilibiliCookieValidator>();
            services.TryAddSingleton<DLsiteCookieValidator>();
            services.TryAddSingleton<ExHentaiCookieValidator>();
            services.TryAddSingleton<PixivCookieValidator>();
            services.TryAddSingleton<FanboxCookieValidator>();
            services.TryAddSingleton<FantiaCookieValidator>();
            services.TryAddSingleton<CienCookieValidator>();
            services.TryAddSingleton<PatreonCookieValidator>();
            services.TryAddSingleton<SoulPlusCookieValidator>();
            services.TryAddSingleton<BangumiCookieValidator>();

            services.AddSingleton<BakabaseOptionsManagerPool>();
            services.AddSingleton<DeploymentPathDisplay>();
            services.TryAddSingleton<Bakabase.Abstractions.Components.FileSystem.IUserStoragePolicy>(sp =>
                new Bakabase.Abstractions.Components.FileSystem.UserStoragePolicy(
                    () => sp.GetRequiredService<AppService>().AppDataDirectory));
            services.TryAddSingleton<Bakabase.Service.Services.PathStorageCapacityService>();
            services.AddSingleton(sp => new ResourceUsageService(
                sp.GetRequiredService<AppService>().AppDataDirectory,
                sp.GetRequiredService<IHostApplicationLifetime>().ApplicationStopping));
            services.AddSingleton(sp => new AppStorageUsageService(
                () => sp.GetRequiredService<AppService>().AppDataDirectory,
                sp.GetRequiredService<IHostApplicationLifetime>().ApplicationStopping));

            // What this install tells other devices it is. Before AddRemoteAccess, whose
            // default knows the platform but not the kind.
            services.TryAddSingleton(sp => ServiceSelfDescription.Create(sp, AppService.RuntimeMode));

            // The same current name must be advertised by discovery, pairing handshakes
            // and metadata. Resolve lazily: the identity source itself uses remote access.
            services.TryAddSingleton(sp => new Bakabase.Modules.RemoteAccess.Abstractions.Models.RemoteAccessHostInfo(
                AppService.CoreVersion.ToString())
            {
                GetDisplayNameAsync = async () => (await sp.GetRequiredService<
                    Bakabase.Modules.Federation.Identity.INodeIdentityProvider>().GetAsync()).Name
            });

            // Remote access. Docker has always served whoever could reach the port, so
            // it keeps that as its default; a desktop install starts closed, which is a
            // behavior change for anyone who was quietly relying on LAN reachability.
            services.AddRemoteAccess(AppService.RuntimeMode == RuntimeMode.Docker
                    ? RemoteAccessMode.Unrestricted
                    : RemoteAccessMode.Disabled,
                AppService.CoreVersion.ToString());
            services.AddSingleton<IListeningAddressProvider, AppContextListeningAddressProvider>();
            services.AddSingleton<IRemoteAccessDataDirectory, AppServiceRemoteAccessDataDirectory>();
            services.AddManagedServerConnections();
            services.AddMultiDeviceServices();
            services.AddDataSyncServiceComponents();

            // Which pages CORS, the cross-site guard and the framing headers trust, for the
            // runtime this build is for.
            services.AddBakabaseMcp();
            services.AddSingleton(ServiceCorsOrigins.ForThisBuild);

            // Configured rather than passed to AddMvc because the base AppStartup owns
            // that call; MvcOptions configuration is order-independent.
            services.Configure<MvcOptions>(o =>
            {
                o.Filters.Add<RemoteAccessAuthorizationFilter>();
                o.Filters.Add<LoopbackCrossSiteUserMachineFilter>();
                o.Filters.Add<RemoteAccessPathGuardFilter>();
                o.Filters.Add<UserStoragePathExceptionFilter>();
                FlagsEnumModelBinderProvider.Register(o.ModelBinderProviders);
            });

            // Same reasoning for the hub filter: AppStartup owns AddSignalR, and
            // HubOptions configuration composes rather than replaces.
            services.AddSingleton<RemoteConnectionRegistry>();
            services.AddSingleton(sp => new InstanceAccessSessions(sp.GetRequiredService<AppService>().AppDataDirectory,
                TimeProvider.System));
            services.AddSingleton<InstanceAccessHubFilter>();
            services.Configure<HubOptions>(o => o.AddFilter<InstanceAccessHubFilter>());
            services.AddSingleton<RemoteAccessHubFilter>();
            services.Configure<HubOptions>(o => o.AddFilter<RemoteAccessHubFilter>());
            services.AddHostedService<RemoteAccessConnectionMonitor>();

            // Prints a pairing code when a server with no screen is locked out of itself.
            // The desktop app never prints one: its own window shows and issues codes
            // (Configuration → Remote access, and the devices page), and a code in its log
            // is one more place for it to leak from.
            services.AddHostedService<FirstDevicePairingCodeAnnouncer>();

            services.AddSingleton<ThirdPartyHttpRequestLogger>();

            services.TryAddSingleton<Bakabase.Service.Components.Downloads.AppDownloadManifestService>();
            services.TryAddSingleton<Bakabase.Service.Components.Changelog.ChangelogService>();
            services.TryAddSingleton<Bakabase.Service.Components.Changelog.ChangelogHighlightsService>();

            services.AddBakabaseMigrations();

            services.RegisterAllRegisteredTypeAs<ICookieValidator>();

            services.TryAddSingleton<BilibiliCookieCaptureFlow>();
            services.TryAddSingleton<ExHentaiCookieCaptureFlow>();
            services.TryAddSingleton<DLsiteCookieCaptureFlow>();
            services.TryAddSingleton<PixivCookieCaptureFlow>();
            services.TryAddSingleton<FanboxCookieCaptureFlow>();
            services.TryAddSingleton<FantiaCookieCaptureFlow>();
            services.TryAddSingleton<CienCookieCaptureFlow>();
            services.TryAddSingleton<PatreonCookieCaptureFlow>();
            services.TryAddSingleton<BangumiCookieCaptureFlow>();
            services.TryAddSingleton<SoulPlusCookieCaptureFlow>();
            services.RegisterAllRegisteredTypeAs<ICookieCaptureFlow>();
            services.AddTransient<ICookieCaptureLocalizer, BakabaseCookieCaptureLocalizer>();
            services.AddTransient<CookieCaptureOrchestrator>();

            services.TryAddSingleton<FfMpegService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.BaiduPcsGo.BaiduPcsGoService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.Rclone.RcloneService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.PikPakCli.PikPakCliService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.MegaCmd.MegaCmdService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.TeraBoxCli.TeraBoxCliService>();
            services.TryAddSingleton<Bakabase.Service.Components.CloudDownloads.Rclone.RcloneRemoteEngine>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.CloudTools.PythonRuntimeConfigurationService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.CloudTools.CloudPythonRuntimeService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.CloudTools.GdownService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.CloudTools.GalleryDlService>();
            services.TryAddSingleton<Bakabase.InsideWorld.Business.Components.Dependency.Implementations.CloudTools.PyzipperService>();
            services.TryAddSingleton<HardwareAccelerationService>();
            services.TryAddSingleton<SevenZipService>();
            services.TryAddSingleton<LocaleEmulatorService>();
            services.RegisterAllRegisteredTypeAs<IDependentComponentService>();

            services.TryAddSingleton<WebGuiHubConfigurationAdapter>();
            services.TryAddSingleton<CompressedFileService>();
            services.TryAddSingleton<IArchiveExtractionService, ArchiveExtractionService>();

            services.AddTransient<IBakabaseLocalizer, BakabaseLocalizer>(x =>
                x.GetRequiredService<BakabaseLocalizer>());
            services.AddTransient<IDependencyLocalizer, BakabaseLocalizer>(x =>
                x.GetRequiredService<BakabaseLocalizer>());
            services.AddTransient<BakabaseLocalizer>();

            services.TryAddSingleton<IFileMover, FileMover>();

            services.TryAddSingleton<BakabaseWebProxy>();

            services.AddBTask<BTaskEventHandler>();
            services.AddTransient(sp =>
                sp.GetService<Bakabase.Infrastructures.Components.Gui.IGuiAdapter>()
                    as Bakabase.Infrastructures.Components.Gui.ITrayIconController);
            services.AddSingleton<DynamicTaskRegistry>();
            services.AddSingleton<IPrepareCacheTrigger, PrepareCacheTrigger>();

            services.AddMediaLibraryTemplate<BakabaseDbContext>();

            // Add path mark expiration check job that periodically checks for expired marks
            services.AddHostedService<PathMarkExpirationCheckJob>();

            // Add resource discovery service for SSE-based cover and playable files discovery
            services.AddSingleton<ResourceDiscoveryService>();
            services.AddHostedService(sp => sp.GetRequiredService<ResourceDiscoveryService>());

            // Legacy install AppData detector — fires the dismissable notice on startup.
            // Detection state is held in a singleton so late-connecting hub clients can pick
            // up the notice via WebGuiHub.GetInitialData (rather than relying solely on a
            // one-time SignalR push that races with client connect time).
            services.AddSingleton<Bakabase.Infrastructures.Components.App.LegacyInstallNoticeState>();
            services.AddSingleton<Bakabase.Infrastructures.Components.App.ILegacyInstallNotifier,
                HubLegacyInstallNotifier>();
            services.AddHostedService<Bakabase.Infrastructures.Components.App.LegacyInstallAppDataDetector>();

            // Must be a hosted service: it reads the version this install last ran when the host
            // constructs it, before anything running in the host records the running one.
            services.AddHostedService<Notices.NoticeBaselineInitializer>();

            // Add MiniProfiler for performance tracking
            services.AddMiniProfiler(options =>
            {
                // Route for profiler results: /profiler/results-index
                options.RouteBasePath = "/profiler";
                // Only profile in development or when explicitly enabled
                // Authorization callbacks carry short-lived credentials. Keep the full
                // request URL out of stored profiler results.
                options.ShouldProfile = request => !OAuth.OAuthProviderRegistry.IsCallbackRequest(request);
                // Track SQL if using EF
                options.TrackConnectionOpenClose = true;
            });

            // Keep the results page reachable without collecting profiles for routine Docker traffic.
            var inContainer = string.Equals(Environment.GetEnvironmentVariable("DOTNET_RUNNING_IN_CONTAINER"),
                "true", StringComparison.OrdinalIgnoreCase);
            if (!Configuration.GetValue("PerformanceProfiler:Enabled", !inContainer))
                services.PostConfigure<MiniProfilerOptions>(options => options.ShouldProfile = _ => false);

            // Analytics (Clarity / GA4 / Sentry) — credentials bound from the "Analytics"
            // section of appsettings.json + ENV overrides. The device-id service emits a
            // stable per-install UUID that all three SDKs share, so frontend recordings,
            // backend errors, and behaviour events can be cross-referenced for the same user.
            services.Configure<AnalyticsConfiguration>(Configuration.GetSection("Analytics"));
            services.AddSingleton<IDeviceIdService, DeviceIdService>();
            // Scoped because TelemetrySnapshotService consumes the scoped BakabaseDbContext.
            services.AddScoped<ITelemetrySnapshotService, TelemetrySnapshotService>();
            services.AddHttpContextAccessor();
            services.AddSingleton<TelemetryEnvironment>();
            services.AddSingleton<ITelemetryActorAccessor, TelemetryActorAccessor>();
            services.AddHttpClient(ProductTelemetry.HttpClientName, client => client.Timeout = TimeSpan.FromSeconds(5))
                .RemoveAllLoggers();
            services.AddSingleton<ProductTelemetry>();
            services.AddSingleton<IProductTelemetry>(sp => sp.GetRequiredService<ProductTelemetry>());
            services.AddHostedService(sp => sp.GetRequiredService<ProductTelemetry>());
            services.AddHostedService<RuntimeTelemetry>();

            // Sentry backend SDK. Initialised programmatically (rather than via the more
            // common WebHostBuilder.UseSentry() pattern) because our IHostBuilder is built
            // by the Bakabase.Infrastructures library and we don't have a clean hook there.
            // SentrySdk.Init wires up the global unhandled-exception handlers; the
            // Sentry.AspNetCore HostingStartup attribute auto-attaches the diagnostic
            // listener that captures HTTP request errors. Backend DSN is intentionally
            // separate from the frontend's (per design decision §16, item 2 — two projects).
            var backendSentryDsn = Configuration["Analytics:Sentry:BackendDsn"];
            if (!string.IsNullOrWhiteSpace(backendSentryDsn) && !Env.IsDevelopment())
            {
                SentrySdk.Init(o =>
                {
                    o.Dsn = backendSentryDsn;
                    o.Release = AppService.CoreVersion.ToString();
                    o.Environment = Env.EnvironmentName;
                    o.SendDefaultPii = false;
                    o.AutoSessionTracking = false;
                    o.SendClientReports = false;
                    o.CreateHttpMessageHandler = () => new ConsentHttpMessageHandler(
                        () => _analyticsAllowed(), new System.Net.Http.HttpClientHandler());
                    // Performance tracing off — we want errors only, to stay within free tier.
                    o.TracesSampleRate = 0;
                    // We already log every failed third-party HTTP request via
                    // the scraper's own try/catch and surface them as user-facing
                    // messages. Sentry's HttpClient auto-handler turns each
                    // non-2xx response from CableAV / Fc2 / etc. into a separate
                    // event, which is noise — turn it off.
                    o.CaptureFailedRequests = false;
                    // Breadcrumbs (every HttpClient request, and Information-level logs) must not carry
                    // signed URLs: Bilibili CDN links hold upsig/deadline/oi/mid in their query, other
                    // services put tokens there. Keep scheme, host and path only.
                    o.SetBeforeBreadcrumb(breadcrumb => _analyticsAllowed() ? SentryBreadcrumbScrubber.Scrub(breadcrumb) : null);
                    // Tracing is off; never attach sentry-trace/baggage headers to third-party requests.
                    o.TracePropagationTargets = [];
                    // Drop a couple of known-benign exceptions before they hit
                    // Sentry, otherwise they drown out actionable errors:
                    //   * OperationCanceledException — ASP.NET's signal for a
                    //     client disconnect (tab closed, navigated away).
                    //   * ArgumentOutOfRangeException from ResponseCaching's
                    //     MemoryResponseCache.Set when the framework hands it
                    //     a TimeSpan.Zero validFor (a long-standing bug; the
                    //     request itself still completes).
                    o.SetBeforeSend(@event =>
                    {
                        if (!_analyticsAllowed()) return null;
                        var ex = @event.Exception;
                        while (ex != null)
                        {
                            if (ex is OperationCanceledException)
                            {
                                return null;
                            }
                            if (ex is ArgumentOutOfRangeException aoore &&
                                aoore.ParamName == "AbsoluteExpirationRelativeToNow")
                            {
                                return null;
                            }
                            // User environment / network issues: third-party SSL
                            // handshakes, DNS / host-down timeouts. Bakabase
                            // already surfaces these to the user via the
                            // controller response — Sentry events drown out the
                            // real signal.
                            if (ex is System.Net.Http.HttpRequestException ||
                                ex is System.Net.Sockets.SocketException)
                            {
                                return null;
                            }
                            // Conditions the user resolves themselves — a dependency
                            // (7-Zip / ffmpeg / …) not installed yet, an expired
                            // DLsite cookie, … Bakabase already surfaces these in the
                            // UI; they are not defects. Mark the exception type with
                            // IUserActionableException instead of adding a case here.
                            if (ex is IUserActionableException)
                            {
                                return null;
                            }
                            ex = ex.InnerException;
                        }
                        return @event;
                    });
                });
                SentrySdk.ConfigureScope(scope =>
                {
                    scope.SetTag("release_channel", ReleaseChannelDetector.Detect(Env));
                });

                // Forward Microsoft.Extensions.Logging output into Sentry so any
                // `_logger.LogError(...)` / `_logger.LogCritical(...)` flows into the
                // same dashboard as unhandled exceptions. Lower levels become
                // breadcrumbs to give context to subsequent events.
                //
                // We use MSEL rather than Serilog because the static Serilog logger is
                // constructed inside Bakabase.Infrastructures (submodule we don't own)
                // and threading a Sentry sink through there would require an upstream
                // change. The MSEL provider is independent and works regardless.
                services.AddLogging(builder => builder.AddSentry(o =>
                {
                    o.InitializeSdk = false; // SentrySdk.Init above already did this
                    o.MinimumEventLevel = LogLevel.Error;
                    o.MinimumBreadcrumbLevel = LogLevel.Information;
                }));
            }
        }

        protected override void ConfigureEndpointsAtFirst(IEndpointRouteBuilder routeBuilder)
        {
            routeBuilder.MapMcp("/mcp").ExcludeFromDescription();
            routeBuilder.MapHub<WebGuiHub>("/hub/ui");
        }

        protected override void ConfigureCors(CorsPolicyBuilder builder)
        {
            // Kept with the rest of the allow-list, which the loopback cross-site guard
            // also reads. In a packaged build this also takes yarn dev's server back off.
            ServiceCorsOrigins.ForThisBuild.Configure(builder);
        }

        /// <summary>
        /// The gates every request passes before anything else sees it, in the order that
        /// makes them safe. Public so tests can run exactly this order.
        /// </summary>
        public static void UseRequestGates(IApplicationBuilder app)
        {
            // First, so the gates' own refusals carry it too: the half of the frame rule
            // that the browser enforces.
            app.UseMiddleware<FrameAncestorsPolicy>();
            app.UseMiddleware<FederationExceptionMiddleware>();
            app.UseMiddleware<FederationAccessMiddleware>();
            app.UseMiddleware<RemoteAccessMiddleware>();
            app.UseMiddleware<InstanceAccessMiddleware>();
            app.UseMiddleware<FederationAdministrationMiddleware>();
            // After the loopback bypass above: narrows what a page on another site can
            // make this computer's browser do here, showing this UI in a frame included.
            app.UseMiddleware<LoopbackCrossSiteGuard>();
        }

        internal static Task ServeCurrentSpaEntryPage(HttpContext context, RequestDelegate next)
        {
            var request = context.Request;
            if ((HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method)) &&
                (request.Path == "/" || request.Path == "/index.html"))
            {
                // Packaged index files can have identical lengths and deterministic modification
                // times across releases. ASP.NET's file validators would reuse the old bundle list.
                request.Headers.Remove(HeaderNames.IfNoneMatch);
                request.Headers.Remove(HeaderNames.IfModifiedSince);
                context.Response.OnStarting(() =>
                {
                    var headers = context.Response.Headers;
                    headers.CacheControl = "no-store";
                    headers.Remove(HeaderNames.ETag);
                    headers.Remove(HeaderNames.LastModified);
                    return Task.CompletedTask;
                });
            }

            return next(context);
        }

        public override void Configure(IApplicationBuilder app, IHostApplicationLifetime lifetime)
        {
            app.UseBakabaseMcp();
            var analyticsOptions = app.ApplicationServices.GetRequiredService<IBOptions<AppOptions>>();
            var deploymentIds = app.ApplicationServices.GetRequiredService<IDeviceIdService>();
            _analyticsAllowed = () => analyticsOptions.Value.EnableAnonymousDataTracking && TelemetryEnvironment.CanSend(Env.EnvironmentName) &&
                TelemetryHttpContext.Uuid(deploymentIds.GetOrCreate()) != null;
            app.Use(async (context, next) =>
            {
                if (SetupChildConnection.Current is { Role: "business" } child && await child.TryProxyAsync(context)) return;
                if (ImportProgressStore.Current is not { } monitoring ||
                    !await ImportProgressServer.TryHandleAsync(context, monitoring)) await next();
            });
            var logger = app.ApplicationServices.GetRequiredService<ILogger<BakabaseStartup>>();
            var appService = app.ApplicationServices.GetRequiredService<AppService>();
            logger.LogInformation(
                "AppData anchor: {Anchor}; effective data dir: {Data} (source: {Source})",
                appService.AnchorPath,
                appService.AppDataDirectory,
                appService.DataPathSource);

            // Diagnostics are grouped by anonymous deployment, never interpreted as human users.
            if (SentrySdk.IsEnabled && _analyticsAllowed())
            {
                var deviceId = deploymentIds.GetOrCreate();
                SentrySdk.ConfigureScope(scope => scope.User = new SentryUser { Id = "v2:deployment:" + deviceId });
            }

            // The remote-access gate goes first so nothing downstream — MiniProfiler,
            // Swagger, static files, the SignalR hub — is reachable from another
            // machine before it has been judged. Loopback requests pass straight
            // through, so this is a no-op for the desktop app — except for a page on
            // another site, which LoopbackCrossSiteGuard still judges.
            UseRequestGates(app);
            app.Use(ServeCurrentSpaEntryPage);

            // Enable MiniProfiler - should be early in the pipeline
            app.UseMiniProfiler();

            _ = app.ConfigurePostParser();

            // todo: merge gui configuration
            app.ApplicationServices.GetRequiredService<WebGuiHubConfigurationAdapter>().Initialize();
            app.ConfigureGui();

            base.Configure(app, lifetime);
        }
    }
}
