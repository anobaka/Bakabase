using System.Text.Json;
using Bakabase.Plugin.Abstractions.Schema;
using Microsoft.Extensions.Logging;

namespace Bakabase.Plugin.Abstractions;

[Flags]
public enum PluginCapabilityFlags
{
    None = 0,
    AuthHttp = 1 << 0,
    Enhancer = 1 << 1,
    PlatformHoldings = 1 << 2,
    Downloader = 1 << 3,
    Subscription = 1 << 4,
    PostParser = 1 << 5,
    Userscript = 1 << 6,
    Actions = 1 << 7
}

/// <summary>
/// Host-provided context scoped to a single plugin instance. All writable paths reside under
/// <c>AppData/plugins/data/{pluginId}/</c> so install directories remain strictly read-only.
/// </summary>
public interface IPluginHostContext
{
    string PluginId { get; }
    string InstallDirectory { get; }
    string DataDirectory { get; }
    string OptionsFilePath { get; }
    string StateDatabasePath { get; }
    ILoggerFactory LoggerFactory { get; }

    Task<JsonDocument?> ReadOptionsJsonAsync(CancellationToken ct = default);
    Task WriteOptionsJsonAsync(JsonElement options, CancellationToken ct = default);
}

public sealed record PluginCookieValidationResult(bool IsValid, string? AccountName = null, string? ErrorMessage = null);

public interface IPluginAuthHttpContributor
{
    bool SupportsProxy { get; }
    string? CookieCaptureStartUrl => null;
    PluginFormSchema? ConfigurationSchema => null;
    DelegatingHandler? CreateHttpMessageHandler() => null;
    Task<PluginCookieValidationResult> ValidateCookieAsync(string cookie, CancellationToken ct = default);
}

public sealed record PluginEnhancerTargetDescriptor(
    string Key,
    string Label,
    bool IsMultiple = false,
    string? Description = null);

public sealed record PluginEnhanceRequest(
    string KeywordOrPath,
    string? ExternalId,
    JsonElement? Options);

public sealed record PluginEnhancedFieldValue(string TargetKey, JsonElement Value);

public sealed record PluginEnhanceResult(
    string? MatchedExternalId,
    IReadOnlyList<PluginEnhancedFieldValue> Values,
    IReadOnlyList<string>? Logs = null);

public interface IPluginEnhancerContributor
{
    bool RequiresLocalFiles => false;
    IReadOnlyList<PluginEnhancerTargetDescriptor> Targets { get; }
    PluginFormSchema? OptionsSchema => null;
    Task<PluginEnhanceResult> EnhanceAsync(PluginEnhanceRequest request, CancellationToken ct = default);
}

public sealed record PluginPlatformHoldingItem(
    string SourceKey,
    string Title,
    string? AccountKey = null,
    string? LocalPath = null,
    IReadOnlyList<string>? CoverUrls = null,
    DateTime? PurchasedAtUtc = null,
    JsonElement? Attributes = null);

public interface IPluginPlatformContributor
{
    bool CanFetchFiles { get; }
    PluginHoldingTableSchema? HoldingTableSchema => null;
    Task<IReadOnlyList<PluginPlatformHoldingItem>> EnumerateHoldingsAsync(CancellationToken ct = default);
    Task<string?> DetectLocalPathAsync(string sourceKey, CancellationToken ct = default);
    Task<JsonElement?> ExecuteHoldingActionAsync(string sourceKey, string actionId, JsonElement? payload,
        CancellationToken ct = default) => Task.FromResult<JsonElement?>(null);
}

public sealed record PluginDownloadIntentItem(
    string Url,
    string? RelativeFilePath = null,
    IReadOnlyDictionary<string, string>? Headers = null,
    byte[]? TorrentBytes = null);

public sealed record PluginDownloaderTaskTypeDescriptor(
    string Kind,
    string Label,
    PluginFormSchema? InputSchema = null);

public interface IPluginDownloaderContributor
{
    IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; }
    Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind, JsonElement input, CancellationToken ct = default);
}

public sealed record PluginSubscriptionItem(
    string ExternalId,
    string Title,
    string? SourceUrl = null,
    IReadOnlyList<string>? CoverUrls = null,
    DateTime? PublishedAtUtc = null);

public interface IPluginSubscriptionContributor
{
    string Kind { get; }
    string Label { get; }
    PluginFormSchema? TargetSchema => null;
    Task<(bool IsValid, string? ErrorMessage)> ValidateTargetAsync(JsonElement target, CancellationToken ct = default);
    Task<IReadOnlyList<PluginSubscriptionItem>> PollAsync(JsonElement target, CancellationToken ct = default);
}

public sealed record PluginParsedPost(
    string ExternalId,
    string Title,
    string BodyText,
    IReadOnlyList<string> ExtractedLinks,
    string? AiPromptSupplement = null);

public interface IPluginPostParserContributor
{
    int Priority => 0;
    bool CanHandleUrl(Uri url);
    Task<PluginParsedPost> FetchPostAsync(Uri url, CancellationToken ct = default);
}

public sealed record PluginUserscriptContribution(
    IReadOnlyList<string> MatchPatterns,
    IReadOnlyList<string> ConnectHosts,
    string ModuleJavaScript);

public interface IPluginUserscriptContributor
{
    Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default);
}

public interface IPluginActionHandler
{
    Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default);
}

public interface IPluginRegistrationBuilder
{
    IPluginRegistrationBuilder AddAuthHttp(IPluginAuthHttpContributor contributor);
    IPluginRegistrationBuilder AddEnhancer(IPluginEnhancerContributor contributor);
    IPluginRegistrationBuilder AddPlatform(IPluginPlatformContributor contributor);
    IPluginRegistrationBuilder AddDownloader(IPluginDownloaderContributor contributor);
    IPluginRegistrationBuilder AddSubscription(IPluginSubscriptionContributor contributor);
    IPluginRegistrationBuilder AddPostParser(IPluginPostParserContributor contributor);
    IPluginRegistrationBuilder AddUserscript(IPluginUserscriptContributor contributor);
    IPluginRegistrationBuilder AddActionHandler(IPluginActionHandler handler);
}

/// <summary>
/// Entry point implemented by a <c>.bkp</c> plugin assembly.
/// </summary>
public interface IBakabasePlugin
{
    void Register(IPluginRegistrationBuilder builder, IPluginHostContext context);
}
