using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.Vndb;
using Bakabase.Service.Components.IdentityLookups;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.vndb;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.TryAddSingleton<VndbClient>();
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.Vndb.VndbSeriesProvider>();
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.Vndb.VndbDeveloperProvider>();
        services.AddScoped<IExternalIdentityLookup, VndbIdentityLookup>();
    }
}
