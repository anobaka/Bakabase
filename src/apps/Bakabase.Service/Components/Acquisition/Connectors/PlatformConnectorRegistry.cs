using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Platform;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Service.Components.Acquisition.Connectors;

/// <summary>
/// The platforms this build speaks for, resolved one at a time across both keyed C# connectors
/// and dynamically loaded <see cref="IPluginPlatformContributor"/> plugins.
/// </summary>
public class PlatformConnectorRegistry(
    IServiceProvider serviceProvider,
    IPluginHostService? pluginHost = null,
    IProviderSlotRegistry? slotRegistry = null) : IPlatformConnectorRegistry
{
    private static readonly ResourceSource[] BuiltinSources =
    [
        ResourceSource.DLsite,
        ResourceSource.Steam,
        ResourceSource.ExHentai,
    ];

    public IReadOnlyCollection<ResourceSource> Sources
    {
        get
        {
            if (pluginHost is not { IsInitialized: true } || slotRegistry == null)
            {
                return BuiltinSources;
            }

            var set = new HashSet<ResourceSource>(
                BuiltinSources.Where(s =>
                    slotRegistry.ResolveBySlotId(ProviderSlotKind.ResourceSource, (int)s).IsActive));
            foreach (var slot in slotRegistry.GetAllSlots(ProviderSlotKind.ResourceSource))
            {
                if (string.IsNullOrEmpty(slot.PluginId) || !slot.IsActive)
                {
                    continue;
                }

                var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
                if (loaded is { State: PluginLoadState.Loaded, Platform: not null })
                {
                    set.Add((ResourceSource)slot.SlotId);
                }
            }

            return set.ToList();
        }
    }

    public IPlatformConnector? Get(ResourceSource source)
    {
        if (pluginHost is { IsInitialized: true } && slotRegistry != null &&
            !slotRegistry.ResolveBySlotId(ProviderSlotKind.ResourceSource, (int)source).IsActive)
        {
            return null;
        }

        var keyed = serviceProvider.GetKeyedService<IPlatformConnector>(source);
        if (keyed != null)
        {
            return keyed;
        }

        if (pluginHost == null || slotRegistry == null)
        {
            return null;
        }

        var slot = slotRegistry.ResolveBySlotId(ProviderSlotKind.ResourceSource, (int)source);
        if (string.IsNullOrEmpty(slot.PluginId) || !slot.IsActive)
        {
            return null;
        }

        var loaded = pluginHost.TryGetLoadedPlugin(slot.PluginId);
        return loaded is { State: PluginLoadState.Loaded, Platform: not null }
            ? new PluginPlatformConnectorAdapter(source, loaded.Platform)
            : null;
    }
}

internal sealed class PluginPlatformConnectorAdapter(
    ResourceSource source,
    IPluginPlatformContributor contributor) : IPlatformConnector
{
    public ResourceSource Source => source;
    public bool CanFetch => contributor.CanFetchFiles;
    public IPluginPlatformContributor Contributor => contributor;

    public async Task<IReadOnlyList<PlatformHolding>> EnumerateHoldingsAsync(CancellationToken ct)
    {
        var items = await contributor.EnumerateHoldingsAsync(ct);
        return items.Select(i => new PlatformHolding(
            i.SourceKey,
            i.Title,
            i.LocalPath,
            i.CoverUrls?.ToList(),
            i.Attributes?.GetRawText())).ToList();
    }

    public async Task<IReadOnlyList<PlatformFetchValidationIssue>> ValidateFetchAsync(string sourceKey, CancellationToken ct)
    {
        var issues = await contributor.ValidateFetchAsync(sourceKey, ct);
        return issues.Select(i => new PlatformFetchValidationIssue(i.Code, i.Message, i.Code)).ToList();
    }

    public Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct) =>
        contributor.DetectLocalPathAsync(sourceKey, ct);

    public Task<PluginFetchHandoff> FetchHandoffAsync(
        string sourceKey,
        string workDirectory,
        Func<int, string?, Task>? onProgress,
        CancellationToken ct) =>
        contributor.FetchHoldingAsync(sourceKey, workDirectory, onProgress, ct);

    public async Task<PlatformFetchOutcome> FetchAsync(
        string sourceKey,
        string workDirectory,
        Func<int, string?, Task>? onProgress,
        CancellationToken ct)
    {
        var handoff = await contributor.FetchHoldingAsync(sourceKey, workDirectory, onProgress, ct);
        return handoff.Kind switch
        {
            PluginFetchHandoffKind.LocalFiles when !string.IsNullOrWhiteSpace(handoff.LocalDirectory) =>
                new PlatformFetchOutcome.Done(handoff.LocalDirectory),
            PluginFetchHandoffKind.Suspended =>
                new PlatformFetchOutcome.Started(handoff.WaitNote),
            PluginFetchHandoffKind.Refused =>
                new PlatformFetchOutcome.Refused(handoff.RefusalReason ?? "Platform refused fetch request."),
            _ => new PlatformFetchOutcome.Refused($"Handoff kind '{handoff.Kind}' requires acquisition pipeline routing.")
        };
    }
}
