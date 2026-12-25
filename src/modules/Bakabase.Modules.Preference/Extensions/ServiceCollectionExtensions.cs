using Bakabase.Abstractions.Services;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Components;
using Bakabase.Modules.Preference.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.Preference.Extensions;

public static class ServiceCollectionExtensions
{
    public static IServiceCollection AddPreference<TDbContext>(this IServiceCollection services)
        where TDbContext : DbContext, IPreferenceDbContext
    {
        services.AddSingleton<PreferenceProfileCache>();
        services.AddSingleton<PreferenceMembershipCountCache>();
        services.AddSingleton<ResourcePreferenceOrm<TDbContext>>();
        services.AddSingleton<PreferenceEventSubscriber<TDbContext>>();
        services.AddSingleton<IResourcePreferenceReader, PreferenceAggregateReader<TDbContext>>();
        services.AddScoped<IPreferenceService, PreferenceService<TDbContext>>();
        services.AddSingleton<IPreferenceCacheWarmer, PreferenceCacheWarmer<TDbContext>>();

        return services;
    }
}
