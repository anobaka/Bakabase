using Bakabase.Infrastructures.Components.App;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Registry;
using Bakabase.Modules.PluginHost.Services;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Modules.PluginHost.Extensions;

public static class PluginHostServiceCollectionExtensions
{
    public static IServiceCollection AddBakabasePluginHost<TDbContext>(
        this IServiceCollection services,
        Func<IServiceProvider, string>? appDataDirectoryResolver = null,
        Action<IServiceProvider, PluginHostToolsOptions>? configureTools = null)
        where TDbContext : DbContext
    {
        services.TryAddSingleton(sp =>
        {
            var appDataDir = appDataDirectoryResolver != null
                ? appDataDirectoryResolver(sp)
                : sp.GetRequiredService<AppService>().AppDataDirectory;
            return new PluginDirectoryLayout(appDataDir);
        });

        services.TryAddSingleton(sp =>
        {
            var opts = new PluginHostToolsOptions
            {
                FindAccount = id => sp.GetKeyedService<PackageAccount>(id)
            };
            configureTools?.Invoke(sp, opts);
            return opts;
        });

        services.TryAddSingleton<IProviderSlotRegistry>(sp =>
            new ProviderSlotRegistry<TDbContext>(sp.GetRequiredService<IServiceScopeFactory>()));
        services.TryAddSingleton<PluginHostService>();
        services.TryAddSingleton<IPluginHostService>(sp => sp.GetRequiredService<PluginHostService>());
        services.TryAddSingleton<IPlatformHoldingService>(sp =>
            new PlatformHoldingService<TDbContext>(
                sp.GetRequiredService<IServiceScopeFactory>(),
                sp.GetRequiredService<IProviderSlotRegistry>(),
                sp.GetRequiredService<IPluginHostService>()));
        services.AddHostedService(sp => sp.GetRequiredService<PluginHostService>());
        return services;
    }

    public static IServiceCollection AddBakabaseBuiltInPlugin(
        this IServiceCollection services,
        PluginManifest manifest,
        Func<IServiceProvider, IBakabasePlugin> factory)
    {
        ArgumentNullException.ThrowIfNull(manifest);
        ArgumentNullException.ThrowIfNull(factory);
        services.AddSingleton(new BuiltInPluginDescriptor(manifest, factory));
        return services;
    }

    public static IServiceCollection AddBakabaseBuiltInPlugin<TPlugin>(
        this IServiceCollection services,
        PluginManifest manifest)
        where TPlugin : class, IBakabasePlugin
    {
        ArgumentNullException.ThrowIfNull(manifest);
        services.TryAddSingleton<TPlugin>();
        services.AddSingleton(new BuiltInPluginDescriptor(manifest, sp => sp.GetRequiredService<TPlugin>()));
        return services;
    }
}
