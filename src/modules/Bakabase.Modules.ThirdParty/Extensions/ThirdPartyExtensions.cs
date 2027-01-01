using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Network;
using Bakabase.Abstractions.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.Abstractions.Logging;
using Bakabase.Infrastructures.Components.App;
using Microsoft.Extensions.Logging;
using Bakabase.Modules.ThirdParty.Components.Http;
using Bakabase.Modules.ThirdParty.Components.Localization;
using Bakabase.Modules.ThirdParty.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.Steam;
using Bakabase.Modules.ThirdParty.ThirdParties.Tmdb;
using Bootstrap.Components.Configuration.Abstractions;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;

using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;

namespace Bakabase.Modules.ThirdParty.Extensions;

public static class ThirdPartyExtensions
{
    public static IServiceCollection AddThirdParty<TTmdbOptions>(this IServiceCollection services)
        where TTmdbOptions : class, ITmdbOptions, new()
    {
        services.TryAddSingleton<SteamClient>();
        services.TryAddSingleton<SteamLocalLibrary>();

        services.AddBakabaseHttpClient<TmdbHttpMessageHandler<TTmdbOptions>>(
            InternalOptions.HttpClientNames
                .Tmdb);
        services.AddSingleton<IBOptions<ITmdbOptions>>(x => x.GetRequiredService<IBOptions<TTmdbOptions>>());
        services.TryAddSingleton<TmdbClient>();

        services.AddTransient<IThirdPartyLocalizer, ThirdPartyLocalizer>();
        services.TryAddSingleton(sp => new ThirdPartyAccessRestrictions(sp.GetService<TimeProvider>(),
            sp.GetService<AppService>() is { } app ? Path.Combine(app.AppDataDirectory, "downloader", "access-restrictions.json") : null,
            sp.GetService<ILogger<ThirdPartyAccessRestrictions>>()));
        services.TryAddSingleton<ThirdPartyHttpRequestLogger>();
        services.TryAddSingleton<IThirdPartyCookieContainer, ThirdPartyCookieContainer>();
        services.AddSingleton<IThirdPartyService, ThirdPartyService>();

        return services;
    }
}
