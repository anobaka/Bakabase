using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Modules.PluginHost.Abstractions.Services;

public interface IProviderSlotRegistry
{
    Task InitializeAsync(CancellationToken ct = default);

    IReadOnlyList<ProviderSlotEntry> GetAllSlots(ProviderSlotKind? kind = null);

    ProviderSlotEntry ResolveBySlotId(ProviderSlotKind kind, int slotId);

    ProviderSlotEntry? TryGetByPluginId(ProviderSlotKind kind, string pluginId);

    Task<IReadOnlyList<ProviderSlotEntry>> EnsurePluginSlotsAsync(
        PluginManifest manifest,
        PluginCapabilityFlags capabilities,
        CancellationToken ct = default);

    Task SetActivePluginsAsync(IReadOnlySet<string> activePluginIds,
        IReadOnlyDictionary<string, string>? latestDisplayNames = null,
        CancellationToken ct = default);

    Task<ProviderSlotEntry> RebindLegacySlotAsync(
        ProviderSlotKind kind,
        int legacySlotId,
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
    string? ErrorMessage = null,
    IPluginAuthHttpContributor? AuthHttp = null,
    IPluginEnhancerContributor? Enhancer = null,
    IPluginPlatformContributor? Platform = null,
    IPluginDownloaderContributor? Downloader = null,
    IReadOnlyList<IPluginSubscriptionContributor>? Subscriptions = null,
    IReadOnlyList<IPluginPostParserContributor>? PostParsers = null,
    IPluginUserscriptContributor? Userscript = null,
    IPluginActionHandler? ActionHandler = null);

public interface IPluginHostService
{
    Task InitializeAsync(CancellationToken ct = default);

    IReadOnlyList<PluginStatusSummary> GetPluginStatuses(string? locale = null);

    IReadOnlyList<PluginUiDescriptor> GetActiveUiDescriptors(string? locale = null);

    LoadedPluginInstance? TryGetLoadedPlugin(string pluginId);

    (Stream Stream, string ContentType)? OpenPluginIcon(string pluginId);

    Task<PluginStatusSummary> StagePackageAsync(Stream packageStream, CancellationToken ct = default);

    Task<PluginStatusSummary> SetPluginEnabledAsync(string pluginId, bool enabled, CancellationToken ct = default);

    Task StageUninstallAsync(string pluginId, bool deleteData = false, CancellationToken ct = default);

    Task<ProviderSlotEntry> RebindLegacySlotAsync(ProviderSlotKind kind, int legacySlotId, string targetPluginId,
        CancellationToken ct = default);

    Task<JsonElement?> InvokePluginActionAsync(string pluginId, string actionName, JsonElement payload,
        CancellationToken ct = default);

    Task<IReadOnlyList<PluginFeedSource>> GetFeedsAsync(CancellationToken ct = default);

    Task<PluginFeedSource> AddFeedAsync(string url, string? name = null, CancellationToken ct = default);

    Task RemoveFeedAsync(string feedId, CancellationToken ct = default);

    Task<PluginFeedIndex> FetchFeedCatalogAsync(string feedId, CancellationToken ct = default);

    Task<PluginStatusSummary> InstallFromFeedAsync(string feedId, string pluginId, CancellationToken ct = default);
}
