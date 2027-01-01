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
    public IReadOnlyCollection<ResourceSource> Sources
    {
        get
        {
            // Keyed lookup metadata is enough during startup. Instantiating a
            // connector here would also initialize its client and account state.
            var keyed = serviceProvider.GetService<IServiceProviderIsKeyedService>();
            bool Registered(ResourceSource source) =>
                keyed?.IsKeyedService(typeof(IPlatformConnector), source) == true;

            if (pluginHost is not { IsInitialized: true } || slotRegistry == null)
                return Enum.GetValues<ResourceSource>().Where(Registered).ToArray();

            var sources = new List<ResourceSource>();
            foreach (var slot in slotRegistry.GetAllSlots(ProviderSlotKind.ResourceSource))
            {
                if (!slot.IsActive || string.IsNullOrEmpty(slot.PluginId)) continue;
                var source = (ResourceSource)slot.SlotId;
                if (Registered(source) ||
                    pluginHost.TryGetLoadedPlugin(slot.PluginId) is {State: PluginLoadState.Loaded, Platform: not null})
                    sources.Add(source);
            }
            return sources;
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
