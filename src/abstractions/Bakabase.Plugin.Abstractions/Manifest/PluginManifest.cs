using System.Text.Json.Serialization;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Plugin.Abstractions.Manifest;

/// <summary>
/// Package manifest (<c>plugin.json</c>) carried at the root of every <c>.bkp</c> or JS rule package.
/// </summary>
public sealed record PluginManifest
{
    [JsonPropertyName("id")]
    public string Id { get; init; } = string.Empty;

    [JsonPropertyName("name")]
    public string Name { get; init; } = string.Empty;

    [JsonPropertyName("localizedNames")]
    public Dictionary<string, string>? LocalizedNames { get; init; }

    [JsonPropertyName("description")]
    public string? Description { get; init; }

    [JsonPropertyName("localizedDescriptions")]
    public Dictionary<string, string>? LocalizedDescriptions { get; init; }

    [JsonPropertyName("version")]
    public string Version { get; init; } = "1.0.0";

    [JsonPropertyName("apiVersion")]
    public string ApiVersion { get; init; } = PluginContractVersion.Current;

    [JsonPropertyName("runtimeKind")]
    public PluginRuntimeKind RuntimeKind { get; init; } = PluginRuntimeKind.DotNetAssembly;

    [JsonPropertyName("entryFile")]
    public string EntryFile { get; init; } = string.Empty;

    /// <summary>Optional managed adapter compiled for the host service APIs of this release.</summary>
    [JsonPropertyName("integrationFile")]
    public string? IntegrationFile { get; init; }

    [JsonPropertyName("entryType")]
    public string? EntryType { get; init; }

    [JsonPropertyName("iconFile")]
    public string? IconFile { get; init; }

    /// <summary>
    /// Optional Base64-encoded Ed25519 publisher public key (32 bytes). Once a plugin ID is installed
    /// with a public key, subsequent updates for the same ID must carry the same key and a valid
    /// detached signature over the package manifest/archive when signature verification is used.
    /// </summary>
    [JsonPropertyName("publicKey")]
    public string? PublicKey { get; init; }

    [JsonPropertyName("homepage")]
    public string? Homepage { get; init; }

    [JsonPropertyName("legacyBindings")]
    public PluginLegacyBindings? LegacyBindings { get; init; }
}

/// <summary>
/// Optional historical slot numbers and config keys that an external plugin claims when migrating
/// pre-existing libraries, keeping the core host free of third-party site literals.
/// </summary>
public sealed record PluginLegacyBindings
{
    [JsonPropertyName("propertyValueScope")]
    public int? PropertyValueScope { get; init; }

    [JsonPropertyName("enhancerId")]
    public int? EnhancerId { get; init; }

    [JsonPropertyName("resourceSource")]
    public int? ResourceSource { get; init; }

    [JsonPropertyName("thirdPartyId")]
    public int? ThirdPartyId { get; init; }

    [JsonPropertyName("legacyOptionsJsonKey")]
    public string? LegacyOptionsJsonKey { get; init; }

    [JsonPropertyName("legacyHoldingTable")]
    public string? LegacyHoldingTable { get; init; }

    public IEnumerable<(ProviderSlotKind Kind, int SlotId)> EnumerateSlotClaims()
    {
        if (PropertyValueScope is { } scope) yield return (ProviderSlotKind.PropertyValueScope, scope);
        if (EnhancerId is { } enhancer) yield return (ProviderSlotKind.Enhancer, enhancer);
        if (ResourceSource is { } source) yield return (ProviderSlotKind.ResourceSource, source);
        if (ThirdPartyId is { } thirdParty) yield return (ProviderSlotKind.ThirdParty, thirdParty);
    }
}
