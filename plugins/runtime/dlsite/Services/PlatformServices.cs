using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Service.Components.Tasks;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Integrations.dlsite;

public static class PlatformServices
{
    public static void Register(IServiceCollection services)
    {
        services.AddScoped<IResourceResolver, DLsiteResolver>();
        services.AddScoped<ICoverProvider, DLsiteCoverProvider>();
        services.AddScoped<IMetadataProvider, DLsiteMetadataProvider>();
        services.AddSingleton<IPredefinedBTaskBuilder, SyncDLsiteTask>();
    }
}
