using System.Text.Json;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Modules.PluginHost.Abstractions.Services;

/// <summary>Optional host-backed account reader. Registered under the exact installed package ID.</summary>
public sealed record PackageAccount(Func<string?> ReadCookie);

/// <summary>Full catalogue sync backed by the package's own account, paging and transfer services.</summary>
public interface IPackagePlatform
{
    Task<IReadOnlyList<PluginPlatformHoldingItem>> SyncAsync(
        Func<int, int, Task>? progress, CancellationToken cancellationToken);

    Task<(JsonElement? Response, string? LocalPath)> ExecuteAsync(
        string sourceKey, string action, JsonElement? payload, CancellationToken cancellationToken);
}
