using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Modules.PluginHost.Abstractions.Services;

/// <summary>
/// Registers an in-process <see cref="IBakabasePlugin"/> (such as <c>core.steam</c>, <c>core.tmdb</c>,
/// or an in-tree plugin under <c>src/plugins/*</c>) so it runs through the exact same
/// <see cref="IPluginHostService"/> and <see cref="IProviderSlotRegistry"/> pipeline as external <c>.bkp</c> packages.
/// </summary>
public sealed record BuiltInPluginDescriptor(
    PluginManifest Manifest,
    Func<IServiceProvider, IBakabasePlugin> Factory);

public interface IProviderSlotRegistry
{
    Task InitializeAsync(CancellationToken ct = default);

    IReadOnlyList<ProviderSlotEntry> GetAllSlots(ProviderSlotKind? kind = null);

    IReadOnlyList<ProviderSlotEntry> GetEnabledValueScopes();

    ProviderSlotEntry ResolveBySlotId(ProviderSlotKind kind, int slotId);

    ProviderSlotEntry? TryGetByPluginId(ProviderSlotKind kind, string pluginId);

    Task<IReadOnlyList<ProviderSlotEntry>> EnsurePluginSlotsAsync(
        PluginManifest manifest,
        PluginCapabilityFlags capabilities,
        bool isBuiltIn = false,
        CancellationToken ct = default);

    Task SetActivePluginsAsync(IReadOnlySet<string> activePluginIds,
        IReadOnlyDictionary<string, string>? latestDisplayNames = null,
        IReadOnlySet<string>? managedPluginIds = null,
        CancellationToken ct = default);

    Task<ProviderSlotEntry> SetSlotEnabledAsync(
        ProviderSlotKind kind,
        int slotId,
        bool enabled,
        CancellationToken ct = default);

    Task<ProviderSlotEntry> CreateCustomValueScopeAsync(
        string displayName,
        CancellationToken ct = default);

    Task<ProviderSlotEntry> RenameCustomValueScopeAsync(
        int slotId,
        string displayName,
        CancellationToken ct = default);

    Task DeleteCustomValueScopeAsync(
        int slotId,
        CancellationToken ct = default);

    Task<ProviderSlotEntry> RebindLegacySlotsAsync(
        IReadOnlyList<ProviderSlotEntry> group,
        string targetPluginId,
        string targetDisplayName,
        CancellationToken ct = default);
}

public sealed record LoadedPluginInstance(
    PluginManifest Manifest,
    PluginIdentity Identity,
    string InstallDirectory,
    PluginLoadState State,
    PluginCapabilityFlags Capabilities,
    bool IsBuiltIn = false,
    string? ErrorMessage = null,
    IPluginAuthHttpContributor? AuthHttp = null,
    IPluginIdentityLookupContributor? IdentityLookup = null,
    IPluginEnhancerContributor? Enhancer = null,
    IPluginPlatformContributor? Platform = null,
    IPluginDownloaderContributor? Downloader = null,
    IReadOnlyList<IPluginSubscriptionContributor>? Subscriptions = null,
    IReadOnlyList<IPluginPostParserContributor>? PostParsers = null,
    IPluginWorkflowContributor? Workflow = null,
    IPluginUserscriptContributor? Userscript = null,
    IPluginActionHandler? ActionHandler = null);

public interface IPluginHostService
{
    bool IsInitialized { get; }

    Task InitializeAsync(CancellationToken ct = default);

    IReadOnlyList<PluginStatusSummary> GetPluginStatuses(string? locale = null);

    IReadOnlyList<PluginUiDescriptor> GetActiveUiDescriptors(string? locale = null);

    LoadedPluginInstance? TryGetLoadedPlugin(string pluginId);

    (Stream Stream, string ContentType)? OpenPluginIcon(string pluginId);

    Task<PluginStatusSummary> StagePackageAsync(Stream packageStream, CancellationToken ct = default);

    Task<PluginStatusSummary> SetPluginEnabledAsync(string pluginId, bool enabled, CancellationToken ct = default);

    Task StageUninstallAsync(string pluginId, bool deleteData = false, CancellationToken ct = default);

    IReadOnlyList<ProviderSlotEntry> GetMissingPluginSlots();

    Task<ProviderSlotEntry> RebindLegacySlotAsync(ProviderSlotKind kind, int legacySlotId, string targetPluginId,
        CancellationToken ct = default);

    Task<JsonElement?> InvokePluginActionAsync(string pluginId, string actionName, JsonElement payload,
        CancellationToken ct = default);

    Task<JsonElement> GetPluginOptionsAsync(string pluginId, CancellationToken ct = default);

    Task<JsonElement> SavePluginOptionsAsync(string pluginId, JsonElement options, CancellationToken ct = default);

    Task<IReadOnlyList<PluginFeedSource>> GetFeedsAsync(CancellationToken ct = default);

    Task<PluginFeedSource> AddFeedAsync(string url, string? name = null, CancellationToken ct = default);

    Task RemoveFeedAsync(string feedId, CancellationToken ct = default);

    Task<PluginFeedIndex> FetchFeedCatalogAsync(string feedId, CancellationToken ct = default);

    Task<PluginStatusSummary> InstallFromFeedAsync(string feedId, string pluginId, CancellationToken ct = default);
}

public interface IPlatformHoldingService
{
    Task<PlatformHoldingSearchResult> SearchAsync(PlatformHoldingSearchRequest request, CancellationToken ct = default);

    Task<PlatformHoldingViewModel?> GetByIdAsync(int id, CancellationToken ct = default);

    Task<PlatformHoldingViewModel?> GetBySourceKeyAsync(int sourceSlotId, string sourceKey, CancellationToken ct = default);

    Task<int> UpsertBatchFromPluginAsync(
        int sourceSlotId,
        string? pluginId,
        IReadOnlyList<PluginPlatformHoldingItem> items,
        CancellationToken ct = default);

    Task<int> SyncFromPluginAsync(
        int sourceSlotId,
        Func<int, int, Task>? onProgress = null,
        CancellationToken ct = default);

    Task<PlatformHoldingViewModel> SetHiddenAsync(int id, bool isHidden, CancellationToken ct = default);

    Task<PlatformHoldingViewModel> BindResourceAsync(int id, int? resourceId, string? localPath = null,
        CancellationToken ct = default);

    Task DeleteAsync(int id, CancellationToken ct = default);

    Task<JsonElement?> InvokeHoldingActionAsync(int id, string actionId, JsonElement? payload,
        CancellationToken ct = default);
}
