using Bakabase.Infrastructures.Components.App;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Registry;
using Bakabase.Modules.PluginHost.Services;
using Bakabase.Modules.PluginHost.Storage;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Modules.PluginHost.Extensions;

public static class PluginHostServiceCollectionExtensions
{
    public static IServiceCollection AddBakabasePluginHost<TDbContext>(
        this IServiceCollection services,
        Func<IServiceProvider, string>? appDataDirectoryResolver = null)
        where TDbContext : DbContext
    {
        services.TryAddSingleton(sp =>
        {
            var appDataDir = appDataDirectoryResolver != null
                ? appDataDirectoryResolver(sp)
                : sp.GetRequiredService<AppService>().AppDataDirectory;
            return new PluginDirectoryLayout(appDataDir);
        });

        services.TryAddSingleton<IProviderSlotRegistry>(sp =>
            new ProviderSlotRegistry<TDbContext>(sp.GetRequiredService<IServiceScopeFactory>()));
        services.TryAddSingleton<PluginHostService>();
        services.TryAddSingleton<IPluginHostService>(sp => sp.GetRequiredService<PluginHostService>());
        services.AddHostedService(sp => sp.GetRequiredService<PluginHostService>());
        return services;
    }
}
