using System.Text.Json.Serialization;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Schema;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Modules.PluginHost.Abstractions.Models;

public enum PluginLoadState
{
    Loaded = 1,
    Disabled = 2,
    Failed = 3,
    StagedForInstall = 4,
    StagedForUninstall = 5
}

public sealed record ProviderSlotEntry(
    ProviderSlotKind Kind,
    int SlotId,
    string? PluginId,
    string DisplayName,
    string EffectiveDisplayName,
    bool IsBuiltin,
    bool IsLegacySlot,
    bool IsActive,
    bool IsUnboundLegacy);

public sealed record PluginSlotBindingSummary(
    ProviderSlotKind Kind,
    int SlotId,
    bool IsLegacySlot);

public sealed record PluginSubscriptionDescriptorSummary(
    string Kind,
    string Label,
    PluginFormSchema? TargetSchema);

public sealed record PluginUiDescriptor
{
    public string Id { get; init; } = string.Empty;
    public string Publisher { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string EffectiveDisplayName { get; init; } = string.Empty;
    public string? Description { get; init; }
    public string Version { get; init; } = string.Empty;
    public PluginRuntimeKind RuntimeKind { get; init; }
    public PluginCapabilityFlags Capabilities { get; init; }
    public bool HasIcon { get; init; }
    public bool SupportsProxy { get; init; }
    public string? CookieCaptureStartUrl { get; init; }
    public PluginFormSchema? ConfigurationSchema { get; init; }
    public IReadOnlyList<PluginEnhancerTargetDescriptor> EnhancerTargets { get; init; } = [];
    public PluginFormSchema? EnhancerOptionsSchema { get; init; }
    public PluginHoldingTableSchema? HoldingTableSchema { get; init; }
    public IReadOnlyList<PluginDownloaderTaskTypeDescriptor> DownloaderTaskTypes { get; init; } = [];
    public IReadOnlyList<PluginSubscriptionDescriptorSummary> Subscriptions { get; init; } = [];
    public IReadOnlyList<PluginSlotBindingSummary> SlotBindings { get; init; } = [];
}

public sealed record PluginStatusSummary
{
    public string Id { get; init; } = string.Empty;
    public string Publisher { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string EffectiveDisplayName { get; init; } = string.Empty;
    public string? Description { get; init; }
    public string Version { get; init; } = string.Empty;
    public string? StagedVersion { get; init; }
    public string ApiVersion { get; init; } = string.Empty;
    public PluginRuntimeKind RuntimeKind { get; init; }
    public PluginLoadState State { get; init; }
    public bool Enabled { get; init; }
    public bool PendingRestart { get; init; }
    public bool HasPinnedPublicKey { get; init; }
    public bool HasIcon { get; init; }
    public string? ErrorMessage { get; init; }
    public PluginCapabilityFlags Capabilities { get; init; }
    public IReadOnlyList<PluginSlotBindingSummary> SlotBindings { get; init; } = [];
}

public sealed record PluginFeedSource
{
    [JsonPropertyName("id")]
    public string Id { get; init; } = string.Empty;

    [JsonPropertyName("url")]
    public string Url { get; init; } = string.Empty;

    [JsonPropertyName("name")]
    public string? Name { get; init; }

    [JsonPropertyName("addedAtUtc")]
    public DateTime AddedAtUtc { get; init; }
}

public sealed record PluginFeedPackageEntry
{
    [JsonPropertyName("id")]
    public string Id { get; init; } = string.Empty;

    [JsonPropertyName("name")]
    public string Name { get; init; } = string.Empty;

    [JsonPropertyName("description")]
    public string? Description { get; init; }

    [JsonPropertyName("version")]
    public string Version { get; init; } = string.Empty;

    [JsonPropertyName("apiVersion")]
    public string ApiVersion { get; init; } = PluginContractVersion.Current;

    [JsonPropertyName("runtimeKind")]
    public PluginRuntimeKind RuntimeKind { get; init; } = PluginRuntimeKind.DotNetAssembly;

    [JsonPropertyName("downloadUrl")]
    public string DownloadUrl { get; init; } = string.Empty;

    [JsonPropertyName("sha256")]
    public string Sha256 { get; init; } = string.Empty;

    [JsonPropertyName("publicKey")]
    public string? PublicKey { get; init; }
}

public sealed record PluginFeedIndex
{
    [JsonPropertyName("schemaVersion")]
    public int SchemaVersion { get; init; } = 1;

    [JsonPropertyName("name")]
    public string? Name { get; init; }

    [JsonPropertyName("packages")]
    public List<PluginFeedPackageEntry> Packages { get; init; } = [];
}
