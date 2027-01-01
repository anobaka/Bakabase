using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Service.Components.IdentityLookups;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.dlsite;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddKeyedSingleton<PackageAccount>("bakabase.dlsite", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<DLsiteOptions>>().Value.Cookie));
        services.AddKeyedScoped<IPackagePlatform, Platform>("bakabase.dlsite");
        services.TryAddSingleton<DLsiteCookieValidator>();
        services.TryAddSingleton<DLsiteCookieCaptureFlow>();
        services.AddBakabaseHttpClient<DLsiteHttpMessageHandler<DLsiteOptions>>(InternalOptions.HttpClientNames.DLsite);
        services.TryAddSingleton<DLsiteClient>();
        services.AddScoped<Bakabase.Modules.Enhancer.Abstractions.Components.IEnhancer, Bakabase.Modules.Enhancer.Components.Enhancers.DLsite.DLsiteEnhancer>();
        services.AddKeyedScoped<Bakabase.Abstractions.Components.Platform.IPlatformConnector,
                Bakabase.Service.Components.Acquisition.Connectors.DLsiteConnector>(Bakabase.Abstractions.Models.Domain.Constants.ResourceSource.DLsite);
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.DLsite.DLsiteCircleProvider>();
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.Platform.DLsitePurchasesProvider>();
        services.AddScoped<IExternalIdentityLookup, DLsiteIdentityLookup>();
        services.AddScoped<DLsiteArchiveExtractor>();
        services.AddScoped<IDLsiteWorkService, DLsiteWorkService>();
    }
}
