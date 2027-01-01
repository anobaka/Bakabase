using Bakabase.Modules.PluginHost.Abstractions.Services;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Bakabase.Plugin.Abstractions;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Storage;

/// <summary>
/// Optional host-supplied callbacks bridging <see cref="IPluginHostTools"/> to host media/archive engines
/// without coupling <c>Bakabase.Modules.PluginHost</c> to legacy business assemblies.
/// </summary>
public sealed class PluginHostToolsOptions
{
    public Func<string, PackageAccount?>? FindAccount { get; set; }
    public Func<bool, HttpMessageHandler>? BaseHttpHandlerFactory { get; set; }

    public Func<string, string, string, CancellationToken, Task>? MediaStreamMerger { get; set; }

    public Func<string, string, IReadOnlyList<string>?, CancellationToken, Task>? ArchiveExtractor { get; set; }
}

/// <summary>
/// Owns the physical directory structure under <c>{AppDataDirectory}/plugins/</c> and <c>{AppDataDirectory}/temp/plugins/</c>.
/// Separates read-only <c>installed/</c>, atomic <c>staging/</c>, and persistent <c>data/</c> trees.
/// </summary>
public sealed class PluginDirectoryLayout
{
    public string AppDataRoot { get; }
    public string PluginsRoot { get; }
    public string InstalledRoot { get; }
    public string StagingInstallRoot { get; }
    public string StagingUninstallRoot { get; }
    public string DataRoot { get; }
    public string TempRoot { get; }
    public string FeedsFilePath { get; }
    public string StateFilePath { get; }

    public PluginDirectoryLayout(string appDataDirectory)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(appDataDirectory);
        AppDataRoot = Path.GetFullPath(appDataDirectory);
        PluginsRoot = Path.Combine(AppDataRoot, "plugins");
        InstalledRoot = Path.Combine(PluginsRoot, "installed");
        StagingInstallRoot = Path.Combine(PluginsRoot, "staging", "install");
        StagingUninstallRoot = Path.Combine(PluginsRoot, "staging", "uninstall");
        DataRoot = Path.Combine(PluginsRoot, "data");
        TempRoot = Path.Combine(AppDataRoot, "temp", "plugins");
        FeedsFilePath = Path.Combine(PluginsRoot, "feeds.json");
        StateFilePath = Path.Combine(PluginsRoot, "host-state.json");
    }

    public void EnsureDirectories()
    {
        Directory.CreateDirectory(InstalledRoot);
        Directory.CreateDirectory(StagingInstallRoot);
        Directory.CreateDirectory(StagingUninstallRoot);
        Directory.CreateDirectory(DataRoot);
        Directory.CreateDirectory(TempRoot);
    }

    public string GetInstalledDirectory(string pluginId) =>
        EnsureContained(InstalledRoot, Path.Combine(InstalledRoot, PluginIdentity.Parse(pluginId).Id));

    public string GetStagingInstallDirectory(string pluginId) =>
        EnsureContained(StagingInstallRoot, Path.Combine(StagingInstallRoot, PluginIdentity.Parse(pluginId).Id));

    public string GetStagingUninstallMarkerPath(string pluginId) =>
        EnsureContained(StagingUninstallRoot,
            Path.Combine(StagingUninstallRoot, PluginIdentity.Parse(pluginId).Id + ".json"));

    public string GetDataDirectory(string pluginId) =>
        EnsureContained(DataRoot, Path.Combine(DataRoot, PluginIdentity.Parse(pluginId).Id));

    public string AllocatePluginTempDirectory(string pluginId, string? hint = null)
    {
        var pluginTempRoot = EnsureContained(TempRoot, Path.Combine(TempRoot, PluginIdentity.Parse(pluginId).Id));
        var safeHint = string.IsNullOrWhiteSpace(hint)
            ? "work"
            : new string(hint.Trim().Where(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_').Take(24).ToArray());
        if (string.IsNullOrEmpty(safeHint))
        {
            safeHint = "work";
        }

        var allocated = EnsureContained(pluginTempRoot, Path.Combine(pluginTempRoot, $"{safeHint}-{Guid.NewGuid():N}"));
        Directory.CreateDirectory(allocated);
        return allocated;
    }

    private static string EnsureContained(string parentDirectory, string candidatePath)
    {
        var fullParent = Path.GetFullPath(parentDirectory).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                         + Path.DirectorySeparatorChar;
        var fullCandidate = Path.GetFullPath(candidatePath);
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (!fullCandidate.StartsWith(fullParent, comparison))
        {
            throw new InvalidOperationException($"Resolved plugin path '{fullCandidate}' escapes '{fullParent}'.");
        }

        return fullCandidate;
    }

    public static async Task WriteJsonAtomicAsync<T>(string filePath, T payload, JsonSerializerOptions options,
        CancellationToken ct = default)
    {
        var dir = Path.GetDirectoryName(filePath)!;
        Directory.CreateDirectory(dir);
        var temp = Path.Combine(dir, $".{Path.GetFileName(filePath)}.{Guid.NewGuid():N}.tmp");
        try
        {
            await using (var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                await JsonSerializer.SerializeAsync(stream, payload, options, ct);
                await stream.FlushAsync(ct);
            }

            File.Move(temp, filePath, overwrite: true);
        }
        finally
        {
            if (File.Exists(temp))
            {
                File.Delete(temp);
            }
        }
    }

    public static string ComputePublicKeyFingerprint(string publicKey)
    {
        var normalized = publicKey.Trim();
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(normalized));
        return Convert.ToHexStringLower(hash);
    }
}

