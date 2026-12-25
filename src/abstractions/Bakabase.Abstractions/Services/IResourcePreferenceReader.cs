using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Abstractions.Services;

public readonly record struct ResourcePreferenceSnapshot(
    decimal Score,
    PreferenceTier Tier,
    bool Dismissed,
    bool InnerDivergence);

/// <summary>
/// Read-only O(1) access to a resource's aggregated preference score and tier.
/// Implemented by the Preference module; consumed by the resource loader and search index
/// without coupling the core domain to the Preference module.
/// </summary>
public interface IResourcePreferenceReader
{
    ResourcePreferenceSnapshot? GetAggregatedPreference(int resourceId);
}
