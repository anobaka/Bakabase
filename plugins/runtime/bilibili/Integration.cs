using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.ThirdParty.ThirdParties.Bilibili;
using Bakabase.Modules.ThirdParty.ThirdParties.Bilibili.Download;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.bilibili;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddKeyedSingleton<PackageAccount>("bakabase.bilibili", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<BilibiliOptions>>().Value.Cookie));
        services.TryAddSingleton<BilibiliCookieValidator>();
        services.TryAddSingleton<BilibiliCookieCaptureFlow>();
        services.AddBakabaseHttpClient<BilibiliHttpMessageHandler<BilibiliOptions>>(InternalOptions.HttpClientNames.Bilibili);
        services.TryAddSingleton<BilibiliClient>();
        services.AddBilibiliCdn<BilibiliOptions>();
        services.TryAddSingleton<BilibiliVideoDownloadService>();
    }
}
