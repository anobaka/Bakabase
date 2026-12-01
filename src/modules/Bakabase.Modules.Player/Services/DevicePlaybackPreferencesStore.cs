using System.Collections.Concurrent;
using System.Text.Json;
using Bakabase.Modules.Player.Abstractions.Models.Domain;
using Bakabase.Modules.Player.Abstractions.Services;
using Microsoft.Extensions.Options;

namespace Bakabase.Modules.Player.Services;

/// <summary>A small device-local JSON file. Reads always see the current file, so
/// switching between this installation's own server and any relay shares choices.</summary>
public sealed class DevicePlaybackPreferencesStore(IOptions<PlayerModuleOptions> options)
    : IDevicePlaybackPreferencesStore
{
    public const string FileName = "device-playback.json";
    private const int MaximumFileSize = 16 * 1024;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = false
    };

    // Separate relay containers may have separate stores over the same file.
    // Keep this installation's readers closed before Windows replaces the file,
    // and retain atomic replacement for other readers outside these containers.
    private static readonly ConcurrentDictionary<string, SemaphoreSlim> FileGates = new(
        OperatingSystem.IsWindows() || OperatingSystem.IsMacOS()
            ? StringComparer.OrdinalIgnoreCase
            : StringComparer.Ordinal);

    public async Task<DevicePlaybackPreferences> ReadAsync(CancellationToken ct = default)
    {
        try
        {
            var path = ResolvePath();
            if (path == null) return DevicePlaybackPreferences.CreateDefault();
            var gate = FileGates.GetOrAdd(path, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync(ct);
            try
            {
                return await ReadFileAsync(path, ct);
            }
            finally
            {
                gate.Release();
            }
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException or ArgumentException)
        {
            // Keep an unreadable/corrupt file untouched. A later explicit user save
            // can replace it, but merely opening a player must not destroy it.
            return DevicePlaybackPreferences.CreateDefault();
        }
    }

    private static async Task<DevicePlaybackPreferences> ReadFileAsync(string path, CancellationToken ct)
    {
        if (!File.Exists(path)) return DevicePlaybackPreferences.CreateDefault();
        await using var stream = new FileStream(path, FileMode.Open, FileAccess.Read,
            FileShare.ReadWrite | FileShare.Delete, 4096, FileOptions.Asynchronous);
        if (stream.Length > MaximumFileSize) throw new JsonException("Playback preferences are too large.");
        var preferences = await JsonSerializer.DeserializeAsync<DevicePlaybackPreferences>(stream, Json, ct)
            ?? throw new JsonException("Playback preferences are missing.");
        preferences.Validate();
        return preferences.MethodPriority == null
            ? preferences with { MethodPriority = DevicePlaybackPreferences.DefaultMethodPriority() }
            : preferences;
    }

    public Task WriteAsync(DevicePlaybackPreferences preferences, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(preferences);
        preferences.Validate();
        return UpdateAsync(async path =>
        {
            if (preferences.MethodPriority != null) return preferences;
            // Legacy PUTs replace the five choices they know and preserve the same device's order.
            try { return preferences with { MethodPriority = (await ReadFileAsync(path, ct)).MethodPriority }; }
            catch (Exception e) when (e is JsonException or ArgumentException)
            { return preferences with { MethodPriority = DevicePlaybackPreferences.DefaultMethodPriority() }; }
        }, ct);
    }

    public Task SetMethodPriorityAsync(string[] order, CancellationToken ct = default)
    {
        DevicePlaybackPreferences.ValidateMethodPriority(order);
        return UpdateAsync(async path => (await ReadFileAsync(path, ct)) with { MethodPriority = order }, ct);
    }

    private async Task UpdateAsync(Func<string, Task<DevicePlaybackPreferences>> update, CancellationToken ct)
    {
        var path = ResolvePath() ??
                   throw new InvalidOperationException("The device playback preferences location is unavailable.");
        var gate = FileGates.GetOrAdd(path, _ => new SemaphoreSlim(1, 1));

        await gate.WaitAsync(ct);
        string? temporary = null;
        try
        {
            var preferences = await update(path);
            var directory = Path.GetDirectoryName(path)!;
            Directory.CreateDirectory(directory);
            temporary = Path.Combine(directory, $".{FileName}.{Guid.NewGuid():N}.tmp");
            var streamOptions = new FileStreamOptions
            {
                Mode = FileMode.CreateNew,
                Access = FileAccess.Write,
                Share = FileShare.None,
                Options = FileOptions.Asynchronous
            };
            if (!OperatingSystem.IsWindows())
                streamOptions.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;

            await using (var stream = new FileStream(temporary, streamOptions))
            {
                await JsonSerializer.SerializeAsync(stream, preferences, Json, ct);
                await stream.FlushAsync(ct);
                stream.Flush(flushToDisk: true);
            }

            ct.ThrowIfCancellationRequested();
            File.Move(temporary, path, overwrite: true);
            temporary = null;
        }
        finally
        {
            if (temporary != null)
            {
                try { File.Delete(temporary); }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
            gate.Release();
        }
    }

    private string? ResolvePath()
    {
        var path = options.Value.DevicePlaybackPreferencesFile?.Invoke();
        if (string.IsNullOrWhiteSpace(path)) return null;
        if (!Path.IsPathFullyQualified(path))
            throw new InvalidOperationException("The device playback preferences location must be under effective AppData.");
        return Path.GetFullPath(path);
    }
}
