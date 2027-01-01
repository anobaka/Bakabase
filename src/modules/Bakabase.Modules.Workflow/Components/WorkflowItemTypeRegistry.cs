using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.Workflow.Abstractions.Components;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Modules.Workflow.Components;

public class WorkflowItemTypeRegistry : IWorkflowItemTypeRegistry
{
    private readonly Dictionary<string, IWorkflowItemTypeDescriptor> _staticByType;
    private readonly IPluginHostService? _pluginHost;

    public WorkflowItemTypeRegistry(
        IEnumerable<IWorkflowItemTypeDescriptor> descriptors,
        IPluginHostService? pluginHost = null)
    {
        _staticByType = descriptors.ToDictionary(d => d.ItemType, StringComparer.Ordinal);
        _pluginHost = pluginHost;
    }

    public IReadOnlyList<IWorkflowItemTypeDescriptor> All => BuildEffectiveMap().Values.ToList();

    public IWorkflowItemTypeDescriptor? Get(string itemType) =>
        BuildEffectiveMap().GetValueOrDefault(itemType);

    private Dictionary<string, IWorkflowItemTypeDescriptor> BuildEffectiveMap()
    {
        if (_pluginHost == null)
        {
            return _staticByType;
        }

        var merged = _staticByType.Where(p => Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog
                .IsEnabled(p.Value.GetType().Assembly, _pluginHost))
            .ToDictionary(p => p.Key, p => p.Value, StringComparer.Ordinal);
        foreach (var status in _pluginHost.GetPluginStatuses())
        {
            if (status.State != PluginLoadState.Loaded || !status.Enabled)
            {
                continue;
            }

            var loaded = _pluginHost.TryGetLoadedPlugin(status.Id);
            if (loaded?.Workflow?.ItemTypes is not { Count: > 0 })
            {
                continue;
            }

            foreach (var itemType in loaded.Workflow.ItemTypes)
            {
                if (!merged.ContainsKey(itemType.TypeId))
                {
                    merged[itemType.TypeId] = new PluginWorkflowItemTypeDescriptorAdapter(itemType);
                }
            }
        }

        return merged;
    }
}

internal sealed class PluginWorkflowItemTypeDescriptorAdapter(PluginWorkflowItemTypeDescriptor descriptor)
    : IWorkflowItemTypeDescriptor
{
    public string ItemType => descriptor.TypeId;
    public string DisplayName => descriptor.Label;
    public Type ClrType => typeof(JsonElement);
}
