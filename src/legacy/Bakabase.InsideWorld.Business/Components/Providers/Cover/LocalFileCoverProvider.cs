using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Cover;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Helpers;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.StandardValue.Abstractions.Configurations;
using Bakabase.Modules.StandardValue.Extensions;
using Bootstrap.Components.Orm;
using Bootstrap.Extensions;
using Microsoft.Extensions.Logging;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using DomainResource = Bakabase.Abstractions.Models.Domain.Resource;

namespace Bakabase.InsideWorld.Business.Components.Providers.Cover;

public class LocalFileCoverProvider : ICoverProvider
{
    private readonly ICoverDiscoverer _coverDiscoverer;
    private readonly IFileManager _fileManager;
    private readonly FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int> _resourceCacheOrm;
    private readonly ILogger<LocalFileCoverProvider> _logger;

    // ResourceCaches has a UNIQUE constraint on ResourceId; two concurrent
    // discoveries of the same resource both seeing cache==null would race on
    // Add and SQLite would reject the second with a constraint violation.
    // Serialize per-resource. Leaks one entry per touched resource id, which
    // is bounded by the total resource count.
    private static readonly ConcurrentDictionary<int, SemaphoreSlim> _markCacheReadyLocks = new();

    public LocalFileCoverProvider(
        ICoverDiscoverer coverDiscoverer,
        IFileManager fileManager,
        FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int> resourceCacheOrm,
        ILogger<LocalFileCoverProvider> logger)
    {
        _coverDiscoverer = coverDiscoverer;
        _fileManager = fileManager;
        _resourceCacheOrm = resourceCacheOrm;
        _logger = logger;
    }

    public DataOrigin Origin => DataOrigin.FileSystem;
    public int Priority => 20;

    public bool AppliesTo(DomainResource resource) => resource.HasLocalPath;

    public DataStatus GetStatus(DomainResource resource)
    {
        if (resource.Cache?.CachedTypes.Contains(ResourceCacheType.Covers) != true)
            return DataStatus.NotStarted;

        // An empty discovery result is still cached. A positive result whose files
        // disappeared needs discovery again (including old refreshes that cached a
        // now-missing reserved cover instead of a filesystem thumbnail).
        return resource.Cache.CoverPaths is not { Count: > 0 } ||
               CoverPathSelection.Available(resource.Cache.CoverPaths).Count > 0
            ? DataStatus.Ready
            : DataStatus.NotStarted;
    }

    public async Task<List<string>?> GetCoversAsync(DomainResource resource, CancellationToken ct)
    {
        // If covers are already cached, return them directly.
        if (resource.Cache?.CachedTypes.Contains(ResourceCacheType.Covers) == true)
        {
            if (resource.Cache.CoverPaths is not { Count: > 0 }) return null;

            var available = CoverPathSelection.Available(resource.Cache.CoverPaths);
            if (available.Count > 0)
            {
                // A cache refresh can copy the then-selected reserved cover into this
                // cache. Only ManualCoverProvider may choose from those scoped paths.
                var reserved = resource.Properties?.GetValueOrDefault((int)PropertyPool.Reserved)?
                    .GetValueOrDefault((int)ResourceProperty.Cover)?.Values;
                if (reserved != null)
                    available.RemoveAll(path => reserved.Any(v => v.Value is List<string> paths && paths.Contains(path)));
                return available.Count > 0 ? available : null;
            }
        }

        if (!resource.HasLocalPath)
            return null;

        // Handle missing path gracefully
        if (resource.IsFile ? !File.Exists(resource.Path) : !Directory.Exists(resource.Path))
        {
            await MarkCacheReady(resource.Id, null);
            return null;
        }

        // TODO: Get CoverSelectionOrder from ResourceProfile when implemented
        var coverSelectOrder = CoverSelectOrder.FilenameAscending;

        string? coverPath = null;
        try
        {
            var coverDiscoverResult = await _coverDiscoverer.Discover(resource.Path, coverSelectOrder, false, ct);
            if (coverDiscoverResult != null)
            {
                using var image = await coverDiscoverResult.LoadByImageSharp(ct);
                var pathWithoutExt = _fileManager.GetLocalCoverPathWithoutExtension(resource.Id);
                coverPath = await image.SaveAsThumbnail(pathWithoutExt, ct);
            }
        }
        // An interrupted discovery found nothing yet; it did not establish that there is nothing.
        // Falling through would mark the cache ready with no cover, so the resource would never be
        // looked at again.
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception e)
        {
            _logger.LogWarning(e, "Failed to discover/save cover for resource {ResourceId}", resource.Id);
        }

        await MarkCacheReady(resource.Id, coverPath);
        return coverPath != null ? [coverPath] : null;
    }

    public async Task InvalidateAsync(int resourceId)
    {
        await _resourceCacheOrm.UpdateAll(c => c.ResourceId == resourceId, x =>
        {
            x.CachedTypes &= ~ResourceCacheType.Covers;
        });
    }

    private async Task MarkCacheReady(int resourceId, string? coverPath)
    {
        var sem = _markCacheReadyLocks.GetOrAdd(resourceId, _ => new SemaphoreSlim(1, 1));
        await sem.WaitAsync();
        try
        {
            var cache = await _resourceCacheOrm.GetByKey(resourceId, true);
            var isNewCache = cache == null;
            cache ??= new ResourceCacheDbModel { ResourceId = resourceId };

            var serializedCoverPaths = ResourceCacheExtensions.SerializeCoverPathsForDb(
                coverPath.IsNullOrEmpty() ? null : [coverPath]);

            if (cache.CoverPaths != serializedCoverPaths ||
                !cache.CachedTypes.HasFlag(ResourceCacheType.Covers))
            {
                cache.CoverPaths = serializedCoverPaths;
                cache.CachedTypes |= ResourceCacheType.Covers;
                if (isNewCache)
                {
                    await _resourceCacheOrm.Add(cache);
                }
                else
                {
                    await _resourceCacheOrm.Update(cache);
                }
            }
        }
        finally
        {
            sem.Release();
        }
    }
}
