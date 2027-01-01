using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;
using Bakabase.Modules.PostParser.Services;
using Bakabase.Service.Components.Acquisition.Steps;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain.Constants;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.ThirdParty.ThirdParties.SoulPlus;
using Bootstrap.Components.Configuration.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.soulplus;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.AddKeyedSingleton<PackageAccount>("bakabase.soulplus", (sp, _) =>
            new PackageAccount(() => sp.GetRequiredService<Bootstrap.Components.Configuration.Abstractions.IBOptions<SoulPlusOptions>>().Value.Cookie));
        services.AddKeyedTransient<SharedContentPurchaseLimits>(nameof(PostParserSource.SoulPlus), (sp, _) =>
        {
            var options = sp.GetRequiredService<IBOptions<SoulPlusOptions>>().Value;
            return new(options.AutoBuyThreshold, options.MinimumRemainingCoins);
        });
        SharedContentPurchasePricing.Register(new SoulPlusPurchasePricing());
        services.TryAddSingleton<SoulPlusCookieValidator>();
        services.TryAddSingleton<SoulPlusCookieCaptureFlow>();
        services.AddBakabaseHttpClient<SoulPlusHttpMessageHandler<SoulPlusOptions>>(InternalOptions.HttpClientNames.SoulPlus);
        services.TryAddSingleton<SoulPlusClient>();
        services.AddSingleton<IBOptions<ISoulPlusOptions>>(sp => sp.GetRequiredService<IBOptions<SoulPlusOptions>>());
        services.TryAddSingleton<SoulPlusRequestGate>();
        services.AddScoped<IPostAnalysisPromptContributor, SoulPlusPostAnalysisPromptContributor>();
        services.AddScoped<IPostContentDecisionValidator, SoulPlusPostAnalysisPromptContributor>();
        services.AddScoped<IPostContentEvidenceCanonicalizer, SoulPlusPostEvidenceCanonicalizer>();
        services.AddSingleton<ISubscriptionProvider,
                Bakabase.Service.Components.Subscription.Providers.SoulPlus.SoulPlusSearchProvider>();
    }
}
