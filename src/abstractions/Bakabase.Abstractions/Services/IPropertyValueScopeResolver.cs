using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Services;

/// <summary>
/// Resolves a resource property's per-scope values down to the single effective value: the
/// property's override wins over the resource default, profile and global priority, in that order.
/// Empty scopes are skipped. Implementations own where global priority comes from
/// (ResourceOptions), so callers never pass priority configuration.
/// </summary>
public interface IPropertyValueScopeResolver
{
    /// <summary>Returns the scopes to try, in order, including any per-property cutoff.</summary>
    IReadOnlyList<PropertyValueScope> GetPriority(Resource resource, PropertyPool pool, int propertyId);

    /// <summary>
    /// Returns the effective property value for <paramref name="pool"/>/<paramref name="propertyId"/>
    /// on the resource, or null when the property has no non-empty value.
    /// </summary>
    Resource.Property.PropertyValue? Resolve(Resource resource, PropertyPool pool, int propertyId);
}
