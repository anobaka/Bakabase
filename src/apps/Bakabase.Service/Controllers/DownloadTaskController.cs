using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Downloader.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Business.Components.Downloader.Models.Db;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions.Slots;
using Bakabase.InsideWorld.Models.Models.Aos;
using Bakabase.InsideWorld.Models.RequestModels;
using Bakabase.Service.Models.Input;
using Bakabase.Service.Components.RemoteAccess;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Localization;
using Swashbuckle.AspNetCore.Annotations;
using DownloadTask = Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.DownloadTask;

namespace Bakabase.Service.Controllers;

[Route("~/download-task")]
public class DownloadTaskController : Controller
{
    private readonly IProviderSlotRegistry? _providers;
    private readonly IStringLocalizer<SharedResource> _localizer;
    private readonly DownloadTaskService _service;
    private readonly DownloadRecordService _recordService;
    private readonly IDownloaderFactory _downloaderFactory;

    public DownloadTaskController(DownloadTaskService service, IStringLocalizer<SharedResource> localizer,
        IDownloaderFactory downloaderFactory, DownloadRecordService recordService, IProviderSlotRegistry? providers = null)
    {
        _service = service;
        _localizer = localizer;
        _providers = providers;
        _downloaderFactory = downloaderFactory;
        _recordService = recordService;
    }

    [SwaggerOperation(OperationId = "GetAllDownloaderDefinitions")]
    [HttpGet("downloaders/definitions")]
    public async Task<ListResponse<DownloaderDefinition>>
        GetAllDownloaderDefinitions()
    {
        return new ListResponse<DownloaderDefinition>(_downloaderFactory.GetDefinitions());
    }

    [SwaggerOperation(OperationId = "GetAllDownloadTasks")]
    [HttpGet]
    public async Task<ListResponse<DownloadTask>> GetAll()
    {
        return new ListResponse<DownloadTask>(await _service.GetAllDto());
    }

