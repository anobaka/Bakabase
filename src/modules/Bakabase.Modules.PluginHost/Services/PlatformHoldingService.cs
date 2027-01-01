using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Models.Db;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.PluginHost.Services;

public sealed class PlatformHoldingService<TDbContext> : IPlatformHoldingService
    where TDbContext : DbContext
{
    private readonly IServiceScopeFactory? _scopeFactory;
    private readonly IDbContextFactory<TDbContext>? _dbFactory;
    private readonly IProviderSlotRegistry _slots;
    private readonly IPluginHostService _pluginHost;

    [ActivatorUtilitiesConstructor]
    public PlatformHoldingService(
        IServiceScopeFactory scopeFactory,
        IProviderSlotRegistry slots,
        IPluginHostService pluginHost)
    {
        ArgumentNullException.ThrowIfNull(scopeFactory);
        _scopeFactory = scopeFactory;
        _slots = slots;
        _pluginHost = pluginHost;
    }

    public PlatformHoldingService(
        IDbContextFactory<TDbContext> dbFactory,
        IProviderSlotRegistry slots,
        IPluginHostService pluginHost)
    {
        ArgumentNullException.ThrowIfNull(dbFactory);
        _dbFactory = dbFactory;
        _slots = slots;
        _pluginHost = pluginHost;
    }

    private async ValueTask<DbLease> OpenDbAsync(CancellationToken ct)
    {
        if (_scopeFactory != null)
        {
            var scope = _scopeFactory.CreateAsyncScope();
            return new DbLease(scope.ServiceProvider.GetRequiredService<TDbContext>(), scope, ownsContext: false);
        }

        var db = await _dbFactory!.CreateDbContextAsync(ct);
        return new DbLease(db, scope: default, ownsContext: true);
    }

    private readonly struct DbLease(TDbContext context, AsyncServiceScope scope, bool ownsContext) : IAsyncDisposable
    {
        public TDbContext Context { get; } = context;

        public async ValueTask DisposeAsync()
        {
            if (ownsContext)
            {
                await Context.DisposeAsync();
            }
            else
            {
                await scope.DisposeAsync();
            }
        }
    }

    public async Task<PlatformHoldingSearchResult> SearchAsync(
        PlatformHoldingSearchRequest request,
        CancellationToken ct = default)
    {
        var pageIndex = Math.Max(1, request.PageIndex);
        var pageSize = Math.Clamp(request.PageSize, 1, 500);

        await using var lease = await OpenDbAsync(ct);
        var query = lease.Context.Set<PlatformHoldingDbModel>().AsNoTracking().AsQueryable();

        if (request.SourceSlotId.HasValue)
        {
            query = query.Where(h => h.SourceSlotId == request.SourceSlotId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(request.PluginId))
        {
            var trimmedPlugin = request.PluginId.Trim();
            var slot = _slots.TryGetByPluginId(ProviderSlotKind.ResourceSource, trimmedPlugin);
            if (slot != null)
            {
                query = query.Where(h => h.SourceSlotId == slot.SlotId || h.PluginId == trimmedPlugin);
            }
            else
            {
                query = query.Where(h => h.PluginId == trimmedPlugin);
            }
        }

        if (!request.ShowHidden)
        {
            query = query.Where(h => !h.IsHidden);
        }

        if (request.LocalOnly.HasValue)
        {
            query = query.Where(h => h.IsLocalAvailable == request.LocalOnly.Value);
        }

        if (!string.IsNullOrWhiteSpace(request.Keyword))
        {
            var kw = request.Keyword.Trim();
            query = query.Where(h =>
                h.SourceKey.Contains(kw) ||
                (h.Title != null && h.Title.Contains(kw)) ||
                (h.Subtitle != null && h.Subtitle.Contains(kw)) ||
                (h.Category != null && h.Category.Contains(kw)));
        }

        var totalCount = await query.CountAsync(ct);
        var rows = await query
            .OrderByDescending(h => h.AcquiredAtUtc ?? h.UpdatedAt)
            .ThenByDescending(h => h.Id)
            .Skip((pageIndex - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        var items = rows.Select(ToViewModel).ToList();
        return new PlatformHoldingSearchResult(items, totalCount, pageIndex, pageSize);
    }

    public async Task<PlatformHoldingViewModel?> GetByIdAsync(int id, CancellationToken ct = default)
    {
        await using var lease = await OpenDbAsync(ct);
        var row = await lease.Context.Set<PlatformHoldingDbModel>()
            .AsNoTracking()
            .FirstOrDefaultAsync(h => h.Id == id, ct);
        return row == null ? null : ToViewModel(row);
    }

    public async Task<PlatformHoldingViewModel?> GetBySourceKeyAsync(
        int sourceSlotId,
        string sourceKey,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return null;
        }

        var trimmed = sourceKey.Trim();
        await using var lease = await OpenDbAsync(ct);
        var row = await lease.Context.Set<PlatformHoldingDbModel>()
            .AsNoTracking()
            .FirstOrDefaultAsync(h => h.SourceSlotId == sourceSlotId && h.SourceKey == trimmed, ct);
        return row == null ? null : ToViewModel(row);
    }

    public async Task<int> UpsertBatchFromPluginAsync(
        int sourceSlotId,
        string? pluginId,
        IReadOnlyList<PluginPlatformHoldingItem> items,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(items);
        if (items.Count == 0)
        {
            return 0;
        }

        await using var lease = await OpenDbAsync(ct);
        var db = lease.Context;
        var set = db.Set<PlatformHoldingDbModel>();
        var existingRows = await set
            .Where(h => h.SourceSlotId == sourceSlotId)
            .ToDictionaryAsync(h => h.SourceKey, StringComparer.Ordinal, ct);

        var now = DateTime.UtcNow;
        var affected = 0;

        foreach (var item in items)
        {
            if (string.IsNullOrWhiteSpace(item.SourceKey))
            {
                continue;
            }

            var key = item.SourceKey.Trim();
            var cover = item.CoverUrls?.FirstOrDefault(u => !string.IsNullOrWhiteSpace(u));
            var attrsJson = item.Attributes.HasValue ? item.Attributes.Value.GetRawText() : null;

            if (!existingRows.TryGetValue(key, out var row))
            {
                var localPath = string.IsNullOrWhiteSpace(item.LocalPath) ? null : item.LocalPath;
                row = new PlatformHoldingDbModel
                {
                    SourceSlotId = sourceSlotId,
                    PluginId = pluginId,
                    SourceKey = key,
                    Account = item.AccountKey,
                    Title = item.Title,
                    Subtitle = item.Subtitle,
                    Category = item.Category,
                    CoverUrl = cover,
                    LocalPath = localPath,
                    IsLocalAvailable = !string.IsNullOrWhiteSpace(localPath),
                    AcquiredAtUtc = item.PurchasedAtUtc,
                    AttributesJson = attrsJson,
                    CreatedAt = now,
                    UpdatedAt = now
                };
                set.Add(row);
                existingRows[key] = row;
            }
            else
            {
                row.PluginId = pluginId ?? row.PluginId;
                row.Account = item.AccountKey ?? row.Account;
                row.Title = string.IsNullOrWhiteSpace(item.Title) ? row.Title : item.Title;
                row.Subtitle = item.Subtitle ?? row.Subtitle;
                row.Category = item.Category ?? row.Category;
                row.CoverUrl = cover ?? row.CoverUrl;
                row.AcquiredAtUtc = item.PurchasedAtUtc ?? row.AcquiredAtUtc;
                if (!string.IsNullOrWhiteSpace(item.LocalPath))
                {
                    row.LocalPath = item.LocalPath;
                    row.IsLocalAvailable = true;
                }
                else if (!string.IsNullOrWhiteSpace(row.LocalPath))
                {
                    row.IsLocalAvailable = Directory.Exists(row.LocalPath) || File.Exists(row.LocalPath);
                }

                if (attrsJson != null)
                {
                    row.AttributesJson = attrsJson;
                }

                row.UpdatedAt = now;
            }

            affected++;
        }

        await db.SaveChangesAsync(ct);
        return affected;
    }

    public async Task<int> SyncFromPluginAsync(
        int sourceSlotId,
        Func<int, int, Task>? onProgress = null,
        CancellationToken ct = default)
    {
        var slot = _slots.ResolveBySlotId(ProviderSlotKind.ResourceSource, sourceSlotId);
        if (!slot.IsActive || string.IsNullOrEmpty(slot.PluginId))
        {
            throw new InvalidOperationException(
                $"ResourceSource slot #{sourceSlotId} has no bound plugin installed.");
        }

        var loaded = _pluginHost.TryGetLoadedPlugin(slot.PluginId);
        if (loaded == null || loaded.State != PluginLoadState.Loaded || loaded.Platform == null)
        {
            throw new InvalidOperationException(
                $"Plugin '{slot.PluginId}' is not active or does not contribute platform holdings.");
        }

        if (onProgress != null)
        {
            await onProgress(5, 0);
        }

        await using var adapterScope = _scopeFactory?.CreateAsyncScope();
        var platform = adapterScope?.ServiceProvider.GetKeyedService<IPackagePlatform>(slot.PluginId);
        if (platform != null)
        {
            var items = await platform.SyncAsync(onProgress, ct);
            var total = await UpsertBatchFromPluginAsync(sourceSlotId, slot.PluginId, items, ct);
            if (onProgress != null) await onProgress(100, items.Count);
            return total;
        }

        var holdings = await loaded.Platform.EnumerateHoldingsAsync(ct);
        var enriched = new List<PluginPlatformHoldingItem>(holdings.Count);
        for (var i = 0; i < holdings.Count; i++)
        {
            var h = holdings[i];
            if (string.IsNullOrWhiteSpace(h.LocalPath))
            {
                var detected = await loaded.Platform.DetectLocalPathAsync(h.SourceKey, ct);
                if (!string.IsNullOrWhiteSpace(detected))
                {
                    h = h with { LocalPath = detected };
                }
            }

            enriched.Add(h);
            if (onProgress != null && (i % 25 == 0 || i == holdings.Count - 1))
            {
                var pct = 10 + (int)((i + 1) * 80.0 / Math.Max(1, holdings.Count));
                await onProgress(pct, i + 1);
            }
        }

        var count = await UpsertBatchFromPluginAsync(sourceSlotId, slot.PluginId, enriched, ct);
        if (onProgress != null)
        {
            await onProgress(100, count);
        }

        return count;
    }

    public async Task<PlatformHoldingViewModel> SetHiddenAsync(int id, bool isHidden, CancellationToken ct = default)
    {
        await using var lease = await OpenDbAsync(ct);
        var db = lease.Context;
        var row = await db.Set<PlatformHoldingDbModel>().FirstOrDefaultAsync(h => h.Id == id, ct)
                  ?? throw new KeyNotFoundException($"Platform holding #{id} does not exist.");

        row.IsHidden = isHidden;
        row.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToViewModel(row);
    }

    public async Task<PlatformHoldingViewModel> BindResourceAsync(
        int id,
        int? resourceId,
        string? localPath = null,
        CancellationToken ct = default)
    {
        await using var lease = await OpenDbAsync(ct);
        var db = lease.Context;
        var row = await db.Set<PlatformHoldingDbModel>().FirstOrDefaultAsync(h => h.Id == id, ct)
                  ?? throw new KeyNotFoundException($"Platform holding #{id} does not exist.");

        row.ResourceId = resourceId;
        if (localPath != null)
        {
            row.LocalPath = string.IsNullOrWhiteSpace(localPath) ? null : localPath;
            row.IsLocalAvailable = !string.IsNullOrWhiteSpace(row.LocalPath);
        }

        row.UpdatedAt = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToViewModel(row);
    }

    public async Task DeleteAsync(int id, CancellationToken ct = default)
    {
        await using var lease = await OpenDbAsync(ct);
        var db = lease.Context;
        var row = await db.Set<PlatformHoldingDbModel>().FirstOrDefaultAsync(h => h.Id == id, ct)
                  ?? throw new KeyNotFoundException($"Platform holding #{id} does not exist.");

        db.Set<PlatformHoldingDbModel>().Remove(row);
        await db.SaveChangesAsync(ct);
    }

    public async Task<JsonElement?> InvokeHoldingActionAsync(
        int id,
        string actionId,
        JsonElement? payload,
        CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(actionId);
        await using var lease = await OpenDbAsync(ct);
        var db = lease.Context;
        var row = await db.Set<PlatformHoldingDbModel>().FirstOrDefaultAsync(h => h.Id == id, ct)
                  ?? throw new KeyNotFoundException($"Platform holding #{id} does not exist.");

        var slot = _slots.ResolveBySlotId(ProviderSlotKind.ResourceSource, row.SourceSlotId);
        if (!slot.IsActive) throw new InvalidOperationException("Enable the platform plugin first.");
        var pluginId = slot.PluginId
                       ?? throw new InvalidOperationException(
                           $"Platform holding #{id} (slot #{row.SourceSlotId}) has no bound plugin.");

        var loaded = _pluginHost.TryGetLoadedPlugin(pluginId);
        if (loaded == null || loaded.State != PluginLoadState.Loaded || loaded.Platform == null)
        {
            throw new InvalidOperationException(
                $"Plugin '{pluginId}' is not active or does not expose platform holding actions.");
        }

        await using var adapterScope = _scopeFactory?.CreateAsyncScope();
        var platform = adapterScope?.ServiceProvider.GetKeyedService<IPackagePlatform>(pluginId);
        var (result, refreshedPath) = platform != null
            ? await platform.ExecuteAsync(row.SourceKey, actionId.Trim(), payload, ct)
            : (await loaded.Platform.ExecuteHoldingActionAsync(row.SourceKey, actionId.Trim(), payload, ct),
                await loaded.Platform.DetectLocalPathAsync(row.SourceKey, ct));
        if (!string.Equals(refreshedPath, row.LocalPath, StringComparison.Ordinal))
        {
            row.LocalPath = refreshedPath;
            row.IsLocalAvailable = !string.IsNullOrWhiteSpace(refreshedPath);
            row.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);
        }

        return result;
    }

    private PlatformHoldingViewModel ToViewModel(PlatformHoldingDbModel row)
    {
        var slot = _slots.ResolveBySlotId(ProviderSlotKind.ResourceSource, row.SourceSlotId);
        return new PlatformHoldingViewModel
        {
            Id = row.Id,
            SourceSlotId = row.SourceSlotId,
            PluginId = slot.PluginId ?? row.PluginId,
            SourceDisplayName = slot.EffectiveDisplayName,
            SourceKey = row.SourceKey,
            Account = row.Account,
            Title = row.Title,
            Subtitle = row.Subtitle,
            Category = row.Category,
            CoverUrl = row.CoverUrl,
            IsLocalAvailable = row.IsLocalAvailable,
            LocalPath = row.LocalPath,
            ResourceId = row.ResourceId,
            IsHidden = row.IsHidden,
            AcquiredAtUtc = row.AcquiredAtUtc,
            AttributesJson = row.AttributesJson,
            CreatedAt = row.CreatedAt,
            UpdatedAt = row.UpdatedAt
        };
    }
}
