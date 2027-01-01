using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.ThirdParty.ThirdParties.Fanbox;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.fanbox;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddKeyedSingleton<PackageAccount>("bakabase.fanbox", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<FanboxOptions>>().Value.Cookie));
        services.TryAddSingleton<FanboxCookieValidator>();
        services.TryAddSingleton<FanboxCookieCaptureFlow>();
    }
}
