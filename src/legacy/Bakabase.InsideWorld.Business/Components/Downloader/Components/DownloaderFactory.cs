using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Localization;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components;

public class DownloaderFactory(
    IDownloaderLocalizer localizer,
    IServiceProvider serviceProvider,
    IPluginHostService? pluginHost = null,
    IProviderSlotRegistry? slotRegistry = null) : IDownloaderFactory
{
    private static bool IsCloudStorageThirdParty(ThirdPartyId id) =>
        id is ThirdPartyId.BaiduNetdisk
            or ThirdPartyId.GoogleDrive
            or ThirdPartyId.Gofile
            or ThirdPartyId.PikPak
            or ThirdPartyId.OneDrive
            or ThirdPartyId.Pixeldrain
            or ThirdPartyId.Mega
            or ThirdPartyId.TeraBox;

    public List<DownloaderDefinition> GetDefinitions()
    {
        IEnumerable<DownloaderDefinition> definitions = DownloaderInternals.Definitions;
        if (pluginHost is { IsInitialized: true } && slotRegistry != null)
        {
            definitions = definitions.Where(def =>
                IsCloudStorageThirdParty(def.ThirdPartyId) ||
                slotRegistry.ResolveBySlotId(ProviderSlotKind.ThirdParty, (int)def.ThirdPartyId).IsActive);
        }

        return definitions
            .Select(def => def with 
            {
                Name = localizer.GetDownloaderName(def.ThirdPartyId, def.EnumTaskType),
                Description = localizer.GetDownloaderDescription(def.ThirdPartyId, def.EnumTaskType),
                NamingFields = def.NamingFields.Select(f => f with 
                {
                    Name = localizer.GetNamingFieldName(f.EnumValue),
                    Description = localizer.GetNamingFieldDescription(f.Description),
                    Example = localizer.GetNamingFieldExample(f.Example)
                }).ToList()
            }).ToList();
    }

    public IDownloaderHelper GetHelper(ThirdPartyId thirdPartyId, int taskType)
    {
        var type = DownloaderInternals.ThirdPartyIdTaskTypeDefinitionMap[thirdPartyId][taskType].HelperType;
        return (IDownloaderHelper)serviceProvider.GetRequiredService(type);
    }

    public IDownloader GetDownloader(ThirdPartyId thirdPartyId, int taskType)
    {
        var type = DownloaderInternals.ThirdPartyIdTaskTypeDefinitionMap[thirdPartyId][taskType].DownloaderType;
        var scope = serviceProvider.CreateAsyncScope();
        return (IDownloader)scope.ServiceProvider.GetRequiredService(type);
    }
}