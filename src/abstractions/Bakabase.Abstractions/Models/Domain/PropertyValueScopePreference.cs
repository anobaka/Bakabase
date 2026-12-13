using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.Domain;

public class PropertyValueScopePreference
{
    // (All, 0) cannot identify an actual property. One row covers existing and future
    // reserved/custom properties without copying or overwriting their individual rules.
    public bool IsResourceDefault() => PropertyPool == PropertyPool.All && PropertyId == 0;

    public int ResourceId { get; set; }
    public PropertyPool PropertyPool { get; set; }
    public int PropertyId { get; set; }

    /// <summary>
    /// The resource default orders sources, skipping empty ones. Null means inherit.
    /// For a single property, each entry carries a FallbackOnEmpty flag: when that scope has no value,
    /// the chain continues only if the flag is true; otherwise it stops and renders blank.
    /// </summary>
    public PropertyValueScopePriority[]? Priorities { get; set; }
}
