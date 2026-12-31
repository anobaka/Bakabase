using Bakabase.Modules.Downloader.Extensions;
using Bakabase.Infrastructures.Components.App;
using Bakabase.Abstractions.Components.FileSystem;
using System.IO;
using Bakabase.Abstractions.Components.Events;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Components.ResourceMove;
using Bakabase.Service.Components.Workflow.Resources;
using Bakabase.Service.Components.IdentityLookups;
using Bakabase.Modules.Acquisition.Extensions;
using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Modules.Collection.Abstractions.Services;
using Bakabase.Modules.Collection.Extensions;
using Bakabase.Abstractions.Components.Tracing;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.CollectionMemo;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Business.Components.DataSync;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bakabase.InsideWorld.Business.Components.FileExplorer;
using Bakabase.InsideWorld.Business.Components.FileNameModifier.Extensions;
using Bakabase.InsideWorld.Business.Components.PlayList.Extensions;
using Bakabase.InsideWorld.Business.Components.PlayList.Services;
using Bakabase.InsideWorld.Business.Components.PostParser.Extensions;
using Bakabase.InsideWorld.Business.Components.ReservedProperty;
using Bakabase.InsideWorld.Business.Components.Resource.Components.Player;
using Bakabase.InsideWorld.Business.Components.Search;
using Bakabase.InsideWorld.Business.Components.Search.Index;
using Bakabase.InsideWorld.Business.Components.Tampermonkey;
using Bakabase.InsideWorld.Business.Components.ThirdParty;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.Modules.AI.Extensions;
using Bakabase.Modules.Alias.Extensions;
using Bakabase.Modules.BulkModification.Extensions;
using Bakabase.Modules.HealthScore.Extensions;
using Bakabase.Modules.Preference.Extensions;
using Bakabase.Modules.Notification.Abstractions.Components;
using Bakabase.Modules.Notification.Extensions;
using Bakabase.Modules.Player.Extensions;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.Subscription.Extensions;
using Bakabase.Modules.Workflow.Abstractions.Components;
using Bakabase.Modules.Workflow.Extensions;
using Bakabase.Service.Components.Subscription.Providers.ExHentai;
using Bakabase.Service.Components.Subscription.Providers.Pixiv;
using Bakabase.Service.Components.Workflow;
using Bakabase.Service.Components.Workflow.Activities.Actions;
using Bakabase.Service.Components.Workflow.Activities.Filters;
using Bakabase.Service.Components.Workflow.Activities.Transforms;
using Bakabase.Service.Components.Workflow.Triggers;
using Bakabase.InsideWorld.Business.Components.Gui;
using Bakabase.Modules.Enhancer.Extensions;
using Bakabase.Modules.Presets.Extensions;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.StandardValue.Extensions;
using Bakabase.Modules.Text.Components;
using Bakabase.Modules.Text.Extensions;
using Bakabase.Modules.Comparison.Extensions;
using Bakabase.Modules.DataCard.Extensions;
using Bakabase.InsideWorld.Business.Components.Resolvers;
using Bakabase.Modules.ThirdParty.Extensions;
using Bakabase.Modules.ThirdParty.Services;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Orm;
using Bootstrap.Components.Orm.Infrastructures;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Service.Extensions
{
    public static class BakabaseBusinessExtensions
    {
        public static IServiceCollection AddInsideWorldBusinesses(this IServiceCollection services)
        {
            services.AddScoped<PasswordService>();
            services.AddScoped<Bakabase.Service.Services.DashboardOverviewService>();

            services.TryAddSingleton<IwFsWatcher>();
            services.AddSingleton<Bakabase.Service.Services.FileSystemEntryGroupingService>();
            services.AddSingleton<Bakabase.Service.Services.ProxyTestService>();

            #region Optimized after V190

            services.AddBakabaseComponents();
            Bakabase.Modules.PluginHost.Extensions.PluginHostServiceCollectionExtensions.AddBakabasePluginHost<BakabaseDbContext>(
                services,
                configureTools: (sp, tools) =>
                {
                    tools.MediaStreamMerger = (videoPath, audioPath, outputPath, ct) =>
                        sp.GetRequiredService<Bakabase.Abstractions.Components.Media.IMediaMerger>()
                            .MuxAsync(new Bakabase.Abstractions.Components.Media.MediaMuxRequest(videoPath, audioPath, outputPath),
                                progress: null, ct);
                    tools.ArchiveExtractor = async (archivePath, destinationDirectory, candidatePasswords, ct) =>
                    {
                        var extractor = sp.GetRequiredService<IArchiveExtractionService>();
                        string? workingPassword = null;
                        if (candidatePasswords is { Count: > 0 })
                        {
                            var candidates = new System.Collections.Generic.List<string?> { null };
                            candidates.AddRange(candidatePasswords);
                            var probe = await extractor.ProbePasswordAsync(archivePath, candidates, null, ct);
                            if (!probe.Succeeded)
                            {
                                throw new System.InvalidOperationException($"Failed to unlock archive '{archivePath}': {probe.Message}");
                            }

                            workingPassword = probe.Password;
                        }

                        Directory.CreateDirectory(destinationDirectory);
                        var res = await extractor.ExtractAsync(
                            new ArchiveExtractionRequest(
                                [archivePath],
                                destinationDirectory,
                                Password: workingPassword,
                                DecompressToNewFolder: false,
                                OverwriteExistingFiles: true),
                            null,
                            ct);
                        if (!res.Succeeded)
                        {
                            throw new System.InvalidOperationException($"Archive extraction failed for '{archivePath}': {res.Message}");
                        }
                    };
                });
            Bakabase.Plugins.Core.CorePluginsServiceCollectionExtensions.AddBakabaseCoreBuiltInPlugins(services);
            Bakabase.Plugins.ThirdParty.ThirdPartyPluginsServiceCollectionExtensions.AddBakabaseThirdPartyInTreePlugins(services);
            services.AddSingleton<Bakabase.InsideWorld.Business.Components.PluginHost.LegacyPlatformHoldingImporter>();
            
            services.AddAI<BakabaseDbContext>();
            services.AddLlmTools(typeof(Bakabase.Service.Components.AI.ResourceTools).Assembly);

            // Bridge AiOptions → AiModuleOptions for the AI module (avoids circular dependency)
            services.Configure<Bakabase.Modules.AI.Models.Domain.AiModuleOptions>(o =>
            {
                // Options will be populated via IOptionsMonitor change tracking below
            });
            services.AddSingleton<Microsoft.Extensions.Options.IConfigureOptions<Bakabase.Modules.AI.Models.Domain.AiModuleOptions>>(sp =>
            {
                var aiOpts = sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<AiOptions>>();
                return new Microsoft.Extensions.Options.ConfigureOptions<Bakabase.Modules.AI.Models.Domain.AiModuleOptions>(o =>
                {
                    var src = aiOpts.Value;
                    o.DefaultProviderConfigId = src.DefaultProviderConfigId;
                    o.DefaultModelId = src.DefaultModelId;
                    o.Quota = src.Quota;
                    o.EnableCache = src.EnableCache;
                    o.DefaultCacheTtlDays = src.DefaultCacheTtlDays;
                    o.AuditLogRequestContent = src.AuditLogRequestContent;
                });
            });
            services.AddAlias<BakabaseDbContext>();
            services.AddProperty<BakabaseDbContext>();
            services.AddEnhancers<BakabaseDbContext>();
            services.AddText<BakabaseDbContext>();
            services.AddStandardValue<TextOps>();
            services.AddReservedProperty();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ResourceDbModel, int>>();
            services.AddScoped<IResourceLegacySearchService, ResourceLegacySearchService>();
            services.AddScoped<IResourceService, ResourceService>();
            services.AddScoped<ReviewedResourceDeletion>();
            services.AddSingleton<Bakabase.Abstractions.Components.ResourceMove.ResourceMoveGuard>();
            services.AddSingleton<Bakabase.InsideWorld.Business.Components.ResourceMove.ResourceMovePanelSettings>();
            services.AddSingleton<Bakabase.Abstractions.Components.ResourceMove.IResourceMovePanelSettings>(sp =>
                sp.GetRequiredService<Bakabase.InsideWorld.Business.Components.ResourceMove.ResourceMovePanelSettings>());
            services
                .AddScoped<IResourceMoveService,
                    Bakabase.InsideWorld.Business.Components.ResourceMove.ResourceMoveService>();
            services.AddScoped<IResourceMoveExecutor, LocalFilesResourceMoveExecutor>();
            services.AddScoped<IResourceSourceMoveHandler, SteamResourceSourceMoveHandler>();
            services.AddScoped<IResourceSourceMoveHandler, PathMarkResourceSourceMoveHandler>();
            services.AddScoped<IResourceSourceMoveHandler, DLsiteResourceSourceMoveHandler>();
            services.AddScoped<IResourceSourceMoveHandler, ExHentaiResourceSourceMoveHandler>();
            services.AddScoped<IResourceSourceMoveHandler>(_ => new LocalContentResourceSourceMoveHandler(ResourceSource.Aigc));
            services.AddScoped<IResourceSourceMoveHandler>(_ => new LocalContentResourceSourceMoveHandler(ResourceSource.Pixiv));
            services.AddSingleton<IPropertyValueScopeResolver, PropertyValueScopeResolver>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int>>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, PlayHistoryDbModel, int>>();
            services.AddScoped<IPlayHistoryService, PlayHistoryService>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ResourceConsumptionProgressDbModel, int>>();
            services.AddScoped<IResourceConsumptionProgressService, ResourceConsumptionProgressService>();
            services.AddScoped<Bakabase.Service.Components.Playback.ResourceMediaManifestService>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, PropertyValueScopePreferenceDbModel, int>>();
            services.AddScoped<IPropertyValueScopePreferenceService, PropertyValueScopePreferenceService>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ThirdPartyContentTrackerDbModel, int>>();
            services.AddScoped<IThirdPartyContentTrackerService, ThirdPartyContentTrackerService>();

            // todo: this can be moved into abstraction layer.
            services.AddSingleton<Abstractions.Components.Cover.ICoverDiscoverer, CoverDiscoverer>();


            services.AddSingleton<IThirdPartyStatisticsNotificationService, ThirdPartyStatisticsNotificationService>();
            services
                .AddThirdParty<BilibiliOptions, BangumiOptions, DLsiteOptions, ExHentaiOptions, PixivOptions,
                    SoulPlusOptions, TmdbOptions>();
            // Replace the fallback resolver registered by AddThirdParty with one backed by
            // AvSourceOptions so user configuration in third-party-av-sources.json takes effect.
            services.Replace(ServiceDescriptor.Singleton<Bakabase.Modules.ThirdParty.ThirdParties.Av.IAvSourceOptionsProvider,
                Bakabase.InsideWorld.Business.Components.Configurations.AvSourceOptionsProvider>());

            services.AddDownloaders();
            services.TryAddSingleton<Bakabase.Abstractions.Components.Media.IMediaMerger,
                Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg.FfMpegMediaMerger>();
            services.AddResourceResolvers();
            services.AddCoverProviders();
            services.AddPlayableItemProviders();
            services.AddMetadataProviders();
            services.AddScoped<ICoverProviderService, Bakabase.InsideWorld.Business.Components.Providers.Cover.CoverProviderService>();
            services.AddScoped<IPlayableItemProviderService, Bakabase.InsideWorld.Business.Components.Providers.PlayableItem.PlayableItemProviderService>();

            services.AddBulkModification<BakabaseDbContext>();
            services.AddComparison<BakabaseDbContext>();
            services.AddDataCard<BakabaseDbContext>();
            services.AddHealthScore<BakabaseDbContext>();
            services.AddPreference<BakabaseDbContext>();
            services.AddNotification<BakabaseDbContext>();
            services.AddSingleton<INotificationPusher, NotificationPusher>();
            services.AddSubscription<BakabaseDbContext>();
            services.AddSingleton<ISubscriptionProvider, ExHentaiSearchProvider>();
            services.AddSingleton<ISubscriptionProvider, ExHentaiGalleryProvider>();
            services.AddSingleton<ISubscriptionProvider, PixivFollowLatestProvider>();
            // The platforms the user already holds things on. Each wraps the service that
            // already knows how to talk to it rather than reimplementing any of it, and each is
            // keyed so asking for one does not build the other two.
            services.AddKeyedScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnector,
                Components.Acquisition.Connectors.DLsiteConnector>(Bakabase.Abstractions.Models.Domain.Constants.ResourceSource.DLsite);
            services.AddKeyedScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnector,
                Components.Acquisition.Connectors.SteamConnector>(Bakabase.Abstractions.Models.Domain.Constants.ResourceSource.Steam);
            services.AddSingleton<Components.Acquisition.Connectors.IPlatformClientLauncher,
                Components.Acquisition.Connectors.PlatformClientLauncher>();
            services.AddKeyedScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnector,
                Components.Acquisition.Connectors.ExHentaiConnector>(Bakabase.Abstractions.Models.Domain.Constants.ResourceSource.ExHentai);
            services.AddScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnectorRegistry,
                Components.Acquisition.Connectors.PlatformConnectorRegistry>();

            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.SoulPlus.SoulPlusSearchProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.DLsite.DLsiteCircleProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Bangumi.BangumiSubjectRelationsProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Vndb.VndbSeriesProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Vndb.VndbDeveloperProvider>();
            // What the user already holds, as sources. They take no configuration: the account
            // lives in each platform's own settings.
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Platform.DLsitePurchasesProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Platform.SteamOwnedGamesProvider>();
            services.AddSingleton<ISubscriptionProvider,
                Components.Subscription.Providers.Platform.ExHentaiFavoritesProvider>();
            // Shared transfer services are also used by dependency installers and other modules.
            // Keep the existing cache location so metadata from earlier runs remains reusable.
            services.AddDownloader(sp => AppDataStorage.TorrentCache.GetPath(sp.GetRequiredService<AppService>().AppDataDirectory));
            services.AddSingleton<Bakabase.Modules.Downloader.Abstractions.ITorrentNetworkOptionsProvider,
                Components.Downloader.BtNetworkOptionsProvider>();
            services.AddSingleton<Components.Downloader.BtDownloadStartupPolicy>();
            services.AddSingleton<Bakabase.Modules.Bittorrent.Abstractions.IBtDownloadManager>(sp =>
                new Bakabase.Modules.Bittorrent.Components.BtDownloadManager(
                    sp.GetRequiredService<Bakabase.Modules.Downloader.Abstractions.ITorrentDownloader>(),
                    () => AppDataStorage.TorrentDownloads.GetPath(sp.GetRequiredService<AppService>().AppDataDirectory),
                    () => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<Bakabase.InsideWorld.Models.Configs.NetworkOptions>>().Value.BtMaxConcurrentDownloads,
                    () => sp.GetRequiredService<Bakabase.Abstractions.Components.Tasks.BTaskManager>().IsShuttingDown,
                    () => sp.GetRequiredService<AppService>().AppDataDirectory,
                    (job, ct) => sp.GetRequiredService<Components.Downloader.BtDownloadStartupPolicy>().CanResumeAsync(job, ct),
                    storageWrites: sp.GetRequiredService<Bakabase.Abstractions.Components.FileSystem.IStorageWriteGuard>(),
                    fileIo: sp.GetRequiredService<Bakabase.Abstractions.Components.FileSystem.IFileIoObservationProvider>()));
            services.AddHostedService<Components.Downloader.BtDownloadLifetime>();
            services.AddSingleton<Components.Downloader.HttpDownloadStartupPolicy>();
            services.AddSingleton<Bakabase.Modules.HttpDownloads.Abstractions.IHttpDownloadManager>(sp =>
                new Bakabase.Modules.HttpDownloads.Components.HttpDownloadManager(
                    sp.GetRequiredService<Bakabase.Modules.Downloader.Abstractions.IHttpDownloader>(),
                    () => AppDataStorage.HttpDownloads.GetPath(sp.GetRequiredService<AppService>().AppDataDirectory),
                    appDataDirectory: () => sp.GetRequiredService<AppService>().AppDataDirectory,
                    canResumeOnStartup: (job, ct) => sp.GetRequiredService<Components.Downloader.HttpDownloadStartupPolicy>()
                        .CanResumeAsync(job, ct),
                    storageWrites: sp.GetRequiredService<Bakabase.Abstractions.Components.FileSystem.IStorageWriteGuard>(),
                    fileIo: sp.GetRequiredService<Bakabase.Abstractions.Components.FileSystem.IFileIoObservationProvider>()));
            services.AddHostedService<Components.Downloader.HttpDownloadLifetime>();
            services.AddScoped<Components.Downloader.DownloadTaskRegistry>();
            services.AddScoped<Bakabase.Modules.Downloader.Abstractions.IDownloadTaskRegistry>(sp =>
                sp.GetRequiredService<Components.Downloader.DownloadTaskRegistry>());
            services.AddMemoryCache();
            services.AddScoped<Components.Downloader.DownloadCenterExistingFiles>();
            services.AddScoped<Components.Downloader.DownloadCenterService>();
            Components.CloudDownloads.CloudDownloadRegistration.AddCloudDownloads(services);
            services.AddWorkflow<BakabaseDbContext>();
            services.AddAcquisition<BakabaseDbContext>();
            services.AddSingleton(sp => new ResourceNamingPlanStore(
                AppDataStorage.Acquisition.GetPath(sp.GetRequiredService<AppService>().AppDataDirectory, "resource-naming")));
            services.AddScoped<ResourceNamingService>();
            services.AddScoped<IResourceNamingLibrary, Components.ResourceNaming.ResourceNamingLibrary>();
            services.AddSingleton<Components.ResourceNaming.AnimeTitleCatalog>();
            services.AddScoped<IResourceNamingProvider, Components.ResourceNaming.AnimeNamingProvider>();
            Components.Acquisition.Planning.AcquisitionPlanRegistration.AddAcquisitionPlanning(services);
            services.AddCollections<BakabaseDbContext>();
            // The app-layer subclass supplies the two things the module deliberately does not know:
            // how to run a resource search, and what is currently being acquired.
            services.AddScoped<ICollectionService, Components.Collections.BakabaseCollectionService>();
            services.AddScoped<Bakabase.Abstractions.Services.ICollectionNameProvider,
                Components.Collections.CollectionNameProvider>();
            // Acquisition steps. Each registers its workflow activity alongside itself, so a step
            // added here becomes something a recipe can name.
            services.AddAcquisitionStep<Bakabase.Modules.Acquisition.Components.Steps.SelectLinkStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.ResolveSharedContentStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchHttpStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.WaitForInboxStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchMagnetStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchTorrentStep>();
            services.AddSingleton<Components.Acquisition.Downloads.IAcquisitionTorrentMetadataStore,
                Components.Acquisition.Downloads.AcquisitionTorrentMetadataStore>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchFromPlatformStep>();
            services.AddScoped<Components.Acquisition.Downloads.IExHentaiAcquisitionQueue,
                Components.Acquisition.Downloads.ExHentaiAcquisitionQueue>();
            services.AddScoped<Components.Acquisition.Downloads.ExHentaiAcquisitionService>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchExHentaiStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.FetchResultTorrentStep>();
            Components.Downloader.DownloadResultWorkflow.AddDownloadResultWorkflows(services);
            services.AddScoped<Components.Acquisition.SharedListImportService>();
            services.AddScoped<Components.Acquisition.PostParserAcquisitionService>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.UnpackStep>();
            services.AddSingleton<Components.FileProcessing.FileProcessingPlanExecutor>();
            services.AddScoped<Components.FileProcessing.AdaptiveFileProcessingAssessmentService>();
            services.AddScoped<Components.FileProcessing.AssessmentCallSnapshotStore>();
            services.AddSingleton<IWorkflowTrigger, Components.FileProcessing.FileProcessingPlanTrigger>();
            services.AddScoped<Components.FileProcessing.FileProcessingWorkflowSeeder>();
            services.AddAcquisitionStep<Bakabase.Modules.Acquisition.Components.Steps.PickLocalDirectoryStep>();
            services.AddAcquisitionStep<Bakabase.Modules.Acquisition.Components.Steps.PlaceStep>();
            services.AddAcquisitionStep<Components.Acquisition.Steps.MaterializeStep>();
            services.AddScoped<Components.Acquisition.AcquisitionInboxService>();
            services.AddScoped<Components.Acquisition.AcquisitionSetupService>();
            services.AddScoped<Components.Acquisition.AcquisitionCandidateService>();
            services.AddHostedService<Components.Acquisition.AcquisitionInboxWatcher>();

            // "I am missing this" — creating resources for things the user does not have yet.
            services.AddScoped<IPlaceholderResourceService, PlaceholderResourceService>();
            services.AddScoped<IExternalIdentityLookup, DLsiteIdentityLookup>();
            services.AddScoped<IExternalIdentityLookup, SteamIdentityLookup>();
            services.AddScoped<IExternalIdentityLookup, BangumiIdentityLookup>();
            services.AddScoped<IExternalIdentityLookup, VndbIdentityLookup>();
            services.AddScoped<IExternalIdentityLookup, ExHentaiIdentityLookup>();
            services.AddScoped<ISharedUrlTitleResolver, SharedUrlTitleResolver>();

            // "…or is this the one I already have?" — the pairs a person still has to decide.
            services
                .AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ResourceMatchSuggestionDbModel, int>>();
            services.AddScoped<IResourceMatchSuggestionService, ResourceMatchSuggestionService>();

            services.AddSingleton<IWorkflowTrigger, SubscriptionUpdatedTrigger>();
            services.AddSingleton<IWorkflowTrigger, DownloaderCompletedTrigger>();
            services.AddSingleton<IWorkflowTrigger, ResourceMaterializedTrigger>();
            // Item type descriptors — give the editor type info to render and the AI
            // transform shape info for prompts.
            services.AddSingleton<IWorkflowItemTypeDescriptor, SubscriptionAnyItemTypeDescriptor>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, PixivIllustItemTypeDescriptor>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, ExHentaiGalleryItemTypeDescriptor>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, SearchQueryItemTypeDescriptor>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, DownloaderCompletedItemTypeDescriptor>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, ResourceItemTypeDescriptor>();
            // Activities.
            services.AddSingleton<IWorkflowActivity, SubscriptionItemTitleContainsActivity>();
            services.AddSingleton<IWorkflowActivity, AiTransformActivity>();
            services.AddSingleton<IWorkflowActivity, ExHentaiQueryToGalleryActivity>();
            services.AddSingleton<IWorkflowActivity, ExHentaiEnqueueDownloadActivity>();
            services.AddSingleton<IWorkflowActivity, DownloaderEnqueueActivity>();
            services.AddSingleton<IWorkflowActivity, CreateNotificationActivity>();
            services.AddSingleton<IWorkflowActivity, ResourceSetPropertyValueActivity>();
            services.AddSingleton<IWorkflowActivity, EnhancerEnhanceActivity>();
            services.AddSingleton<IWorkflowActivity, PathMarkEnqueueSyncActivity>();
            // File-cleaning vertical (fs domain).
            services.AddSingleton<IWorkflowTrigger, FsManualScanTrigger>();
            services.AddSingleton<IWorkflowItemTypeDescriptor, Components.Workflow.Fs.FsEntryItemTypeDescriptor>();
            services.AddSingleton<IWorkflowActivity, FsFileNameOpActivity>();
            services.AddSingleton<IWorkflowActivity, FsSaveNameActivity>();
            services.AddScoped<IFileRenameEntryService, FileRenameEntryService>();
            // Text family (E3): contract-accepting transforms over any ITextWorkpiece item.
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.Text.TextRemoveWrappedActivity>();
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.Text.TextRemoveTextsActivity>();
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.Text.TextTrimActivity>();
            // Variables + expansion (E4 + E2): capture/template over the bag, fs descent.
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.Text.TextCaptureActivity>();
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.Text.TextTemplateActivity>();
            services.AddSingleton<IWorkflowActivity, Components.Workflow.Activities.Transforms.FsExpandChildrenActivity>();
            // Automation (E6): scheduled scan + directory watch.
            services.AddSingleton<IWorkflowTrigger, FsScheduledScanTrigger>();
            services.AddSingleton<IWorkflowTrigger, FsWatchTrigger>();
            services.AddHostedService<Components.Workflow.WorkflowFsWatchService>();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ExtensionGroupDbModel, int>>();
            services.AddScoped<IExtensionGroupService, ExtensionGroupService>();

            services.AddDataSync();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, SteamAppDbModel, int>>();
            services.AddScoped<ISteamAppService, SteamAppService>();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, DLsiteWorkDbModel, int>>();
            services.AddScoped<DLsiteArchiveExtractor>();
            services.AddScoped<IDLsiteWorkService, DLsiteWorkService>();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, ExHentaiGalleryDbModel, int>>();
            services.AddScoped<IExHentaiGalleryService, ExHentaiGalleryService>();

            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, SourceMetadataMappingDbModel, int>>();
            services.AddScoped<ISourceMetadataSyncService, SourceMetadataSyncService<BakabaseDbContext>>();

            services.AddSingleton<ISystemPlayer, SelfPlayer>();
            services.AddSingleton<Bakabase.Abstractions.Components.ISystemPlayer>(sp =>
                sp.GetRequiredService<ISystemPlayer>());

            services.AddPostParser<BakabaseDbContext>();
            services.AddSingleton<TampermonkeyService>();

            services.AddPresets();

            services.AddFileNameModifier();

            services.AddPlayList();
            services.AddScoped<CollectionMemoService>();

            services.AddPlayerModule();
            services.AddScoped<Bakabase.Modules.Player.Abstractions.Components.IBatchPlayPlaylistSource,
                Bakabase.Service.Services.PlaylistBatchPlaySource>();
            // Temp playlists must live under AppData (appdata-paths rule), but the
            // module cannot reference Infrastructures — bridge it here. AppService
            // is resolved lazily so test hosts without it still work.
            services.AddSingleton<Microsoft.Extensions.Options.IConfigureOptions<
                Bakabase.Modules.Player.Abstractions.Models.Domain.PlayerModuleOptions>>(sp =>
                new Microsoft.Extensions.Options.ConfigureOptions<
                    Bakabase.Modules.Player.Abstractions.Models.Domain.PlayerModuleOptions>(o =>
                {
                    var appService = sp.GetService<Bakabase.Infrastructures.Components.App.AppService>();
                    if (appService != null)
                    {
                        o.TempPlaylistDirectory = appService.RequestAppDataDirectory(AppDataStorage.Temporary.RelativePath, "playlists");
                        o.DevicePlaybackPreferencesFile = () => Path.Combine(
                            appService.RequestAppDataDirectory(AppDataStorage.Configuration.RelativePath),
                            Bakabase.Modules.Player.Services.DevicePlaybackPreferencesStore.FileName);
                    }
                }));

            services.AddBakaTracing();

            // ResourceProfile index service (singleton for in-memory caching)
            services.AddSingleton<ResourceProfileIndexService>();
            services.AddSingleton<IResourceProfileIndexService>(sp => sp.GetRequiredService<ResourceProfileIndexService>());

            // Resource data change event hub (singleton for event pub/sub)
            services.AddSingleton<ResourceDataChangeEventHub>();
            services.AddSingleton<IResourceDataChangeEvent>(sp => sp.GetRequiredService<ResourceDataChangeEventHub>());
            // A collection's rule can only give a different answer because a resource changed, so
            // that is exactly when the cached answer stops being usable.
            services.AddSingleton<Components.Collections.CollectionRuleIndex>();
            services.AddSingleton<Components.Collections.CollectionRuleIndexInvalidator>();
            services.AddSingleton<IResourceDataChangeEventPublisher>(sp => sp.GetRequiredService<ResourceDataChangeEventHub>());

            // Resource search index service (singleton for in-memory caching)
            // Note: Index is built via BTask "SearchIndex" task, not IHostedService
            // Note: Depends on IResourceDataChangeEvent for event-driven index updates
            services.AddSingleton<ResourceSearchIndexService>();
            services.AddSingleton<IResourceSearchIndexService>(sp => sp.GetRequiredService<ResourceSearchIndexService>());
            services.AddSingleton<IResourceSearchIndexExportService>(sp => sp.GetRequiredService<ResourceSearchIndexService>());

            // Temporary: Resource index notification service (notifies frontend about index updates)
            // TODO: Remove when no longer needed
            services.AddHostedService<ResourceIndexNotificationService>();

            // Resource cover cache invalidation service (invalidates cover cache when covers change)
            services.AddHostedService<ResourceCoverCacheInvalidationService>();

            // Bridges resource-data-change events to the web UI over SignalR so the
            // resource list can reload affected cards (e.g. after a cache refresh).
            services.AddHostedService<ResourceChangePushService>();

            #endregion
            
            return services;
        }
    }
}