internal sealed class PluginHostLocalState
{
    [JsonPropertyName("disabledPlugins")]
    public HashSet<string> DisabledPlugins { get; set; } = new(StringComparer.Ordinal);

    [JsonPropertyName("pinnedKeyFingerprints")]
    public Dictionary<string, string> PinnedKeyFingerprints { get; set; } = new(StringComparer.Ordinal);
}

internal sealed record StagedUninstallMarker(
    [property: JsonPropertyName("pluginId")] string PluginId,
    [property: JsonPropertyName("deleteData")] bool DeleteData);

internal sealed class DefaultPluginHostTools(
    string pluginId,
    PluginDirectoryLayout layout,
    IHttpClientFactory? httpClientFactory,
    PluginHostToolsOptions? options) : IPluginHostTools
{
    internal PackageAccount? Account => options?.FindAccount?.Invoke(pluginId);

    public HttpClient CreateHttpClient(DelegatingHandler? pluginHandler = null, bool useProxy = true)
    {
        if (pluginHandler == null && httpClientFactory != null && useProxy)
        {
            return httpClientFactory.CreateClient($"BakabasePlugin:{pluginId}");
        }

        var inner = options?.BaseHttpHandlerFactory != null
            ? options.BaseHttpHandlerFactory(useProxy)
            : new SocketsHttpHandler { UseProxy = useProxy };

        if (pluginHandler == null)
        {
            return new HttpClient(inner, disposeHandler: true);
        }

        pluginHandler.InnerHandler ??= inner;
        return new HttpClient(pluginHandler, disposeHandler: true);
    }

    public string AllocateTempDirectory(string? hint = null) =>
        layout.AllocatePluginTempDirectory(pluginId, hint);

    public Task MergeMediaStreamsAsync(
        string videoPath,
        string audioPath,
        string outputPath,
        CancellationToken ct = default)
    {
        if (options?.MediaStreamMerger == null)
        {
            throw new NotSupportedException("Media stream merging is not configured in the current plugin host.");
        }

        return options.MediaStreamMerger(videoPath, audioPath, outputPath, ct);
    }

    public Task ExtractArchiveAsync(
        string archivePath,
        string destinationDirectory,
        IReadOnlyList<string>? candidatePasswords = null,
        CancellationToken ct = default)
    {
        if (options?.ArchiveExtractor == null)
        {
            throw new NotSupportedException("Archive extraction is not configured in the current plugin host.");
        }

        return options.ArchiveExtractor(archivePath, destinationDirectory, candidatePasswords, ct);
    }
}

