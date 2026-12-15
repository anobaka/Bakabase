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
    /// Older resource-wide orders were prefixes. Keep appending profile/global scopes for
    /// those rows until edited. All newly saved preferences use only their listed sources.
    /// </summary>
    public bool? AppendUnlistedScopes { get; init; }

    /// <summary>
    /// Null means inherit. On an empty source, continue only when FallbackOnEmpty is set.
    /// </summary>
    public PropertyValueScopePriority[]? Priorities { get; set; }
}
