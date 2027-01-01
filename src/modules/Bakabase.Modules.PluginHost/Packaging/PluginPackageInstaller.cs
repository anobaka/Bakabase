using System.IO.Compression;
using System.Text.Json;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Packaging;

/// <summary>
/// Validates, extracts, stages, and atomically reconciles <c>.bkp</c> plugin packages.
/// Never overwrites active DLLs inside <c>installed/</c> while assemblies may be locked by the OS.
/// </summary>
public sealed class PluginPackageInstaller
{
    public const string ManifestFileName = "plugin.json";
    public const int MaxArchiveEntries = 512;
    public const long MaxUncompressedBytes = 100L * 1024 * 1024;
    private const int UnixSymlinkFileTypeMask = 0xF000;
    private const int UnixSymlinkFileType = 0xA000;

    private static readonly HashSet<string> AllowedIconExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".svg", ".webp", ".jpg", ".jpeg", ".ico"
    };

    private static readonly JsonSerializerOptions ManifestJsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private readonly PluginDirectoryLayout _layout;
    private readonly ILogger _logger;

    public PluginPackageInstaller(PluginDirectoryLayout layout, ILogger logger)
    {
        _layout = layout;
        _logger = logger;
    }

    public static async Task<PluginManifest> ReadManifestFileAsync(string manifestPath, CancellationToken ct = default)
    {
        await using var stream = new FileStream(manifestPath, FileMode.Open, FileAccess.Read, FileShare.Read);
        var manifest = await JsonSerializer.DeserializeAsync<PluginManifest>(stream, ManifestJsonOptions, ct)
                       ?? throw new InvalidDataException("plugin.json deserialized to null.");
        ValidateManifest(manifest);
        return manifest;
    }

    public static void ValidateManifest(PluginManifest manifest, bool requireEntryFile = true)
    {
        ArgumentNullException.ThrowIfNull(manifest);

        if (!PluginIdentity.TryParse(manifest.Id, out _))
        {
            throw new InvalidDataException(
                $"Invalid plugin id '{manifest.Id}'. Expected lowercase '{{publisher}}.{{slug}}'.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Name) || manifest.Name.Length > 120)
        {
            throw new InvalidDataException("Plugin 'name' is required and must not exceed 120 characters.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Version) || manifest.Version.Length > 64)
        {
            throw new InvalidDataException("Plugin 'version' is required.");
        }

        if (!PluginContractVersion.IsCompatible(manifest.ApiVersion))
        {
            throw new InvalidDataException(
                $"Plugin apiVersion '{manifest.ApiVersion}' is incompatible with host contract '{PluginContractVersion.Current}'.");
        }

        if (manifest.IntegrationFile != null &&
            (manifest.RuntimeKind != PluginRuntimeKind.DotNetAssembly ||
             manifest.IntegrationFile != $"Bakabase.Integrations.{PluginIdentity.Parse(manifest.Id).Slug}.dll" ||
             manifest.IntegrationFile.Equals(manifest.EntryFile, StringComparison.OrdinalIgnoreCase)))
            throw new InvalidDataException("Invalid managed integration file.");

        if (requireEntryFile || !string.IsNullOrWhiteSpace(manifest.EntryFile))
        {
            if (string.IsNullOrWhiteSpace(manifest.EntryFile))
            {
                throw new InvalidDataException("Plugin 'entryFile' is required.");
            }

            if (manifest.RuntimeKind == PluginRuntimeKind.DotNetAssembly &&
                !manifest.EntryFile.EndsWith(".dll", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("DotNetAssembly plugins must declare a '.dll' entryFile.");
            }

            if (manifest.RuntimeKind == PluginRuntimeKind.JavaScriptRule &&
                !manifest.EntryFile.EndsWith(".js", StringComparison.OrdinalIgnoreCase) &&
                !manifest.EntryFile.EndsWith(".mjs", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("JavaScriptRule plugins must declare a '.js' or '.mjs' entryFile.");
            }
        }

        if (manifest.LegacyBindings != null)
        {
            foreach (var (kind, slotId) in manifest.LegacyBindings.EnumerateSlotClaims())
            {
                if (slotId is < 1 or > 9999)
                {
                    throw new InvalidDataException(
                        $"Legacy slot claim {kind}={slotId} is out of the historical 1..9999 range.");
                }
            }
        }
    }

    internal async Task<(PluginManifest Manifest, string? KeyFingerprint)> StagePackageStreamAsync(
        Stream archiveStream,
        IReadOnlyDictionary<string, string> pinnedKeyFingerprints,
        CancellationToken ct = default)
    {
        _layout.EnsureDirectories();
        var tempExtractDir = Path.Combine(_layout.PluginsRoot, "staging", $".unpack-{Guid.NewGuid():N}");
        Directory.CreateDirectory(tempExtractDir);
        try
        {
            ExtractSafeZip(archiveStream, tempExtractDir);

            var manifestPath = Path.Combine(tempExtractDir, ManifestFileName);
            if (!File.Exists(manifestPath))
            {
                throw new InvalidDataException($"Package is missing root '{ManifestFileName}'.");
            }

            var manifest = await ReadManifestFileAsync(manifestPath, ct);

            var entryPath = PluginLoader.ResolveContainedFile(tempExtractDir, manifest.EntryFile);
            if (entryPath == null || !File.Exists(entryPath))
            {
                throw new InvalidDataException($"Declared entryFile '{manifest.EntryFile}' is missing from the package.");
            }

            if (manifest.IntegrationFile != null && !File.Exists(Path.Combine(tempExtractDir, manifest.IntegrationFile)))
                throw new InvalidDataException("The required integration assembly is missing.");

            if (!string.IsNullOrWhiteSpace(manifest.IconFile))
            {
                var iconPath = PluginLoader.ResolveContainedFile(tempExtractDir, manifest.IconFile);
                if (iconPath == null || !File.Exists(iconPath))
                {
                    throw new InvalidDataException($"Declared iconFile '{manifest.IconFile}' is missing from the package.");
                }

                var ext = Path.GetExtension(iconPath);
                if (!AllowedIconExtensions.Contains(ext))
                {
                    throw new InvalidDataException($"Unsupported iconFile extension '{ext}'.");
                }
            }

            // Publisher public-key pinning: prevents a malicious package from spoofing an existing
            // plugin ID and inheriting its private data/{pluginId}/options.json (cookies/credentials).
            var incomingFingerprint = !string.IsNullOrWhiteSpace(manifest.PublicKey)
                ? PluginDirectoryLayout.ComputePublicKeyFingerprint(manifest.PublicKey)
                : null;

            if (pinnedKeyFingerprints.TryGetValue(manifest.Id, out var existingFingerprint))
            {
                if (!string.Equals(existingFingerprint, incomingFingerprint, StringComparison.Ordinal))
                {
                    throw new InvalidOperationException(
                        $"Publisher public key mismatch for '{manifest.Id}'. Refusing to overwrite a pinned plugin with an unsigned or differently signed package.");
                }
            }

            // Cancel any pending uninstall marker for the same plugin ID.
            var uninstallMarker = _layout.GetStagingUninstallMarkerPath(manifest.Id);
            if (File.Exists(uninstallMarker))
            {
                File.Delete(uninstallMarker);
            }

            var stagingTarget = _layout.GetStagingInstallDirectory(manifest.Id);
            if (Directory.Exists(stagingTarget))
            {
                Directory.Delete(stagingTarget, recursive: true);
            }

            Directory.Move(tempExtractDir, stagingTarget);
            return (manifest, incomingFingerprint);
        }
        finally
        {
            if (Directory.Exists(tempExtractDir))
            {
                Directory.Delete(tempExtractDir, recursive: true);
            }
        }
    }

    /// <summary>
    /// Applies pending uninstall markers and staged installs before any <see cref="PluginLoadContext"/>
    /// opens files under <c>installed/</c>.
    /// </summary>
    internal async Task ReconcileStagedOperationsAsync(PluginHostLocalState state, CancellationToken ct = default)
    {
        _layout.EnsureDirectories();
        var stateDirty = false;

        foreach (var markerFile in Directory.EnumerateFiles(_layout.StagingUninstallRoot, "*.json"))
        {
            try
            {
                await using var stream = new FileStream(markerFile, FileMode.Open, FileAccess.Read, FileShare.Read);
                var marker = await JsonSerializer.DeserializeAsync<StagedUninstallMarker>(stream, ManifestJsonOptions, ct);
                if (marker != null && PluginIdentity.IsValid(marker.PluginId))
                {
                    var installedDir = _layout.GetInstalledDirectory(marker.PluginId);
                    if (Directory.Exists(installedDir))
                    {
                        Directory.Delete(installedDir, recursive: true);
                    }

                    var stagedInstallDir = _layout.GetStagingInstallDirectory(marker.PluginId);
                    if (Directory.Exists(stagedInstallDir))
                    {
                        Directory.Delete(stagedInstallDir, recursive: true);
                    }

                    if (marker.DeleteData)
                    {
                        var dataDir = _layout.GetDataDirectory(marker.PluginId);
                        if (Directory.Exists(dataDir))
                        {
                            Directory.Delete(dataDir, recursive: true);
                        }

                        stateDirty |= state.PinnedKeyFingerprints.Remove(marker.PluginId);
                    }

                    stateDirty |= state.DisabledPlugins.Remove(marker.PluginId);
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to reconcile staged uninstall marker {MarkerFile}", markerFile);
            }
            finally
            {
                File.Delete(markerFile);
            }
        }

        foreach (var stagedDir in Directory.EnumerateDirectories(_layout.StagingInstallRoot))
        {
            var dirName = Path.GetFileName(stagedDir);
            if (dirName.StartsWith('.'))
            {
                continue;
            }

            try
            {
                var manifestPath = Path.Combine(stagedDir, ManifestFileName);
                var manifest = await ReadManifestFileAsync(manifestPath, ct);
                var targetDir = _layout.GetInstalledDirectory(manifest.Id);
                var backupDir = targetDir + ".bak";
                if (Directory.Exists(backupDir))
                {
                    Directory.Delete(backupDir, recursive: true);
                }

                if (Directory.Exists(targetDir))
                {
                    Directory.Move(targetDir, backupDir);
                }

                try
                {
                    Directory.Move(stagedDir, targetDir);
                    if (Directory.Exists(backupDir))
                    {
                        Directory.Delete(backupDir, recursive: true);
                    }
                }
                catch
                {
                    if (!Directory.Exists(targetDir) && Directory.Exists(backupDir))
                    {
                        Directory.Move(backupDir, targetDir);
                    }

                    throw;
                }
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to promote staged plugin directory {StagedDir}; removing corrupt staging tree", stagedDir);
                if (Directory.Exists(stagedDir))
                {
                    Directory.Delete(stagedDir, recursive: true);
                }
            }
        }

        if (stateDirty)
        {
            await PluginDirectoryLayout.WriteJsonAtomicAsync(
                _layout.StateFilePath,
                state,
                new JsonSerializerOptions { WriteIndented = true },
                ct);
        }
    }

    private static void ExtractSafeZip(Stream archiveStream, string destinationRoot)
    {
        using var archive = new ZipArchive(archiveStream, ZipArchiveMode.Read, leaveOpen: true);
        if (archive.Entries.Count == 0 || archive.Entries.Count > MaxArchiveEntries)
        {
            throw new InvalidDataException($"Package entry count ({archive.Entries.Count}) is outside 1..{MaxArchiveEntries}.");
        }

        var fullRoot = Path.GetFullPath(destinationRoot)
                           .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                       + Path.DirectorySeparatorChar;
        long totalBytes = 0;

        foreach (var entry in archive.Entries)
        {
            var rawName = entry.FullName;
            if (string.IsNullOrEmpty(rawName) ||
                rawName.Contains('\\') ||
                rawName.Contains('\0') ||
                rawName.Contains(':') ||
                rawName.StartsWith('/'))
            {
                throw new InvalidDataException($"Unsafe archive entry path '{rawName}'.");
            }

            var unixMode = (entry.ExternalAttributes >> 16) & UnixSymlinkFileTypeMask;
            if (unixMode == UnixSymlinkFileType)
            {
                throw new InvalidDataException($"Symlink entries are not permitted in plugin packages ('{rawName}').");
            }

            var segments = rawName.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length == 0)
            {
                continue;
            }

            if (segments.Any(s => s is "." or ".."))
            {
                throw new InvalidDataException($"Path traversal segment in archive entry '{rawName}'.");
            }

            var targetPath = Path.GetFullPath(Path.Combine(destinationRoot, Path.Combine(segments)));
            var pathComparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
            if (!targetPath.StartsWith(fullRoot, pathComparison))
            {
                throw new InvalidDataException($"Archive entry '{rawName}' escapes destination root.");
            }

            if (rawName.EndsWith('/'))
            {
                Directory.CreateDirectory(targetPath);
                continue;
            }

            Directory.CreateDirectory(Path.GetDirectoryName(targetPath)!);
            using var input = entry.Open();
            using var output = new FileStream(targetPath, FileMode.CreateNew, FileAccess.Write, FileShare.None);
            var buffer = new byte[81920];
            int read;
            while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
            {
                totalBytes += read;
                if (totalBytes > MaxUncompressedBytes)
                {
                    throw new InvalidDataException($"Package exceeds the {MaxUncompressedBytes} byte uncompressed budget.");
                }

                output.Write(buffer, 0, read);
            }
        }
    }
}
