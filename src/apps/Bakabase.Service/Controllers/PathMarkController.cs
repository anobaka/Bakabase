using Bakabase.Service.Services.Telemetry;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Services;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

[ApiController]
[Route("~/path-mark")]
public partial class PathMarkController(IPathMarkService service, IPathMarkSyncService syncService) : ControllerBase
{
    [HttpGet]
    [SwaggerOperation(OperationId = "GetAllPathMarks")]
    public async Task<ListResponse<PathMark>> GetAll([FromQuery] PathMarkAdditionalItem additionalItems = PathMarkAdditionalItem.None)
    {
        var items = await service.GetAll(m => !m.IsDeleted, additionalItems);
        return new ListResponse<PathMark>(items);
    }

    [HttpGet("{id:int}")]
    [SwaggerOperation(OperationId = "GetPathMark")]
    public async Task<SingletonResponse<PathMark?>> Get(int id)
    {
        var item = await service.Get(id);
        return new SingletonResponse<PathMark?>(item);
    }

    [HttpGet("by-path")]
    [SwaggerOperation(OperationId = "GetPathMarksByPath")]
    public async Task<ListResponse<PathMark>> GetByPath([FromQuery] string path, [FromQuery] bool includeDeleted = false)
    {
        var items = await service.GetByPath(path, includeDeleted);
        return new ListResponse<PathMark>(items);
    }

    [HttpGet("paths")]
    [SwaggerOperation(OperationId = "GetAllPathMarkPaths")]
    public async Task<ListResponse<string>> GetAllPaths()
    {
        var paths = await service.GetAllPaths();
        return new ListResponse<string>(paths);
    }

    [HttpGet("pending")]
    [SwaggerOperation(OperationId = "GetPendingPathMarks")]
    public async Task<ListResponse<PathMark>> GetPending()
    {
        var items = await service.GetPendingMarks();
        return new ListResponse<PathMark>(items);
    }

    [HttpGet("pending/count")]
    [SwaggerOperation(OperationId = "GetPendingPathMarksCount")]
    public async Task<SingletonResponse<int>> GetPendingCount()
    {
        var count = await service.GetPendingCount();
        return new SingletonResponse<int>(data: count);
    }

    [HttpGet("by-status/{status}")]
    [SwaggerOperation(OperationId = "GetPathMarksBySyncStatus")]
    public async Task<ListResponse<PathMark>> GetBySyncStatus(PathMarkSyncStatus status)
    {
        var items = await service.GetBySyncStatus(status);
        return new ListResponse<PathMark>(items);
    }

