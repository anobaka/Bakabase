using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Plugin.Abstractions;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Storage;

/// <summary>
/// Owns the physical directory structure under <c>{AppDataDirectory}/plugins/</c>.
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
        FeedsFilePath = Path.Combine(PluginsRoot, "feeds.json");
        StateFilePath = Path.Combine(PluginsRoot, "host-state.json");
    }

    public void EnsureDirectories()
    {
        Directory.CreateDirectory(InstalledRoot);
        Directory.CreateDirectory(StagingInstallRoot);
        Directory.CreateDirectory(StagingUninstallRoot);
        Directory.CreateDirectory(DataRoot);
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

    private static string EnsureContained(string parentDirectory, string candidatePath)
    {
        var fullParent = Path.GetFullPath(parentDirectory).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                         + Path.DirectorySeparatorChar;
        var fullCandidate = Path.GetFullPath(candidatePath);
        if (!fullCandidate.StartsWith(fullParent, StringComparison.Ordinal))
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

    public PluginHostContext(string pluginId, string installDirectory, string dataDirectory, ILoggerFactory loggerFactory)
    {
        PluginId = pluginId;
        InstallDirectory = installDirectory;
        DataDirectory = dataDirectory;
        OptionsFilePath = Path.Combine(dataDirectory, "options.json");
        StateDatabasePath = Path.Combine(dataDirectory, "state.db");
        LoggerFactory = loggerFactory;
    }

    public async Task<JsonDocument?> ReadOptionsJsonAsync(CancellationToken ct = default)
    {
        if (!File.Exists(OptionsFilePath))
        {
            return null;
        }

        await using var stream = new FileStream(OptionsFilePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        return await JsonDocument.ParseAsync(stream, cancellationToken: ct);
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
