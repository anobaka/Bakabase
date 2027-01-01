using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.Workflow.Abstractions.Components;
using Bakabase.Modules.Workflow.Abstractions.Models.Domain.Constants;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Modules.Workflow.Components;

public class WorkflowActivityRegistry : IWorkflowActivityRegistry
{
    private readonly Dictionary<string, IWorkflowActivity> _staticByKind;
    private readonly IPluginHostService? _pluginHost;

    public WorkflowActivityRegistry(
        IEnumerable<IWorkflowActivity> activities,
        IPluginHostService? pluginHost = null)
    {
        _staticByKind = activities.ToDictionary(a => a.Kind, StringComparer.Ordinal);
        _pluginHost = pluginHost;
    }

    public IReadOnlyList<IWorkflowActivity> All => BuildEffectiveMap().Values.ToList();

    public IWorkflowActivity? Get(string kind) =>
        BuildEffectiveMap().GetValueOrDefault(kind);

    public bool TryGet(string kind, out IWorkflowActivity activity)
    {
        if (BuildEffectiveMap().TryGetValue(kind, out var a))
        {
            activity = a;
            return true;
        }

        activity = null!;
        return false;
    }

    private Dictionary<string, IWorkflowActivity> BuildEffectiveMap()
    {
        if (_pluginHost == null)
        {
            return _staticByKind;
        }

        var merged = _staticByKind.Where(p => Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog
                .IsEnabled(p.Value.GetType().Assembly, _pluginHost))
            .ToDictionary(p => p.Key, p => p.Value, StringComparer.Ordinal);
        foreach (var status in _pluginHost.GetPluginStatuses())
        {
            if (status.State != PluginLoadState.Loaded || !status.Enabled)
            {
                continue;
            }

            var loaded = _pluginHost.TryGetLoadedPlugin(status.Id);
            if (loaded?.Workflow?.Activities is not { Count: > 0 })
            {
                continue;
            }

            foreach (var desc in loaded.Workflow.Activities)
            {
                var kind = desc.ActivityId.Contains('.', StringComparison.Ordinal)
                    ? desc.ActivityId
                    : $"plugin.{status.Id}.{desc.ActivityId}";
                if (!merged.ContainsKey(kind))
                {
                    merged[kind] = new PluginWorkflowActivityAdapter(kind, loaded.Identity.Slug, loaded.Workflow, desc);
                }
            }
        }

        return merged;
    }
}

internal sealed class PluginWorkflowActivityAdapter(
    string kind,
    string group,
    IPluginWorkflowContributor contributor,
    PluginWorkflowActivityDescriptor descriptor) : IWorkflowActivity
{
    public string Kind => kind;
    public string DisplayName => descriptor.Label;
    public string? Description => descriptor.Description;
    public string Group => group;

    public WorkflowActivityCategory Category => string.IsNullOrEmpty(descriptor.OutputTypeId)
        ? WorkflowActivityCategory.Action
        : WorkflowActivityCategory.Transform;

    public IReadOnlyList<string> AcceptedInputItemTypes =>
        string.IsNullOrEmpty(descriptor.InputTypeId) ? [] : [descriptor.InputTypeId];

    public WorkflowItemTypeBehavior OutputBehavior =>
        string.IsNullOrEmpty(descriptor.OutputTypeId)
            ? WorkflowItemTypeBehavior.Passthrough
            : WorkflowItemTypeBehavior.Fixed;

    public string? FixedOutputItemType => descriptor.OutputTypeId;

    public WorkflowActivityCardinality Cardinality => WorkflowActivityCardinality.OneToMany;

    public async Task<WorkflowItemOutcome> ProcessItemAsync(
        WorkflowExecutionContext ctx,
        object item,
        CancellationToken ct)
    {
        JsonElement inputEl;
        if (item is JsonElement je)
        {
            inputEl = je;
        }
        else
        {
            using var doc = JsonDocument.Parse(JsonSerializer.Serialize(item));
            inputEl = doc.RootElement.Clone();
        }

        JsonElement? configEl = null;
        if (!string.IsNullOrWhiteSpace(ctx.ActivityConfigJson))
        {
            using var cfgDoc = JsonDocument.Parse(ctx.ActivityConfigJson);
            configEl = cfgDoc.RootElement.Clone();
        }

        var outputs = await contributor.ExecuteActivityAsync(descriptor.ActivityId, inputEl, configEl, ct);
        if (outputs.Count == 0)
        {
            return Category == WorkflowActivityCategory.Action
                ? WorkflowItemOutcome.KeepItem
                : WorkflowItemOutcome.DropItem;
        }

        if (outputs.Count == 1 && Category == WorkflowActivityCategory.Action)
        {
            return WorkflowItemOutcome.KeepItem;
        }

        return WorkflowItemOutcome.ExpandTo(outputs.Select(o => (object)o.Clone()).ToList());
    }
}
