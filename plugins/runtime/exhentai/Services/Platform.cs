using System.Text.Json;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Integrations.exhentai;

internal sealed class Platform(IExHentaiGalleryService galleries) : IPackagePlatform
{
    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> SyncAsync(
        Func<int, int, Task>? progress, CancellationToken cancellationToken)
    {
        await galleries.SyncFromApi(progress, cancellationToken);
        return (await galleries.GetAll()).Select(g => new PluginPlatformHoldingItem(
            $"{g.GalleryId}/{g.GalleryToken}", g.Title ?? g.GalleryId.ToString(),
            g.Account, g.TitleJpn, g.Category, g.LocalPath, g.CoverUrl == null ? null : [g.CoverUrl]
        )).ToArray();
    }

    public Task<(JsonElement? Response, string? LocalPath)> ExecuteAsync(
        string sourceKey, string action, JsonElement? payload, CancellationToken cancellationToken) =>
        throw new InvalidOperationException("This platform has no row actions.");
}
