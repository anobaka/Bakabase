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
    Actions = 1 << 7,
    IdentityLookup = 1 << 8,
    Workflow = 1 << 9
}

/// <summary>
/// Generic atomic host utilities injected into plugins so site-internal multi-step sub-flows
/// (DASH audio/video muxing, split archive extraction, proxy-routed HTTP, AppData-scoped scratch folders)
/// stay encapsulated inside the plugin without referencing host business assemblies.
/// </summary>
public interface IPluginHostTools
{
    HttpClient CreateHttpClient(DelegatingHandler? pluginHandler = null, bool useProxy = true);

    string AllocateTempDirectory(string? hint = null);

    Task MergeMediaStreamsAsync(
        string videoPath,
        string audioPath,
        string outputPath,
        CancellationToken ct = default);

    Task ExtractArchiveAsync(
        string archivePath,
        string destinationDirectory,
        IReadOnlyList<string>? candidatePasswords = null,
        CancellationToken ct = default);
}

/// <summary>
/// Host-provided context scoped to a single plugin instance. All writable paths reside under
/// <c>AppData/plugins/data/{pluginId}/</c> (or <c>AppData/temp/plugins/{pluginId}/</c>) so install directories remain strictly read-only.
/// </summary>
public interface IPluginHostContext
{
    string PluginId { get; }
    string InstallDirectory { get; }
    string DataDirectory { get; }
    string OptionsFilePath { get; }
    string StateDatabasePath { get; }
    ILoggerFactory LoggerFactory { get; }
    IPluginHostTools Tools { get; }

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
    Task OnOptionsUpdatedAsync(JsonElement options, CancellationToken ct = default) => Task.CompletedTask;
}

public sealed record PluginExternalIdentityDetail(
    string SourceKey,
    string Title,
    IReadOnlyList<string>? CoverUrls = null);

public interface IPluginIdentityLookupContributor
{
    Task<PluginExternalIdentityDetail?> LookupIdentityAsync(string sourceKey, CancellationToken ct = default);

    bool TryParseSharedUrl(Uri url, out string sourceKey)
    {
        sourceKey = string.Empty;
        return false;
    }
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

public enum PluginFetchHandoffKind
{
    LocalFiles = 1,
    TorrentMetadata = 2,
    SharedLinks = 3,
    Suspended = 4,
    Refused = 5
}

public sealed record PluginSharedLinkCandidate(
    string Url,
    string? AccessCode = null,
    string? Label = null);

/// <summary>
/// Standardized 4-way handoff artifact (+ refusal) returned by a platform fetch step to the host's
/// generic Acquisition state machine so Core needs zero site-specific flow branches.
/// </summary>
public sealed record PluginFetchHandoff
{
    public PluginFetchHandoffKind Kind { get; init; }
    public string? LocalDirectory { get; init; }
    public IReadOnlyList<string>? Files { get; init; }
    public byte[]? TorrentBytes { get; init; }
    public string? MagnetOrTorrentUrl { get; init; }
    public IReadOnlyList<PluginSharedLinkCandidate>? SharedLinks { get; init; }
    public IReadOnlyList<string>? CandidatePasswords { get; init; }
    public string? WaitNote { get; init; }
    public string? ResumeToken { get; init; }
    public string? RefusalReason { get; init; }

    public static PluginFetchHandoff FromLocalDirectory(string directory, IReadOnlyList<string>? files = null) => new()
    {
        Kind = PluginFetchHandoffKind.LocalFiles,
        LocalDirectory = directory,
        Files = files
    };

    public static PluginFetchHandoff FromTorrent(byte[]? torrentBytes = null, string? magnetOrTorrentUrl = null) => new()
    {
        Kind = PluginFetchHandoffKind.TorrentMetadata,
        TorrentBytes = torrentBytes,
        MagnetOrTorrentUrl = magnetOrTorrentUrl
    };

    public static PluginFetchHandoff FromSharedLinks(
        IReadOnlyList<PluginSharedLinkCandidate> links,
        IReadOnlyList<string>? candidatePasswords = null) => new()
    {
        Kind = PluginFetchHandoffKind.SharedLinks,
        SharedLinks = links,
        CandidatePasswords = candidatePasswords
    };

    public static PluginFetchHandoff Suspend(string? waitNote = null, string? resumeToken = null) => new()
    {
        Kind = PluginFetchHandoffKind.Suspended,
        WaitNote = waitNote,
        ResumeToken = resumeToken
    };

