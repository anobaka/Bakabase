using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.Bangumi;
using Bakabase.Service.Components.IdentityLookups;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.bangumi;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddKeyedSingleton<PackageAccount>("bakabase.bangumi", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<BangumiOptions>>().Value.Cookie));
        services.TryAddSingleton<BangumiCookieValidator>();
        services.TryAddSingleton<BangumiCookieCaptureFlow>();
        services.AddBakabaseHttpClient<BangumiHttpMessageHandler<BangumiOptions>>(InternalOptions.HttpClientNames.Bangumi);
        services.TryAddSingleton<BangumiClient>();
        services.AddSingleton<Bakabase.Service.Components.ResourceNaming.IAnimeCatalogLink, CatalogLink>();
        services.AddScoped<Bakabase.Modules.Enhancer.Abstractions.Components.IEnhancer, Bakabase.Modules.Enhancer.Components.Enhancers.Bangumi.BangumiEnhancer>();
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.Bangumi.BangumiSubjectRelationsProvider>();
        services.AddScoped<IExternalIdentityLookup, BangumiIdentityLookup>();
    }
}

internal sealed class CatalogLink : Bakabase.Service.Components.ResourceNaming.IAnimeCatalogLink
{
    public string? Resolve(ILookup<string?, string> ids) =>
        ids["bangumi"].FirstOrDefault() is { } id ? $"https://bgm.tv/subject/{id}" : null;
}
