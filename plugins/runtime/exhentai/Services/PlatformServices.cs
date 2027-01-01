using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.Service.Components.Tasks;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Integrations.exhentai;

public static class PlatformServices
{
    public static void Register(IServiceCollection services)
    {
        services.AddScoped<IResourceResolver, ExHentaiResolver>();
        services.AddScoped<ICoverProvider, ExHentaiCoverProvider>();
        services.AddScoped<IMetadataProvider, ExHentaiMetadataProvider>();
        services.AddSingleton<IPredefinedBTaskBuilder, SyncExHentaiTask>();
    }
}
