namespace Bakabase.Plugin.Abstractions.Slots;

/// <summary>
/// Categories of integer-backed extension slots stored in core SQLite tables.
/// Keeping numeric slot IDs in core tables preserves existing index performance and avoids
/// destructive migrations while eliminating hardcoded site enums from the core codebase.
/// </summary>
public enum ProviderSlotKind
{
    PropertyValueScope = 1,
    Enhancer = 2,
    ResourceSource = 3,
    ThirdParty = 4
}

public static class ProviderSlotRanges
{
    /// <summary>
    /// Historical integer IDs (<c>1..9999</c>) reserved for built-in slots and optional plugin
    /// <c>legacyBindings</c> claims so pre-existing databases keep working without SQL data rewrites.
    /// </summary>
    public const int LegacyMaxSlotId = 9999;

    /// <summary>
    /// Newly allocated dynamic slots start at <c>10000</c>.
    /// </summary>
    public const int DynamicMinSlotId = 10000;

    public static bool IsLegacySlotRange(int slotId) => slotId is >= 1 and <= LegacyMaxSlotId;
}
