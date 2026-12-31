using Bakabase.Modules.PluginHost.Extensions;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Plugins.ThirdParty;

public static class ThirdPartyPluginsServiceCollectionExtensions
{
    public static IServiceCollection AddBakabaseThirdPartyInTreePlugins(this IServiceCollection services)
    {
        services.AddBakabaseBuiltInPlugin(BangumiPlugin.CreateManifest(), sp => new BangumiPlugin(sp));
        services.AddBakabaseBuiltInPlugin(VndbPlugin.CreateManifest(), sp => new VndbPlugin(sp));
        services.AddBakabaseBuiltInPlugin(BilibiliPlugin.CreateManifest(), sp => new BilibiliPlugin(sp));
        services.AddBakabaseBuiltInPlugin(PixivPlugin.CreateManifest(), sp => new PixivPlugin(sp));
        services.AddBakabaseBuiltInPlugin(DLsitePlugin.CreateManifest(), sp => new DLsitePlugin(sp));
        services.AddBakabaseBuiltInPlugin(ExHentaiPlugin.CreateManifest(), sp => new ExHentaiPlugin(sp));
        services.AddBakabaseBuiltInPlugin(SoulPlusPlugin.CreateManifest(), sp => new SoulPlusPlugin(sp));
        services.AddBakabaseBuiltInPlugin(AvPlugin.CreateManifest(), sp => new AvPlugin(sp));

        foreach (var (manifest, factory) in new[]
                 {
                     CreatorPlatformPlugin.CreateFanbox(),
                     CreatorPlatformPlugin.CreateFantia(),
                     CreatorPlatformPlugin.CreateCien(),
                     CreatorPlatformPlugin.CreatePatreon()
                 })
        {
            services.AddBakabaseBuiltInPlugin(manifest, factory);
        }

        return services;
    }
}
