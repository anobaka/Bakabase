using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.PluginHost.Models.Db;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.PluginHost;

/// <summary>
/// Non-destructive, idempotent importer that projects existing legacy <c>SteamApps</c>,
/// <c>DLsiteWorks</c>, and <c>ExHentaiGalleries</c> rows into the unified <c>PlatformHoldings</c>
/// table during the in-tree plugin transition (keeping EF Core migrations strictly pure-schema).
/// </summary>
public sealed class LegacyPlatformHoldingImporter(IServiceScopeFactory scopeFactory)
{
    public async Task<int> ImportMissingHoldingsAsync(CancellationToken ct = default)
    {
        await using var scope = scopeFactory.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();

        var existingKeys = (await db.PlatformHoldings
                .AsNoTracking()
                .Select(h => new { h.SourceSlotId, h.SourceKey })
                .ToListAsync(ct))
            .Select(x => (x.SourceSlotId, x.SourceKey))
            .ToHashSet();

        var toInsert = new List<PlatformHoldingDbModel>();
        var now = DateTime.UtcNow;

        // 1. SteamApps -> ResourceSource slot 2 (core.steam)
        var steamSlot = (int)ResourceSource.Steam;
        foreach (var app in await db.SteamApps.AsNoTracking().ToListAsync(ct))
        {
            var key = app.AppId.ToString();
            if (!existingKeys.Add((steamSlot, key)))
            {
                continue;
            }

            var lastPlayedUtc = app.RtimeLastPlayed > 0
                ? DateTimeOffset.FromUnixTimeSeconds(app.RtimeLastPlayed).UtcDateTime
                : (DateTime?)null;

            toInsert.Add(new PlatformHoldingDbModel
            {
                SourceSlotId = steamSlot,
                PluginId = "core.steam",
                SourceKey = key,
                Account = app.Account,
                Title = app.Name,
                CoverUrl = string.IsNullOrWhiteSpace(app.ImgIconUrl)
                    ? $"https://cdn.cloudflare.steamstatic.com/steam/apps/{app.AppId}/header.jpg"
                    : app.ImgIconUrl,
                IsLocalAvailable = app.IsInstalled,
                LocalPath = app.InstallPath,
                ResourceId = app.ResourceId,
                IsHidden = app.IsHidden,
                AcquiredAtUtc = lastPlayedUtc,
                AttributesJson = JsonSerializer.Serialize(new
                {
                    playtimeForever = app.PlaytimeForever,
                    rtimeLastPlayed = app.RtimeLastPlayed,
                    hasCommunityVisibleStats = app.HasCommunityVisibleStats
                }),
                CreatedAt = DateTime.SpecifyKind(app.CreatedAt, DateTimeKind.Utc),
                UpdatedAt = now
            });
        }

        // 2. DLsiteWorks -> ResourceSource slot 3 (excludes DrmKey from generic attributes)
        var dlsiteSlot = (int)ResourceSource.DLsite;
        foreach (var work in await db.DLsiteWorks.AsNoTracking().ToListAsync(ct))
        {
            if (string.IsNullOrWhiteSpace(work.WorkId) || !existingKeys.Add((dlsiteSlot, work.WorkId)))
            {
                continue;
            }

            toInsert.Add(new PlatformHoldingDbModel
            {
                SourceSlotId = dlsiteSlot,
                SourceKey = work.WorkId,
                Account = work.Account,
                Title = work.Title,
                Subtitle = work.Circle,
                Category = work.WorkType,
                CoverUrl = work.CoverUrl,
                IsLocalAvailable = work.IsDownloaded,
                LocalPath = work.LocalPath,
                ResourceId = work.ResourceId,
                IsHidden = work.IsHidden,
                AcquiredAtUtc = work.PurchasedAt.HasValue
                    ? DateTime.SpecifyKind(work.PurchasedAt.Value, DateTimeKind.Utc)
                    : null,
                AttributesJson = JsonSerializer.Serialize(new
                {
                    salesDate = work.SalesDate,
                    isPurchased = work.IsPurchased,
                    useLocaleEmulator = work.UseLocaleEmulator
                }),
                CreatedAt = DateTime.SpecifyKind(work.CreatedAt, DateTimeKind.Utc),
                UpdatedAt = now
            });
        }

        // 3. ExHentaiGalleries -> ResourceSource slot 4
        var ehSlot = (int)ResourceSource.ExHentai;
        foreach (var g in await db.ExHentaiGalleries.AsNoTracking().ToListAsync(ct))
        {
            var key = $"{g.GalleryId}/{g.GalleryToken}";
            if (g.GalleryId <= 0 || string.IsNullOrWhiteSpace(g.GalleryToken) || !existingKeys.Add((ehSlot, key)))
            {
                continue;
            }

            toInsert.Add(new PlatformHoldingDbModel
            {
                SourceSlotId = ehSlot,
                SourceKey = key,
                Account = g.Account,
                Title = g.Title,
                Subtitle = g.TitleJpn,
                Category = g.Category,
                CoverUrl = g.CoverUrl,
                IsLocalAvailable = g.IsDownloaded,
                LocalPath = g.LocalPath,
                ResourceId = g.ResourceId,
                IsHidden = g.IsHidden,
                CreatedAt = DateTime.SpecifyKind(g.CreatedAt, DateTimeKind.Utc),
                UpdatedAt = now
            });
        }

        if (toInsert.Count > 0)
        {
            db.PlatformHoldings.AddRange(toInsert);
            await db.SaveChangesAsync(ct);
        }

        return toInsert.Count;
    }
}
