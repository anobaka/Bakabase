using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.Pixiv;
using Bakabase.Service.Components.Subscription.Providers.Pixiv;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.pixiv;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddSingleton<Bakabase.Modules.Workflow.Abstractions.Components.IWorkflowItemTypeDescriptor, Bakabase.Service.Components.Workflow.PixivIllustItemTypeDescriptor>();
        services.AddKeyedSingleton<PackageAccount>("bakabase.pixiv", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<PixivOptions>>().Value.Cookie));
        services.TryAddSingleton<PixivCookieValidator>();
        services.TryAddSingleton<PixivCookieCaptureFlow>();
        services.AddBakabaseHttpClient<PixivHttpMessageHandler<PixivOptions>>(InternalOptions.HttpClientNames.Pixiv);
        services.TryAddSingleton<PixivClient>();
        services.AddSingleton<ISubscriptionProvider, PixivFollowLatestProvider>();
    }
}
