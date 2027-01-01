using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain.Constants;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Modules.Subscription.Components;

public class SubscriptionProviderRegistry : ISubscriptionProviderRegistry
{
    private readonly Dictionary<string, ISubscriptionProvider> _staticByKind;
    private readonly IPluginHostService? _pluginHost;
    private readonly IProviderSlotRegistry? _slotRegistry;

    public SubscriptionProviderRegistry(
        IEnumerable<ISubscriptionProvider> providers,
        IPluginHostService? pluginHost = null,
        IProviderSlotRegistry? slotRegistry = null)
    {
        _staticByKind = providers.ToDictionary(p => p.Kind, StringComparer.OrdinalIgnoreCase);
        _pluginHost = pluginHost;
        _slotRegistry = slotRegistry;
    }

    public IReadOnlyList<ISubscriptionProvider> All => BuildEffectiveMap().Values.ToList();

    public ISubscriptionProvider? Get(string kind) =>
        BuildEffectiveMap().GetValueOrDefault(kind);

    public bool TryGet(string kind, out ISubscriptionProvider provider)
    {
        if (BuildEffectiveMap().TryGetValue(kind, out var p))
        {
            provider = p;
            return true;
        }

        provider = null!;
        return false;
    }

    private Dictionary<string, ISubscriptionProvider> BuildEffectiveMap()
    {
        if (_pluginHost is not { IsInitialized: true })
        {
            return _staticByKind;
        }

        var merged = new Dictionary<string, ISubscriptionProvider>(StringComparer.OrdinalIgnoreCase);
        foreach (var (kind, provider) in _staticByKind)
        {
            // A sharing channel can have an owner without defining a work identity.
            if (!Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog.IsEnabled(provider.GetType().Assembly, _pluginHost))
                continue;
            if (provider.ThirdPartyId is { } tpId &&
                _slotRegistry != null &&
                !_slotRegistry.ResolveBySlotId(ProviderSlotKind.ThirdParty, (int)tpId).IsActive)
            {
                continue;
            }

            merged[kind] = provider;
        }

        foreach (var status in _pluginHost.GetPluginStatuses())
        {
            if (status.State != PluginLoadState.Loaded || !status.Enabled)
            {
                continue;
            }

            var loaded = _pluginHost.TryGetLoadedPlugin(status.Id);
            if (loaded?.Subscriptions is not { Count: > 0 })
            {
                continue;
            }

            ThirdPartyId? legacyTpId = null;
            var tpSlot = _slotRegistry?.TryGetByPluginId(ProviderSlotKind.ThirdParty, status.Id);
            if (tpSlot != null && Enum.IsDefined((ThirdPartyId)tpSlot.SlotId))
            {
                legacyTpId = (ThirdPartyId)tpSlot.SlotId;
            }

            var iconUrl = status.HasIcon ? $"/plugins/{status.Id}/icon" : null;
            foreach (var sub in loaded.Subscriptions)
            {
                if (!merged.ContainsKey(sub.Kind))
                {
                    merged[sub.Kind] = new PluginSubscriptionProviderAdapter(sub, legacyTpId, iconUrl);
                }
            }
        }

        return merged;
    }
}

internal sealed class PluginSubscriptionProviderAdapter(
    IPluginSubscriptionContributor contributor,
    ThirdPartyId? thirdPartyId,
    string? iconUrl) : ISubscriptionProvider
{
    public string Kind => contributor.Kind;
    public string DisplayName => contributor.Label;
    public string? Icon => iconUrl;
    public SubscriptionSourceKind SourceKind => thirdPartyId.HasValue
        ? SubscriptionSourceKind.Catalog
        : SubscriptionSourceKind.SharingChannel;
    public ThirdPartyId? ThirdPartyId => thirdPartyId;

    public async Task<SubscriptionValidationResult> ValidateTargetAsync(string targetJson, CancellationToken ct)
    {
        using var doc = ParseOrEmpty(targetJson);
        var (isValid, error) = await contributor.ValidateTargetAsync(doc.RootElement, ct);
        return isValid
            ? SubscriptionValidationResult.Valid
            : SubscriptionValidationResult.Invalid(error ?? "Invalid subscription target.");
    }

    public string DescribeTarget(string targetJson)
    {
        if (string.IsNullOrWhiteSpace(targetJson))
        {
            return contributor.Label;
        }

        try
        {
            using var doc = JsonDocument.Parse(targetJson);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in doc.RootElement.EnumerateObject())
                {
                    if (prop.Value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                    {
                        return $"{contributor.Label}: {prop.Value.GetString()}";
                    }
                }
            }
        }
        catch
        {
            // Fall through to raw summary
        }

        return $"{contributor.Label}: {targetJson}";
    }

    public async Task<IReadOnlyList<SubscriptionItem>> FetchAllItemsAsync(
        SubscriptionRecord subscription,
        CancellationToken ct)
    {
        using var doc = ParseOrEmpty(subscription.TargetJson);
        var items = await contributor.PollAsync(doc.RootElement, ct);
        return items.Select(i => new SubscriptionItem(
            i.ExternalId,
            i.Title,
            i.SourceUrl,
            i.CoverUrls?.ToList())).ToList();
    }

    private static JsonDocument ParseOrEmpty(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return JsonDocument.Parse("{}");
        }

        try
        {
            return JsonDocument.Parse(raw);
        }
        catch
        {
            return JsonDocument.Parse("{}");
        }
    }
}
