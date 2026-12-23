using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.App;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.Modules.AI.Components.Cache;
using Bakabase.Service.Services;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

[Route("~/cache")]
public class CacheController(
    IResourceService resourceService,
    BTaskManager taskManager,
    IBakabaseLocalizer localizer,
    AppStorageUsageService storageUsageService,
    AppService appService,
    ILlmCacheService llmCacheService,
    IBOptions<UIOptions> uiOptions,
    IBOptions<AiOptions> aiOptions,
    ILogger<CacheController> logger) : Controller
{
    private const string RefreshResourcesCacheTaskId = "RefreshResourcesCache";
    private const string ResourceDataTaskId = "ResourceData";

    [HttpGet]
    [SwaggerOperation(OperationId = "GetCacheOverview")]
    public async Task<SingletonResponse<CacheOverviewViewModel>> GetOverview(
        [FromQuery] bool forceStorageRefresh = false, CancellationToken ct = default)
    {
        var overview = await resourceService.GetCacheOverview();
        overview.DisableCoverCache = uiOptions.Value.Resource.DisableCoverCache;
        overview.DisablePlayableFileCache = uiOptions.Value.Resource.DisablePlayableFileCache;

        try
        {
            var (totalCount, expiredCount) = await llmCacheService.GetSummaryAsync(ct);
            overview.AiCache = new CacheOverviewViewModel.AiCacheSummaryViewModel
            {
                Enabled = aiOptions.Value.EnableCache,
                TotalCount = totalCount,
                ExpiredCount = expiredCount
            };
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to read AI cache summary for cache overview");
        }

        try
        {
            var usage = await storageUsageService.GetAsync(forceStorageRefresh, ct);
            var byId = usage.Categories.ToDictionary(c => c.Id, StringComparer.OrdinalIgnoreCase);
            overview.Storage = new CacheOverviewViewModel.StorageSummaryViewModel
            {
                CoverBytes = byId.GetValueOrDefault("covers")?.Bytes ?? 0,
                CoverFileCount = byId.GetValueOrDefault("covers")?.FileCount ?? 0,
                TemporaryBytes = byId.GetValueOrDefault("temporary")?.Bytes ?? 0,
                TemporaryFileCount = byId.GetValueOrDefault("temporary")?.FileCount ?? 0,
                EnhancerBytes = byId.GetValueOrDefault("enhancerFiles")?.Bytes ?? 0,
                BrowserBytes = byId.GetValueOrDefault("browser")?.Bytes ?? 0,
                FederationBytes = byId.GetValueOrDefault("federation")?.Bytes ?? 0,
                TotalAppDataBytes = usage.TotalBytes,
                ScannedAt = usage.ScannedAt,
                FromCache = usage.FromCache,
                Partial = usage.Partial
            };
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Failed to read storage usage for cache overview");
        }

        return new SingletonResponse<CacheOverviewViewModel>(overview);
    }

    [HttpGet("resource/{resourceId:int}/type/{type}/existence")]
    [SwaggerOperation(OperationId = "CheckResourceCacheExistence")]
    public async Task<SingletonResponse<bool>> CheckResourceCacheExistence(int resourceId, ResourceCacheType type)
    {
        var cache = await resourceService.GetResourceCache(resourceId);
        return new SingletonResponse<bool>(cache?.CachedTypes?.Contains(type) == true);
    }

    [HttpDelete("resource/{resourceId:int}/type/{type}")]
    [SwaggerOperation(OperationId = "DeleteResourceCacheByResourceIdAndCacheType")]
    public async Task<BaseResponse> DeleteResourceCacheByResourceIdAndCacheType(int resourceId, ResourceCacheType type)
    {
        await resourceService.DeleteResourceCacheByResourceIdAndCacheType(resourceId, type);
        if (type.HasFlag(ResourceCacheType.Covers)) storageUsageService.Invalidate();
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("media-library/{mediaLibraryId:int}/type/{type}")]
    [SwaggerOperation(OperationId = "DeleteResourceCacheByMediaLibraryIdAndCacheType")]
    public async Task<BaseResponse> DeleteResourceCacheByMediaLibraryIdAndCacheType(int mediaLibraryId,
        ResourceCacheType type)
    {
        await resourceService.DeleteResourceCacheByMediaLibraryIdAndCacheType(mediaLibraryId, type);
        if (type.HasFlag(ResourceCacheType.Covers)) storageUsageService.Invalidate();
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("unassociated/type/{type}")]
    [SwaggerOperation(OperationId = "DeleteUnassociatedResourceCacheByCacheType")]
    public async Task<BaseResponse> DeleteUnassociatedResourceCacheByCacheType(ResourceCacheType type)
    {
        await resourceService.DeleteUnassociatedResourceCacheByCacheType(type);
        if (type.HasFlag(ResourceCacheType.Covers)) storageUsageService.Invalidate();
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("type/{type}")]
    [SwaggerOperation(OperationId = "DeleteAllResourceCacheByCacheType")]
    public async Task<BaseResponse> DeleteAllResourceCacheByCacheType(ResourceCacheType type)
    {
        await resourceService.DeleteAllResourceCacheByCacheType(type);
        if (type.HasFlag(ResourceCacheType.Covers)) storageUsageService.Invalidate();
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("rebuild")]
    [SwaggerOperation(OperationId = "RebuildResourceCache")]
    public async Task<BaseResponse> RebuildResourceCache()
    {
        await taskManager.Start(ResourceDataTaskId);
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("temporary")]
    [SwaggerOperation(OperationId = "ClearTemporaryCache")]
    public SingletonResponse<TemporaryCacheClearResultViewModel> ClearTemporaryCache(CancellationToken ct = default)
    {
        var deletedFiles = 0;
        long freedBytes = 0;

        // Only clear safe disposable temp/legacy-cache directories; never touch import/relocation staging work dirs.
        var targets = new[]
        {
            AppDataStorage.Temporary.GetPath(appService.AppDataDirectory),
            AppDataStorage.LegacyCache.GetPath(appService.AppDataDirectory)
        };

        foreach (var target in targets)
        {
            ClearDirectoryContentsSafe(target, ref deletedFiles, ref freedBytes, ct);
        }

        storageUsageService.Invalidate();

        return new SingletonResponse<TemporaryCacheClearResultViewModel>(new TemporaryCacheClearResultViewModel
        {
            DeletedFileCount = deletedFiles,
            FreedBytes = freedBytes
        });
    }

    [HttpDelete("ai/expired")]
    [SwaggerOperation(OperationId = "ClearExpiredAiCache")]
    public async Task<BaseResponse> ClearExpiredAiCache(CancellationToken ct = default)
    {
        await llmCacheService.CleanupExpiredAsync(ct);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("resource/{resourceId:int}/refresh")]
    [SwaggerOperation(OperationId = "RefreshResourceCache")]
    public async Task<SingletonResponse<ResourceFileSystemCache>> RefreshResourceCache(int resourceId, CancellationToken ct)
    {
        var cache = await resourceService.RefreshResourceCache(resourceId, ct);
        storageUsageService.Invalidate();
        return new SingletonResponse<ResourceFileSystemCache>(cache);
    }

    [HttpPost("resources/refresh")]
    [SwaggerOperation(OperationId = "RefreshResourcesCache")]
    public async Task<BaseResponse> RefreshResourcesCache([FromBody] RefreshResourcesCacheInputModel model)
    {
        var ids = model.Ids?.Distinct().ToArray() ?? [];
        if (ids.Length == 0)
        {
            return BaseResponseBuilder.Ok;
        }

        // Refreshing a large selection scans the filesystem and regenerates thumbnails per
        // resource, so run it as a cancellable background task instead of blocking the request.
        await taskManager.Enqueue(
            BTaskBuilder.Create(RefreshResourcesCacheTaskId)
                .Named(() => localizer.BTask_Name(RefreshResourcesCacheTaskId))
                .Describe(() => localizer.BTask_Description(RefreshResourcesCacheTaskId))
                .OfResourceType(BTaskResourceType.Resource)
                .ForResources(ids.Cast<object>().ToArray())
                .ConflictsWith(RefreshResourcesCacheTaskId)
                .Persistent()
                .ReplaceIfExists()
                .Run(async args =>
                {
                    await using var scope = args.RootServiceProvider.CreateAsyncScope();
                    var service = scope.ServiceProvider.GetRequiredService<IResourceService>();
                    await service.RefreshResourcesCache(
                        ids,
                        async (percentage, process) =>
                        {
                            await args.UpdateTask(t =>
                            {
                                t.Percentage = percentage;
                                t.Process = process;
                            });
                        },
                        args.CancellationToken);
                    scope.ServiceProvider.GetRequiredService<AppStorageUsageService>().Invalidate();
                }));

        return BaseResponseBuilder.Ok;
    }

    private void ClearDirectoryContentsSafe(string directoryPath, ref int deletedFiles, ref long freedBytes,
        CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!Directory.Exists(directoryPath)) return;

        var dirInfo = new DirectoryInfo(directoryPath);
        if ((dirInfo.Attributes & FileAttributes.ReparsePoint) != 0) return;

        var options = new EnumerationOptions
        {
            RecurseSubdirectories = false,
            IgnoreInaccessible = true,
            AttributesToSkip = 0,
            ReturnSpecialDirectories = false
        };

        foreach (var entry in dirInfo.EnumerateFileSystemInfos("*", options))
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                if ((entry.Attributes & FileAttributes.ReparsePoint) != 0) continue;

                if (entry is FileInfo file)
                {
                    var len = file.Length;
                    file.Delete();
                    deletedFiles++;
                    freedBytes += len;
                }
                else if (entry is DirectoryInfo subDir)
                {
                    ClearDirectoryContentsSafe(subDir.FullName, ref deletedFiles, ref freedBytes, ct);
                    if (!subDir.EnumerateFileSystemInfos("*", options).Any())
                    {
                        subDir.Delete(false);
                    }
                }
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.LogDebug(ex, "Skipped locked or inaccessible temp cache entry {Path}", entry.FullName);
            }
        }
    }
}