internal sealed class PluginHostContext : IPluginHostContext
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    public string PluginId { get; }
    public string InstallDirectory { get; }
    public string DataDirectory { get; }
    public string OptionsFilePath { get; }
    public string StateDatabasePath { get; }
    public ILoggerFactory LoggerFactory { get; }
    public IPluginHostTools Tools { get; }

    public PluginHostContext(
        string pluginId,
        string installDirectory,
        string dataDirectory,
        ILoggerFactory loggerFactory,
        IPluginHostTools tools)
    {
        PluginId = pluginId;
        InstallDirectory = installDirectory;
        DataDirectory = dataDirectory;
        OptionsFilePath = Path.Combine(dataDirectory, "options.json");
        StateDatabasePath = Path.Combine(dataDirectory, "state.db");
        LoggerFactory = loggerFactory;
        Tools = tools;
    }

    public async Task<JsonDocument?> ReadOptionsJsonAsync(CancellationToken ct = default)
    {
        var account = (Tools as DefaultPluginHostTools)?.Account;
        if (account == null)
        {
            if (!File.Exists(OptionsFilePath)) return null;
            await using var stream = File.OpenRead(OptionsFilePath);
            return await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        }

        // The existing account editor owns the session. Read it live, including sign-out,
        // so a previously imported credential cannot override an explicit removal.
        var properties = new Dictionary<string, JsonElement>(StringComparer.OrdinalIgnoreCase);
        if (File.Exists(OptionsFilePath))
        {
            await using var stream = File.OpenRead(OptionsFilePath);
            using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
            if (doc.RootElement.ValueKind == JsonValueKind.Object)
                foreach (var item in doc.RootElement.EnumerateObject())
                    properties[item.Name] = item.Value.Clone();
        }
        properties["cookie"] = JsonSerializer.SerializeToElement(account.ReadCookie());
        return JsonSerializer.SerializeToDocument(properties);
    }

    public Task WriteOptionsJsonAsync(JsonElement options, CancellationToken ct = default)
    {
        Directory.CreateDirectory(DataDirectory);
        return PluginDirectoryLayout.WriteJsonAtomicAsync(OptionsFilePath, options, JsonOptions, ct);
    }
}

internal static class LegacyOptionsClaimer
{
    /// <summary>
    /// One-way, non-destructive migration of historical options JSON into a plugin's isolated
    /// <c>plugins/data/{pluginId}/options.json</c> when the plugin declares <c>legacyOptionsJsonKey</c>
    /// and its private options file has not been created yet.
    /// </summary>
    public static async Task TrySeedFromLegacyOptionsAsync(
        PluginDirectoryLayout layout,
        string pluginId,
        string? legacyOptionsJsonKey,
        ILogger logger,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(legacyOptionsJsonKey))
        {
            return;
        }

        var dataDir = layout.GetDataDirectory(pluginId);
        var targetOptionsPath = Path.Combine(dataDir, "options.json");
        if (File.Exists(targetOptionsPath))
        {
            return;
        }

        if (!Directory.Exists(layout.AppDataRoot))
        {
            return;
        }

        foreach (var candidateFile in EnumerateCandidateOptionFiles(layout.AppDataRoot))
        {
            try
            {
                await using var stream = new FileStream(candidateFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
                if (stream.Length is 0 or > 4 * 1024 * 1024)
                {
                    continue;
                }

                using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
                if (doc.RootElement.ValueKind != JsonValueKind.Object)
                {
                    continue;
                }

                if (TryFindPropertyIgnoreCase(doc.RootElement, legacyOptionsJsonKey, out var section) &&
                    section.ValueKind == JsonValueKind.Object)
                {
                    Directory.CreateDirectory(dataDir);
                    await PluginDirectoryLayout.WriteJsonAtomicAsync(
                        targetOptionsPath,
                        section,
                        new JsonSerializerOptions { WriteIndented = true },
                        ct);
                    logger.LogInformation(
                        "Seeded private options for plugin {PluginId} from legacy key '{LegacyKey}' in {SourceFile}",
                        pluginId, legacyOptionsJsonKey, Path.GetFileName(candidateFile));
                    return;
                }
            }
            catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
            {
                // Ignore unrelated or malformed JSON files in AppData.
            }
        }
    }

    private static IEnumerable<string> EnumerateCandidateOptionFiles(string appDataRoot)
    {
        var configsDir = Path.Combine(appDataRoot, "configs");
        if (Directory.Exists(configsDir))
        {
            foreach (var file in Directory.EnumerateFiles(configsDir, "*.json", SearchOption.TopDirectoryOnly))
            {
                yield return file;
            }
        }

        foreach (var file in Directory.EnumerateFiles(appDataRoot, "*.json", SearchOption.TopDirectoryOnly))
        {
            var name = Path.GetFileName(file);
            if (!name.StartsWith(".bakabase", StringComparison.OrdinalIgnoreCase))
            {
                yield return file;
            }
        }
    }

    private static bool TryFindPropertyIgnoreCase(JsonElement obj, string key, out JsonElement value)
    {
        foreach (var prop in obj.EnumerateObject())
        {
            if (string.Equals(prop.Name, key, StringComparison.OrdinalIgnoreCase))
            {
                value = prop.Value;
                return true;
            }
        }

        value = default;
        return false;
    }
}
