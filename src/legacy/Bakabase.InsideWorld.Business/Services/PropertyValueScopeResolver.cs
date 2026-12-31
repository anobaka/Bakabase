using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions.Slots;
using Bootstrap.Components.Configuration.Abstractions;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>
/// Resolves a resource property's per-scope values to the single effective value. Owns where the
/// global scope priority comes from (ResourceOptions.PropertyValueScopePriority) plus dynamic
/// plugin/custom scopes and instance-level scope toggles from <see cref="IProviderSlotRegistry"/>.
/// </summary>
public class PropertyValueScopeResolver(
    IBOptions<ResourceOptions> resourceOptions,
    IProviderSlotRegistry? slotRegistry = null) : IPropertyValueScopeResolver
{
    internal static PropertyValueScopePreference? FindPreference(Resource resource, PropertyPool pool, int propertyId)
    {
        if (pool is not (PropertyPool.Reserved or PropertyPool.Custom) || resource.ScopePreferences == null)
            return null;

        PropertyValueScopePreference? resourceDefault = null;
        foreach (var preference in resource.ScopePreferences)
        {
            if (preference.Priorities is not { Length: > 0 }) continue;
            if (preference.PropertyPool == pool && preference.PropertyId == propertyId) return preference;
            if (preference.IsResourceDefault()) resourceDefault = preference;
        }

        return resourceDefault;
    }

    public IReadOnlyList<PropertyValueScope> GetPriority(Resource resource, PropertyPool pool, int propertyId)
    {
        var options = resourceOptions.Value;
        var rule = options.PropertyScopePriorities.GetValueOrDefault(ResourceOptions.ScopeKey(pool, propertyId));
        var effective = BuildEffectiveScopePriority(
            rule is { Length: > 0 } ? PropertyChain(rule) : GlobalPriority(options, slotRegistry),
            FindPreference(resource, pool, propertyId),
            resource.Properties?.GetValueOrDefault((int)pool)?.GetValueOrDefault(propertyId)?.ProfileScopePriority);
        return FilterDisabledInstanceScopes(effective, slotRegistry);
    }

    public Resource.Property.PropertyValue? Resolve(Resource resource, PropertyPool pool, int propertyId)
    {
        var property = resource.Properties?
            .GetValueOrDefault((int)pool)?
            .GetValueOrDefault(propertyId);
        var values = property?.Values;
        if (values is not { Count: > 0 })
        {
            return null;
        }

        foreach (var scope in GetPriority(resource, pool, propertyId))
        {
            var value = values.FirstOrDefault(v => v.Scope == (int)scope);
            if (value != null && IsNonEmptyValue(value.AliasAppliedBizValue ?? value.BizValue))
            {
                return value;
            }
        }

        return null;
    }

    private static bool IsNonEmptyValue(object? value)
    {
        switch (value)
        {
            case null:
                return false;
            case string s:
                return !string.IsNullOrWhiteSpace(s);
            case IEnumerable enumerable:
                foreach (var _ in enumerable)
                {
                    return true;
                }

                return false;
            default:
                return true;
        }
    }

    internal static IReadOnlyList<PropertyValueScope> GlobalPriority(
        ResourceOptions options,
        IProviderSlotRegistry? slotRegistry = null) =>
        options.PropertyScopePriorities.GetValueOrDefault(ResourceOptions.GlobalScopeKey) is { Length: > 0 } order
            ? PropertyChain(order)
            : NormalizeGlobalPriority(options.PropertyValueScopePriority, slotRegistry);

    internal static List<PropertyValueScope> NormalizeGlobalPriority(
        IEnumerable<PropertyValueScope>? configuredPriority,
        IProviderSlotRegistry? slotRegistry = null)
    {
        var dynamicScopes = slotRegistry?.GetEnabledValueScopes()
                                .Select(s => (PropertyValueScope)s.SlotId) ?? [];
        var allScopes = Enum.GetValues<PropertyValueScope>()
            .Concat(dynamicScopes)
            .Distinct()
            .ToArray();

        var ordered = configuredPriority?.Distinct().ToList() is { Count: > 0 } configured
            ? configured
            : allScopes.ToList();

        foreach (var scope in allScopes)
        {
            if (ordered.Contains(scope))
            {
                continue;
            }

            if (scope == PropertyValueScope.Manual)
            {
                ordered.Insert(0, scope);
            }
            else
            {
                ordered.Add(scope);
            }
        }

        return ordered;
    }

    private static IReadOnlyList<PropertyValueScope> FilterDisabledInstanceScopes(
        IReadOnlyList<PropertyValueScope> chain,
        IProviderSlotRegistry? slotRegistry)
    {
        if (slotRegistry == null || slotRegistry.GetAllSlots(ProviderSlotKind.PropertyValueScope).Count == 0)
        {
            return chain;
        }

        List<PropertyValueScope>? filtered = null;
        for (var i = 0; i < chain.Count; i++)
        {
            var scope = chain[i];
            var isEnabled = scope == PropertyValueScope.Manual ||
                            slotRegistry.ResolveBySlotId(ProviderSlotKind.PropertyValueScope, (int)scope).IsEnabled;
            if (!isEnabled)
            {
                filtered ??= chain.Take(i).ToList();
            }
            else
            {
                filtered?.Add(scope);
            }
        }

        return filtered ?? chain;
    }

    internal static IReadOnlyList<PropertyValueScope> BuildEffectiveScopePriority(
        IReadOnlyList<PropertyValueScope> globalPriority,
        PropertyValueScopePreference? preference,
        PropertyValueScope[]? profilePriority)
    {
        var priorities = preference?.Priorities;
        if (priorities is not { Length: > 0 } || preference?.AppendUnlistedScopes == true)
        {
            if (priorities is not { Length: > 0 } && profilePriority is not { Length: > 0 }) return globalPriority;
            return (priorities ?? []).Select(p => p.Scope).Concat(profilePriority ?? [])
                .Concat(globalPriority).Distinct().ToArray();
        }

        return PropertyChain(priorities);
    }

    internal static IReadOnlyList<PropertyValueScope> PropertyChain(PropertyValueScopePriority[] priorities)
    {
        var chain = new List<PropertyValueScope>(priorities.Length);
        foreach (var p in priorities)
        {
            chain.Add(p.Scope);
            if (!p.FallbackOnEmpty)
            {
                break;
            }
        }

        return chain;
    }
}