    [HttpPost]
    [SwaggerOperation(OperationId = "AddPathMark")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<SingletonResponse<PathMark>> Add([FromBody] PathMark mark)
    {
        try { return new(await service.Add(mark)); }
        catch (DuplicatePathMarkException error) { return new(409, error.Message); }
    }

    [HttpPost("quick-import")]
    [Bakabase.Service.Components.RemoteAccess.RemoteAccessible(PathParameters = [nameof(path)])]
    [SwaggerOperation(OperationId = "EnsureQuickImport")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<SingletonResponse<QuickImportReceipt>> EnsureQuickImport([FromQuery] string path,
        [FromBody] QuickImportInputModel input, CancellationToken ct) =>
        new(await service.EnsureQuickImport(path, input, ct));

    [HttpPost("batch")]
    [SwaggerOperation(OperationId = "AddPathMarks")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<ListResponse<PathMark>> AddRange([FromBody] List<PathMark> marks)
    {
        try { return new(await service.AddRange(marks)); }
        catch (DuplicatePathMarkException error) { return new(409, error.Message); }
    }

    [HttpPut("{id:int}")]
    [SwaggerOperation(OperationId = "UpdatePathMark")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<BaseResponse> Update(int id, [FromBody] PathMark mark)
    {
        mark.Id = id;
        await service.Update(mark);
        return BaseResponseBuilder.Ok;
    }

    // A saved set can supply complete definitions without source IDs. Use the
    // same administration boundary as AddRange and Transfer for both phases.
    [HttpPost("copy")]
    [Bakabase.Service.Components.RemoteAccess.RemoteAccessible(false)]
    [SwaggerOperation(OperationId = "CopyPathMarks")]
    public async Task<SingletonResponse<PathMarkCopyResult>> CopyMarks([FromQuery] string targetRoot,
        [FromBody] PathMarkCopyInputModel input, CancellationToken ct) =>
        new(await service.CopyMarks(targetRoot, input, ct));

    [HttpGet("by-example")]
    [Bakabase.Service.Components.RemoteAccess.RemoteAccessible(PathParameters = [nameof(rootPath), nameof(samplePath)])]
    [SwaggerOperation(OperationId = "PreviewPathMarkExample")]
    public async Task<SingletonResponse<PathMarkExamplePreview>> PreviewExample([FromQuery] string rootPath,
        [FromQuery] string samplePath, CancellationToken ct) => new(await service.PreviewExample(rootPath, samplePath, ct));

    [HttpPost("by-example")]
    [Bakabase.Service.Components.RemoteAccess.RemoteAccessible(PathParameters = [nameof(rootPath), nameof(samplePath)])]
    [SwaggerOperation(OperationId = "ApplyPathMarkExample")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<SingletonResponse<PathMarkExampleResult>> ApplyExample([FromQuery] string rootPath,
        [FromQuery] string samplePath, [FromBody] PathMarkExampleInputModel input, CancellationToken ct) =>
        new(await service.ApplyExample(rootPath, samplePath, input, ct));

    [HttpPost("{id:int}/transfer")]
    [SwaggerOperation(OperationId = "TransferPathMark")]
    public async Task<SingletonResponse<PathMarkTransferResult>> Transfer(int id, [FromQuery] string sourcePath,
        [FromQuery] string destinationPath, [FromQuery] bool copy, CancellationToken ct) =>
        new(data: await service.Transfer(id, sourcePath, destinationPath, copy, ct));

    [HttpPost("{id:int}/resource-change/preview")]
    [SwaggerOperation(OperationId = "PreviewResourceMarkChange")]
    public async Task<SingletonResponse<ResourceMarkChangePreview>> PreviewResourceChange(int id,
        [FromBody] ResourceMarkChangePreviewRequest request, CancellationToken ct)
    {
        try { return new(data: await service.PreviewResourceChange(id, request.ConfigJson, ct)); }
        catch (RegexParseException) { return new(422, "Invalid regular expression."); }
    }

    [HttpPut("{id:int}/resource-change")]
    [SwaggerOperation(OperationId = "ApplyResourceMarkChange")]
    [ProductEvent("path_mark_configured", "path_marks")]
    public async Task<SingletonResponse<bool>> ApplyResourceChange(int id, [FromBody] ResourceMarkChangeRequest request,
        CancellationToken ct) => new(data: await service.ApplyResourceChange(id, request, ct));

    [HttpDelete("{id:int}")]
    [SwaggerOperation(OperationId = "SoftDeletePathMark")]
    public async Task<BaseResponse> SoftDelete(int id, [FromQuery] bool removeEffects = true)
    {
        if (removeEffects)
        {
            await service.SoftDelete(id);
        }
        else
        {
            await service.HardDelete(id);
        }
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("by-path")]
    [SwaggerOperation(OperationId = "SoftDeletePathMarksByPath")]
    public async Task<BaseResponse> SoftDeleteByPath([FromQuery] string path)
    {
        await service.SoftDeleteByPath(path);
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("{id:int}/hard")]
    [SwaggerOperation(OperationId = "HardDeletePathMark")]
    public async Task<BaseResponse> HardDelete(int id)
    {
        await service.HardDelete(id);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/sync/start")]
    [SwaggerOperation(OperationId = "StartSyncPathMark")]
    public async Task<BaseResponse> MarkAsSyncing(int id)
    {
        await service.MarkAsSyncing(id);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/sync/complete")]
    [SwaggerOperation(OperationId = "CompleteSyncPathMark")]
    public async Task<BaseResponse> MarkAsSynced(int id)
    {
        await service.MarkAsSynced(id);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/sync/fail")]
    [SwaggerOperation(OperationId = "FailSyncPathMark")]
    public async Task<BaseResponse> MarkAsFailed(int id, [FromBody] string? error)
    {
        await service.MarkAsFailed(id, error);
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("sync-status")]
    [SwaggerOperation(OperationId = "GetPathMarkSyncStatus")]
    public async Task<SingletonResponse<PathMarkSyncStatusResponse>> GetSyncStatus()
    {
        var pending = await service.GetPendingCount();
        var syncing = (await service.GetBySyncStatus(PathMarkSyncStatus.Syncing)).Count;
        var failed = (await service.GetBySyncStatus(PathMarkSyncStatus.Failed)).Count;

        return new SingletonResponse<PathMarkSyncStatusResponse>(new PathMarkSyncStatusResponse
        {
            PendingCount = pending,
            SyncingCount = syncing,
            FailedCount = failed
        });
    }

    [HttpPost("preview")]
    [SwaggerOperation(OperationId = "PreviewPathMarkMatchedPaths")]
    public async Task<ListResponse<PathMarkPreviewResult>> PreviewMatchedPaths([FromBody] PathMarkPreviewRequest request,
        CancellationToken ct)
    {
        try
        {
            var results = await service.PreviewMatchedPaths(request, ct);
            if (results.Count == 0 && !System.IO.File.Exists(request.Path))
            {
                // Only probe the selected root, after the storage policy check in the service.
                _ = Directory.EnumerateFileSystemEntries(request.Path).Any();
            }
            return new(results);
        }
        catch (RegexParseException) { return new(422, "Invalid regular expression."); }
        catch (System.Exception error) when (error is IOException or System.UnauthorizedAccessException)
        {
            return new(404, "The selected path is unavailable.");
        }
    }

    /// <summary>
    /// Check if paths of path marks exist on the file system
    /// Returns a dictionary of path to existence status
    /// </summary>
    [HttpGet("check-paths-exist")]
    [SwaggerOperation(OperationId = "CheckPathMarkPathsExist")]
    public async Task<SingletonResponse<Dictionary<string, bool>>> CheckPathsExist()
    {
        var paths = await service.GetAllPaths();
        var results = new Dictionary<string, bool>();
        foreach (var path in paths)
        {
            results[path] = System.IO.Directory.Exists(path) || System.IO.File.Exists(path);
        }
        return new SingletonResponse<Dictionary<string, bool>>(results);
    }

    /// <summary>
    /// Migrate path marks from old path to new path
    /// This will update the path of all marks with the old path to the new path
    /// </summary>
    [HttpPost("migrate-path")]
    [SwaggerOperation(OperationId = "MigratePathMarkPath")]
    public async Task<BaseResponse> MigratePath([FromBody] PathMigrationRequest request)
    {
        await service.MigratePath(request.OldPath, request.NewPath);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Start synchronization of all pending path marks
    /// </summary>
    [HttpPost("sync/start-all")]
    [SwaggerOperation(OperationId = "StartPathMarkSyncAll")]
    public async Task<BaseResponse> StartSyncAll()
    {
        await syncService.EnqueueSync();
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Start synchronization of specific path marks
    /// </summary>
    [HttpPost("sync/start")]
    [SwaggerOperation(OperationId = "StartPathMarkSync")]
    public async Task<BaseResponse> StartSync([FromBody] int[] markIds)
    {
        if (markIds.Length == 0)
        {
            return BaseResponseBuilder.Ok;
        }

        await syncService.EnqueueSync(markIds);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Start synchronization of all path marks on a specific path
    /// </summary>
    [HttpPost("sync/by-path")]
    [SwaggerOperation(OperationId = "StartPathMarkSyncByPath")]
    public async Task<BaseResponse> StartSyncByPath([FromQuery] string path)
    {
        var marks = await service.GetByPath(path);
        if (marks.Count == 0)
        {
            return BaseResponseBuilder.Ok;
        }

        var markIds = marks.Select(m => m.Id).ToArray();
        await syncService.EnqueueSync(markIds);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Force a full re-sync of every existing path mark — re-marks them as Pending
    /// (except those already PendingDelete or actively Syncing) and triggers a sync.
    /// Use this to recover from any state where the index of effects has drifted.
    /// </summary>
    [HttpPost("sync/force-all")]
    [SwaggerOperation(OperationId = "ForceResyncAllPathMarks")]
    public async Task<BaseResponse> ForceResyncAll()
    {
        var allMarks = await service.GetAll(m => !m.IsDeleted);
        var markIds = allMarks
            .Where(m => m.SyncStatus != PathMarkSyncStatus.Syncing)
            .Select(m => m.Id)
            .ToArray();

        if (markIds.Length == 0)
        {
            return BaseResponseBuilder.Ok;
        }

        await syncService.EnqueueSync(markIds);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Start resource synchronization for a specific source (e.g., Steam, DLsite, ExHentai).
    /// This triggers resource discovery from the source, and if new resources are found,
    /// related property/media library marks are automatically set to pending for sync.
    /// </summary>
    [HttpPost("sync/by-source")]
    [SwaggerOperation(OperationId = "StartSyncBySource")]
    public async Task<BaseResponse> StartSyncBySource([FromQuery] ResourceSource source)
    {
        await syncService.EnqueueSync(source);
        return BaseResponseBuilder.Ok;
    }
}

public class PathMarkSyncStatusResponse
{
    public int PendingCount { get; set; }
    public int SyncingCount { get; set; }
    public int FailedCount { get; set; }
}

public class PathMigrationRequest
{
    public string OldPath { get; set; } = null!;
    public string NewPath { get; set; } = null!;
}
