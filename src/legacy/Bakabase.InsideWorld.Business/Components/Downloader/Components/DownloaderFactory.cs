using System;
using System.Collections.Generic;
using System.Linq;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components;

/// <summary>
/// The package supplies the executable types. The host owns the stable task key and must
/// verify ownership on dispatch as well as discovery, including retries of persisted tasks.
/// </summary>
public sealed record PluginDownloaderRegistration(string PluginId, DownloaderDefinition Definition);

public class DownloaderFactory(
    IDownloaderLocalizer localizer,
    IServiceProvider serviceProvider,
    IPluginHostService? pluginHost = null,
    IProviderSlotRegistry? slotRegistry = null,
    IEnumerable<PluginDownloaderRegistration>? registrations = null) : IDownloaderFactory
{
    private readonly Dictionary<(ThirdPartyId Site, int Type), PluginDownloaderRegistration[]> _registrations =
        (registrations ?? []).GroupBy(r => (r.Definition.ThirdPartyId, r.Definition.TaskType))
            .ToDictionary(g => g.Key, g => g.ToArray());

    private DownloaderDefinition? Lookup(ThirdPartyId site, int taskType)
    {
        if (DownloaderInternals.ThirdPartyIdTaskTypeDefinitionMap.TryGetValue(site, out var definitions) &&
            definitions.TryGetValue(taskType, out var builtIn))
            return builtIn;

        if (!_registrations.TryGetValue((site, taskType), out var candidates)) return null;

        // Offline tools can register the adapter without starting the hosted services.
        if (pluginHost is not { IsInitialized: true })
            return candidates.Length == 1 &&
                   PackageIntegrationCatalog.IsEnabled(candidates[0].Definition.DownloaderType.Assembly, pluginHost)
                ? candidates[0].Definition
                : null;

        var owner = slotRegistry?.ResolveBySlotId(ProviderSlotKind.ThirdParty, (int)site);
        if (owner is not { IsActive: true, PluginId: not null }) return null;
        var loaded = pluginHost.TryGetLoadedPlugin(owner.PluginId);
        if (loaded?.Downloader?.TaskTypes.Any(t => t.TaskType == taskType) != true) return null;
        return candidates.FirstOrDefault(r => r.PluginId == owner.PluginId)?.Definition;
    }

    public bool IsAvailable(ThirdPartyId thirdPartyId, int taskType) => Lookup(thirdPartyId, taskType) != null;

    public List<DownloaderDefinition> GetDefinitions() =>
        DownloaderInternals.Definitions
            .Concat(_registrations.Keys.Select(key => Lookup(key.Site, key.Type)).OfType<DownloaderDefinition>())
            .Select(def => def with
            {
                Name = localizer.GetDownloaderName(def.ThirdPartyId, def.EnumTaskType),
                Description = localizer.GetDownloaderDescription(def.ThirdPartyId, def.EnumTaskType),
                NamingFields = def.NamingFields.Select(f => f with
                {
                    Name = localizer.GetNamingFieldName(f.EnumValue),
                    Description = localizer.GetNamingFieldDescription(f.EnumValue),
                    Example = localizer.GetNamingFieldExample(f.EnumValue)
                }).ToList()
            }).ToList();

    private DownloaderDefinition Require(ThirdPartyId site, int type) =>
        Lookup(site, type) ?? throw new InvalidOperationException("The downloader is unavailable. Install or enable its plugin.");

    public IDownloaderHelper GetHelper(ThirdPartyId thirdPartyId, int taskType) =>
        (IDownloaderHelper) serviceProvider.GetRequiredService(Require(thirdPartyId, taskType).HelperType);

    public IDownloader GetDownloader(ThirdPartyId thirdPartyId, int taskType)
    {
        var type = Require(thirdPartyId, taskType).DownloaderType;
        var scope = serviceProvider.CreateAsyncScope();
        return (IDownloader)scope.ServiceProvider.GetRequiredService(type);
    }
}
