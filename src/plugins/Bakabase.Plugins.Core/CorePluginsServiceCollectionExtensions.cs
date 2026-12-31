using Bakabase.Modules.PluginHost.Extensions;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.Core;

public static class CorePluginsServiceCollectionExtensions
{
    public static IServiceCollection AddBakabaseCoreBuiltInPlugins(this IServiceCollection services)
    {
        services.AddBakabaseBuiltInPlugin(SteamPlugin.CreateManifest(), sp => new SteamPlugin(sp));
        services.AddBakabaseBuiltInPlugin(TmdbPlugin.CreateManifest(), sp => new TmdbPlugin(sp));
        return services;
    }
}
