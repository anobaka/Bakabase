using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.Modules.Acquisition.Extensions;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.Modules.Workflow.Abstractions.Components;
using Bakabase.Service.Components.Acquisition.Planning;
using Bakabase.Service.Components.IdentityLookups;
using Bakabase.Service.Components.Subscription.Providers.ExHentai;
using Bakabase.Service.Components.Workflow.Activities.Actions;
using Bakabase.Service.Components.Workflow.Activities.Transforms;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.exhentai;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddSingleton<Bakabase.Service.Components.DownloadIntents.ISiteDownloadMethod, GalleryDownloadMethod>();
        services.AddSingleton<Bakabase.Modules.Workflow.Abstractions.Components.IWorkflowItemTypeDescriptor, Bakabase.Service.Components.Workflow.ExHentaiGalleryItemTypeDescriptor>();
        services.AddKeyedSingleton<PackageAccount>("bakabase.exhentai", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<ExHentaiOptions>>().Value.Cookie));
        services.AddKeyedScoped<IPackagePlatform, Platform>("bakabase.exhentai");
        services.TryAddSingleton<ExHentaiCookieValidator>();
        services.TryAddSingleton<ExHentaiCookieCaptureFlow>();
        services.AddBakabaseHttpClient<ExHentaiHttpMessageHandler<ExHentaiOptions>>(InternalOptions.HttpClientNames.ExHentai);
        services.TryAddSingleton<ExHentaiClient>();
        services.AddHttpClient(InternalOptions.HttpClientNames.ExHentai).RemoveAllLoggers();
        services.AddScoped<Bakabase.Modules.Enhancer.Abstractions.Components.IEnhancer, Bakabase.Modules.Enhancer.Components.Enhancers.ExHentai.ExHentaiEnhancer>();
        services.AddScoped<Bakabase.Service.Components.Acquisition.Downloads.ExHentaiAcquisitionService>();
        services.AddScoped<Bakabase.Service.Components.Acquisition.Downloads.IPlatformDownloadTracker>(sp =>
            sp.GetRequiredService<Bakabase.Service.Components.Acquisition.Downloads.ExHentaiAcquisitionService>());
        services.AddAcquisitionStep<Bakabase.Service.Components.Acquisition.Steps.FetchExHentaiStep>();
        services.AddScoped<IAcquisitionPlanBuilder, ExHentaiAcquisitionPlanBuilder>();
        services.AddSingleton<ISubscriptionProvider, ExHentaiSearchProvider>();
        services.AddSingleton<ISubscriptionProvider, ExHentaiGalleryProvider>();
        services.AddKeyedScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnector,
                Bakabase.Service.Components.Acquisition.Connectors.ExHentaiConnector>(Bakabase.Abstractions.Models.Domain.Constants.ResourceSource.ExHentai);
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.Platform.ExHentaiFavoritesProvider>();
        services.AddScoped<Bakabase.Service.Components.Acquisition.Downloads.IExHentaiAcquisitionQueue,
                Bakabase.Service.Components.Acquisition.Downloads.ExHentaiAcquisitionQueue>();
        services.AddScoped<IExternalIdentityLookup, ExHentaiIdentityLookup>();
        services.AddSingleton<IWorkflowActivity, ExHentaiQueryToGalleryActivity>();
        services.AddSingleton<IWorkflowActivity, ExHentaiEnqueueDownloadActivity>();
        services.AddScoped<IExHentaiGalleryService, ExHentaiGalleryService>();
    }
}