    [HttpGet("summary")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "GetDownloadTaskSummary")]
    public async Task<SingletonResponse<TaskSummary>> GetSummary([FromQuery] ThirdPartyId? thirdPartyId = null)
    {
        return new SingletonResponse<TaskSummary>(await _service.GetSummary(thirdPartyId));
    }

    [HttpGet("executions")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "GetDownloadTaskExecutions")]
    public async Task<ListResponse<Bakabase.Service.Models.View.DownloadTaskExecutionSummary>> GetExecutions(
        [FromQuery] int[] ids, [FromServices] Bakabase.Service.Components.Downloader.DownloadTaskExecutionService executions)
    {
        if (ids.Length > 500) return ListResponseBuilder<Bakabase.Service.Models.View.DownloadTaskExecutionSummary>
            .BuildBadRequest("At most 500 task ids can be queried at once.");
        return new(await executions.GetAsync(ids.Distinct().ToArray(), HttpContext.RequestAborted));
    }

    [SwaggerOperation(OperationId = "GetDownloadTask")]
    [HttpGet("{id}")]
    public async Task<SingletonResponse<DownloadTask>> Get(int id)
    {
        return new SingletonResponse<DownloadTask>(await _service.GetDto(id));
    }

    [HttpGet("{id}/open-target")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "GetDownloadTaskOpenTarget")]
    public async Task<SingletonResponse<DownloadTaskOpenTarget>> GetOpenTarget(int id,
        [FromServices] BakabaseDbContext db, [FromServices] DownloadResultService results)
    {
        var target = await new DownloadTaskOutputLocator(db, results.ExHentaiLedger)
            .GetAsync(id, HttpContext.RequestAborted);
        return target == null
            ? SingletonResponseBuilder<DownloadTaskOpenTarget>.Build(ResponseCode.NotFound,
                "No downloaded file or output directory is available for this task.")
            : new SingletonResponse<DownloadTaskOpenTarget>(target);
    }

    [HttpPost("records/query")]
    [SwaggerOperation(OperationId = "QueryDownloadRecords")]
    public async Task<ListResponse<DownloadRecordDbModel>> QueryRecords(
        [FromBody] DownloadRecordQueryInputModel model)
    {
        var records = await _recordService.Query(model.ThirdPartyId, model.Keys);
        return new ListResponse<DownloadRecordDbModel>(records);
    }

    [HttpPost("keys/query")]
    [SwaggerOperation(OperationId = "QueryDownloadTaskKeyStatuses")]
    public async Task<ListResponse<DownloadTaskKeyStatus>> QueryKeyStatuses(
        [FromBody] DownloadRecordQueryInputModel model)
    {
        var statuses = await _service.QueryKeyStatuses(model.ThirdPartyId, model.Keys);
        return new ListResponse<DownloadTaskKeyStatus>(statuses);
    }

    [HttpPost]
    [SwaggerOperation(OperationId = "AddDownloadTask")]
    public async Task<ListResponse<DownloadTask>> Add([FromBody] DownloadTaskAddInputModel model)
    {
        if (!_downloaderFactory.IsAvailable(model.ThirdPartyId, model.Type))
            return ListResponseBuilder<DownloadTask>.Build(ResponseCode.Conflict,
                "Install or enable the downloader plugin before adding tasks.");
        var helper = _downloaderFactory.GetHelper(model.ThirdPartyId, model.Type);
        var tasks = await helper.BuildTasks(model);
        if (tasks.Any())
        {
            if (!model.IsDuplicateAllowed)
            {
                var existedTasks = await _service.GetAllDto();
                var similarTasks = tasks.ToDictionary(a => a, a =>
                {
                    var sts = existedTasks.Where(c =>
                            c.ThirdPartyId == a.ThirdPartyId && c.Type == a.Type && c.Key == a.Key)
                        .ToArray();
                    return string.Join(',', sts.Select(c => c.Name ?? c.Key));
                }).Where(a => a.Value.IsNotEmpty()).ToDictionary(a => a.Key.Name ?? a.Key.Key, a => a.Value);
                if (similarTasks.Any())
                    return ListResponseBuilder<DownloadTask>.Build(ResponseCode.Conflict,
                        _localizer[SharedResource.Downloader_MayBeDuplicate,
                            string.Join(Environment.NewLine, similarTasks.Select(a => $"{a.Key}: {a.Value}"))]);
            }

            return await _service.AddRange(tasks);
        }

        return ListResponseBuilder<DownloadTask>.NotModified;
    }

    [HttpDelete("{id}")]
    [SwaggerOperation(OperationId = "DeleteDownloadTask")]
    public async Task<BaseResponse> Delete(int id)
    {
        return await Delete(new DownloadTaskDeleteInputModel([id]));
    }

    [HttpDelete]
    [SwaggerOperation(OperationId = "DeleteDownloadTasks")]
    public async Task<BaseResponse> Delete([FromBody] DownloadTaskDeleteInputModel model)
    {
        return await _service.Delete(model);
    }

    [HttpPut("{id}")]
    [SwaggerOperation(OperationId = "PutDownloadTask")]
    public async Task<BaseResponse> Put(int id, [FromBody] DownloadTaskPutInputModel task)
    {
        return await _service.StopAndUpdateByKey(id, t =>
        {
            t.Interval = task.Interval;
            t.Checkpoint = task.Checkpoint;
            t.StartPage = task.StartPage;
            t.EndPage = task.EndPage;
            t.AutoRetry = task.AutoRetry;
            t.Options = task.Options;
            // Only overwrite when provided so existing callers that omit the path
            // (and the non-empty download-path invariant) are preserved.
            if (!string.IsNullOrEmpty(task.DownloadPath))
            {
                t.DownloadPath = task.DownloadPath;
            }
        });
    }

    [HttpPost("download")]
    [SwaggerOperation(OperationId = "StartDownloadTasks")]
    public async Task<BaseResponse> StartAll([FromBody] DownloadTaskStartRequestModel model)
    {
        return await _service.Start(model.Ids.Any() ? t => Enumerable.Contains(model.Ids, t.Id) : null, model.ActionOnConflict,
            targeted: model.Ids.Any());
    }

    [HttpPost("{id}/direct-download")]
    [SwaggerOperation(OperationId = "DirectDownloadTask")]
    public Task<BaseResponse> DirectDownload(int id, [FromBody] DownloadTaskDirectDownloadRequestModel model) =>
        _service.DirectDownload(id, model.ActionOnConflict);

    [HttpPost("{id}/bt-download")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "BtDownloadTask")]
    public Task<BaseResponse> BtDownload(int id, [FromBody] DownloadTaskBtDownloadRequestModel model) =>
        _service.BtDownload(id, model.ActionOnConflict);

    [HttpPost("{id}/torrent-file-download")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "TorrentFileDownloadTask")]
    public Task<BaseResponse> TorrentFileDownload(int id, [FromBody] DownloadTaskTorrentFileDownloadRequestModel model) =>
        _service.TorrentFileDownload(id, model.ActionOnConflict);

    [HttpDelete("download")]
    [SwaggerOperation(OperationId = "StopDownloadTasks")]
    public async Task<BaseResponse> StopAll([FromBody] int[] ids)
    {
        await _service.Stop(ids.Any() ? t => Enumerable.Contains(ids, t.Id) : null);
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("checkpoint")]
    [SwaggerOperation(OperationId = "ClearDownloadTaskCheckpoints")]
    public async Task<BaseResponse> ClearCheckpoints([FromBody] int[] ids)
    {
        return await _service.ClearCheckpoints(ids.Any() ? t => Enumerable.Contains(ids, t.Id) : null);
    }

    [HttpGet("xlsx")]
    [SwaggerOperation(OperationId = "ExportAllDownloadTasks")]
    public async Task<ActionResult> Export()
    {
        var xlsxBytes = await _service.Export();
        var filename = $"download-tasks-{DateTime.Now:yyyyMMddHHmmss}.xlsx";
        return File(xlsxBytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename);
    }

    [SwaggerOperation(OperationId = "GetDownloaderOptions")]
    [HttpGet("downloader/options/{thirdPartyId}")]
    public async Task<SingletonResponse<DownloaderOptions>> GetDownloaderOptions(ThirdPartyId thirdPartyId,
        [FromServices] IBOptions<DLsiteOptions> dlsiteOptions,
        [FromServices] IBOptions<DownloaderGlobalOptions> globalOptions, int taskType = 1)
    {
        // DLsite downloads run as background tasks rather than through IDownloaderHelper.
        // Its settings still use the same source/global directory rule and preview.
        if (thirdPartyId == ThirdPartyId.DLsite)
        {
            if (_providers != null && !_providers.ResolveBySlotId(ProviderSlotKind.ThirdParty, (int)thirdPartyId).IsActive)
                return SingletonResponseBuilder<DownloaderOptions>.Build(ResponseCode.NotFound, "The downloader is unavailable.");
            var options = dlsiteOptions.Value;
            return new SingletonResponse<DownloaderOptions>(new DownloaderOptions
            {
                Cookie = options.Cookie,
                DefaultPath = options.DefaultPath,
                EffectiveDefaultPath = DownloadDirectoryResolver.Resolve(null, options.DefaultPath,
                    globalOptions.Value.DefaultDownloadPath, ThirdPartyId.DLsite),
                MaxConcurrency = options.MaxConcurrency,
                RequestInterval = options.RequestInterval,
                NamingConvention = options.NamingConvention,
                SkipExisting = options.SkipExisting,
                MaxRetries = options.MaxRetries,
                RequestTimeout = options.RequestTimeout
            });
        }
        if (!_downloaderFactory.IsAvailable(thirdPartyId, taskType))
            return SingletonResponseBuilder<DownloaderOptions>.Build(ResponseCode.NotFound, "The downloader is unavailable.");
        return new SingletonResponse<DownloaderOptions>(await _downloaderFactory.GetHelper(thirdPartyId, taskType)
            .GetOptionsAsync());
    }

    [SwaggerOperation(OperationId = "PutDownloaderOptions")]
    [HttpPut("downloader/options/{thirdPartyId}")]
    public async Task<BaseResponse> PutDownloaderOptions(ThirdPartyId thirdPartyId, int taskType,
        [FromBody] DownloaderOptions options)
    {
        if (!_downloaderFactory.IsAvailable(thirdPartyId, taskType))
            return BaseResponseBuilder.Build(ResponseCode.NotFound, "The downloader is unavailable.");
        var helper = _downloaderFactory.GetHelper(thirdPartyId, taskType);
        await helper.PutOptionsAsync(options);
        return BaseResponseBuilder.Ok;
    }


    [HttpPost("exhentai")]
    [SwaggerOperation(OperationId = "AddExHentaiDownloadTask")]
    public async Task<BaseResponse> AddExHentaiTask([FromBody] ExHentaiDownloadTaskAddInputModel model)
    {
        var baseModel = new DownloadTaskAddInputModel
        {
            Type = (int)model.Type,
            ThirdPartyId = ThirdPartyId.ExHentai,
            Keys = [model.Link],
            AutoRetry = false
        };


        return await Add(baseModel);
    }
}
