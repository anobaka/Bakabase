using System.Text.Json;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Integrations.dlsite;

internal sealed class Platform(IDLsiteWorkService works) : IPackagePlatform
{
    public async Task<IReadOnlyList<PluginPlatformHoldingItem>> SyncAsync(
        Func<int, int, Task>? progress, CancellationToken cancellationToken)
    {
        await works.SyncFromApi(progress, cancellationToken);
        return (await works.GetAll()).Select(work => new PluginPlatformHoldingItem(
            work.WorkId, work.Title ?? work.WorkId, work.Account, work.Circle, work.WorkType,
            work.LocalPath, work.CoverUrl == null ? null : [work.CoverUrl], work.PurchasedAt,
            JsonSerializer.SerializeToElement(new { isPurchased = work.IsPurchased, useLocaleEmulator = work.UseLocaleEmulator })
        )).ToArray();
    }

    public async Task<(JsonElement? Response, string? LocalPath)> ExecuteAsync(
        string sourceKey, string action, JsonElement? payload, CancellationToken cancellationToken)
    {
        if (await works.GetByWorkId(sourceKey) == null) throw new KeyNotFoundException("Work not found.");
        switch (action)
        {
            case "download":
                await works.DownloadWork(sourceKey, ct: cancellationToken);
                await works.ExtractWork(sourceKey, ct: cancellationToken);
                break;
            default:
                throw new InvalidOperationException("Unknown work action.");
        }

        return (JsonSerializer.SerializeToElement(new { success = true }), (await works.GetByWorkId(sourceKey))?.LocalPath);
    }
}