    public static PluginFetchHandoff Refuse(string reason) => new()
    {
        Kind = PluginFetchHandoffKind.Refused,
        RefusalReason = reason
    };
}

public sealed record PluginPlatformHoldingItem(
    string SourceKey,
    string Title,
    string? AccountKey = null,
    string? Subtitle = null,
    string? Category = null,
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

    Task<IReadOnlyList<(string Code, string Message)>> ValidateFetchAsync(string sourceKey, CancellationToken ct = default) =>
        Task.FromResult<IReadOnlyList<(string, string)>>([]);

    Task<PluginFetchHandoff> FetchHoldingAsync(
        string sourceKey,
        string workingDirectory,
        Func<int, string?, Task>? onProgress = null,
        CancellationToken ct = default) =>
        Task.FromResult(PluginFetchHandoff.Refuse("Platform does not support fetching files."));

    Task OnResourceMovedAsync(string sourceKey, string oldPath, string newPath, CancellationToken ct = default) =>
        Task.CompletedTask;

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
    PluginFormSchema? InputSchema = null)
{
    /// <summary>
    /// Numeric task type persisted by the site queue. Set when the package supplies a
    /// runtime adapter for multi-step transfers, checkpointing and post-processing.
    /// </summary>
    public int? TaskType { get; init; }
}

public interface IPluginDownloaderContributor
{
    IReadOnlyList<PluginDownloaderTaskTypeDescriptor> TaskTypes { get; }
    /// <summary>For plugins producing direct HTTP or torrent intents without a queue adapter.</summary>
    Task<IReadOnlyList<PluginDownloadIntentItem>> ResolveDownloadIntentsAsync(
        string taskKind, JsonElement input, CancellationToken ct = default) =>
        throw new NotSupportedException("This task requires the plugin's runtime download adapter.");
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
    string? AiPromptSupplement = null,
    IReadOnlyList<PluginSharedLinkCandidate>? StructuredLinks = null,
    IReadOnlyList<string>? CandidatePasswords = null);

public interface IPluginPostParserContributor
{
    int Priority => 0;
    bool CanHandleUrl(Uri url);
    Task<PluginParsedPost> FetchPostAsync(Uri url, CancellationToken ct = default);
}

public sealed record PluginWorkflowItemTypeDescriptor(
    string TypeId,
    string Label,
    string? JsonSchema = null);

public sealed record PluginWorkflowActivityDescriptor(
    string ActivityId,
    string Label,
    string? InputTypeId,
    string? OutputTypeId,
    PluginFormSchema? ConfigSchema = null,
    string? Description = null);

public interface IPluginWorkflowContributor
{
    IReadOnlyList<PluginWorkflowItemTypeDescriptor> ItemTypes => [];
    IReadOnlyList<PluginWorkflowActivityDescriptor> Activities { get; }

    Task<IReadOnlyList<JsonElement>> ExecuteActivityAsync(
        string activityId,
        JsonElement inputItem,
        JsonElement? config,
        CancellationToken ct = default);
}

public sealed record PluginUserscriptContribution(
    IReadOnlyList<string> MatchPatterns,
    IReadOnlyList<string> ConnectHosts,
    string ModuleJavaScript);

public interface IPluginUserscriptContributor
{
    // Page-origin requests are opt-in. Metadata match patterns and extension
    // connect grants never implicitly authorize calls to the Service.
    IReadOnlyList<string> AllowedPageOrigins => [];

    Task<PluginUserscriptContribution?> GetUserscriptContributionAsync(CancellationToken ct = default);
}

public interface IPluginActionHandler
{
    Task<JsonElement?> InvokeActionAsync(string actionName, JsonElement payload, CancellationToken ct = default);
}

public interface IPluginRegistrationBuilder
{
    IPluginRegistrationBuilder AddAuthHttp(IPluginAuthHttpContributor contributor);
    IPluginRegistrationBuilder AddIdentityLookup(IPluginIdentityLookupContributor contributor);
    IPluginRegistrationBuilder AddEnhancer(IPluginEnhancerContributor contributor);
    IPluginRegistrationBuilder AddPlatform(IPluginPlatformContributor contributor);
    IPluginRegistrationBuilder AddDownloader(IPluginDownloaderContributor contributor);
    IPluginRegistrationBuilder AddSubscription(IPluginSubscriptionContributor contributor);
    IPluginRegistrationBuilder AddPostParser(IPluginPostParserContributor contributor);
    IPluginRegistrationBuilder AddWorkflow(IPluginWorkflowContributor contributor);
    IPluginRegistrationBuilder AddUserscript(IPluginUserscriptContributor contributor);
    IPluginRegistrationBuilder AddActionHandler(IPluginActionHandler handler);
}

/// <summary>
/// Entry point implemented by both built-in plugins and external <c>.bkp</c> plugin assemblies.
/// </summary>
public interface IBakabasePlugin
{
    void Register(IPluginRegistrationBuilder builder, IPluginHostContext context);
}
