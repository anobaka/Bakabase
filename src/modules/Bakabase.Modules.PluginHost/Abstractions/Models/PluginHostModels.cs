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
    bool IsUnboundLegacy,
    bool IsEnabled = true,
    bool IsUserCustom = false)
{
    // Only the recovery view needs usage and compatible replacements.
    public bool? HasHistoricalData { get; init; }
    public IReadOnlyList<string>? CompatiblePluginIds { get; init; }
}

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
    [Newtonsoft.Json.JsonConverter(typeof(PluginUiJsonConverter))]
    public System.Text.Json.JsonElement? Ui { get; init; }
    public string Id { get; init; } = string.Empty;
    public string Publisher { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string EffectiveDisplayName { get; init; } = string.Empty;
    public string? Description { get; init; }
    public string Version { get; init; } = string.Empty;
    public PluginRuntimeKind RuntimeKind { get; init; }
    public bool IsBuiltIn { get; init; }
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
    public IReadOnlyList<PluginWorkflowItemTypeDescriptor> WorkflowItemTypes { get; init; } = [];
    public IReadOnlyList<PluginWorkflowActivityDescriptor> WorkflowActivities { get; init; } = [];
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
    public bool IsBuiltIn { get; init; }
    public PluginLoadState State { get; init; }
    public bool Enabled { get; init; }
    public bool PendingRestart { get; init; }
    public bool HasPinnedPublicKey { get; init; }
    public bool HasIcon { get; init; }
    public string? ErrorMessage { get; init; }
    public PluginCapabilityFlags Capabilities { get; init; }
    public IReadOnlyList<PluginSlotBindingSummary> SlotBindings { get; init; } = [];
}

public sealed record PlatformHoldingSearchRequest
{
    public int? SourceSlotId { get; init; }
    public string? PluginId { get; init; }
    public string? Keyword { get; init; }
    public bool ShowHidden { get; init; }
    public bool? LocalOnly { get; init; }
    public int PageIndex { get; init; } = 1;
    public int PageSize { get; init; } = 20;
}

public sealed record PlatformHoldingViewModel
{
    public int Id { get; init; }
    public int SourceSlotId { get; init; }
    public string? PluginId { get; init; }
    public string SourceDisplayName { get; init; } = string.Empty;
    public string SourceKey { get; init; } = string.Empty;
    public string? Account { get; init; }
    public string? Title { get; init; }
    public string? Subtitle { get; init; }
    public string? Category { get; init; }
    public string? CoverUrl { get; init; }
    public bool IsLocalAvailable { get; init; }
    public string? LocalPath { get; init; }
    public int? ResourceId { get; init; }
    public bool IsHidden { get; init; }
    public DateTime? AcquiredAtUtc { get; init; }
    public string? AttributesJson { get; init; }
    public DateTime CreatedAt { get; init; }
    public DateTime UpdatedAt { get; init; }
}

public sealed record PlatformHoldingSearchResult(
    IReadOnlyList<PlatformHoldingViewModel> Items,
    int TotalCount,
    int PageIndex,
    int PageSize);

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
