using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.InsideWorld.Business.Components.PluginHost;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Models.Input;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

/// <summary>
/// Unified digital-platform holdings endpoints serving all built-in and external platform plugins
/// (<c>core.steam</c>, external store/gallery plugins, etc.) with zero site-specific routes.
/// </summary>
[ApiController]
[Route("~/platform-holdings")]
public sealed class PlatformHoldingsController(
    IPlatformHoldingService holdingService,
    LegacyPlatformHoldingImporter legacyImporter,
    BTaskManager btm) : ControllerBase
{
    public const string SyncTaskPrefix = "SyncPlatformHoldings_";

    [RemoteAccessible]
    [HttpGet]
    [SwaggerOperation(OperationId = "SearchPlatformHoldings")]
    public async Task<SearchResponse<PlatformHoldingViewModel>> Search(
        [FromQuery] int? sourceSlotId = null,
        [FromQuery] string? pluginId = null,
        [FromQuery] string? keyword = null,
        [FromQuery] bool showHidden = false,
        [FromQuery] bool? localOnly = null,
        [FromQuery] int pageIndex = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken ct = default)
    {
        var result = await holdingService.SearchAsync(new PlatformHoldingSearchRequest
        {
            SourceSlotId = sourceSlotId,
            PluginId = pluginId,
            Keyword = keyword,
            ShowHidden = showHidden,
            LocalOnly = localOnly,
            PageIndex = pageIndex,
            PageSize = pageSize
        }, ct);

        return new SearchResponse<PlatformHoldingViewModel>(result.Items, result.TotalCount, result.PageIndex, result.PageSize);
    }

    [RemoteAccessible]
    [HttpGet("{id:int}")]
    [SwaggerOperation(OperationId = "GetPlatformHoldingById")]
    public async Task<SingletonResponse<PlatformHoldingViewModel>> GetById(int id, CancellationToken ct)
    {
        var item = await holdingService.GetByIdAsync(id, ct);
        return item == null
            ? SingletonResponseBuilder<PlatformHoldingViewModel>.Build(ResponseCode.NotFound,
                $"Platform holding #{id} does not exist.")
            : new SingletonResponse<PlatformHoldingViewModel>(item);
    }

    [RemoteAccessible]
    [HttpGet("sources/{sourceSlotId:int}/by-key")]
    [SwaggerOperation(OperationId = "GetPlatformHoldingBySourceKey")]
    public async Task<SingletonResponse<PlatformHoldingViewModel>> GetBySourceKey(
        int sourceSlotId,
        [FromQuery] string sourceKey,
        CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(sourceKey))
        {
            return SingletonResponseBuilder<PlatformHoldingViewModel>.BuildBadRequest("sourceKey is required.");
        }

        var item = await holdingService.GetBySourceKeyAsync(sourceSlotId, sourceKey, ct);
        return item == null
            ? SingletonResponseBuilder<PlatformHoldingViewModel>.Build(ResponseCode.NotFound,
                $"Platform holding '{sourceKey}' was not found in source slot #{sourceSlotId}.")
            : new SingletonResponse<PlatformHoldingViewModel>(item);
    }

    [HttpPut("{id:int}/hidden")]
    [SwaggerOperation(OperationId = "SetPlatformHoldingHidden")]
    public async Task<SingletonResponse<PlatformHoldingViewModel>> SetHidden(
        int id,
        [FromBody] PlatformHoldingSetHiddenInputModel input,
        CancellationToken ct)
    {
        try
        {
            var updated = await holdingService.SetHiddenAsync(id, input.IsHidden, ct);
            return new SingletonResponse<PlatformHoldingViewModel>(updated);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PlatformHoldingViewModel>.Build(ResponseCode.NotFound, ex.Message);
        }
    }

    [HttpPut("{id:int}/resource")]
    [SwaggerOperation(OperationId = "BindPlatformHoldingResource")]
    public async Task<SingletonResponse<PlatformHoldingViewModel>> BindResource(
        int id,
        [FromBody] PlatformHoldingBindResourceInputModel input,
        CancellationToken ct)
    {
        try
        {
            var updated = await holdingService.BindResourceAsync(id, input.ResourceId, input.LocalPath, ct);
            return new SingletonResponse<PlatformHoldingViewModel>(updated);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PlatformHoldingViewModel>.Build(ResponseCode.NotFound, ex.Message);
        }
    }

    [HttpDelete("{id:int}")]
    [SwaggerOperation(OperationId = "DeletePlatformHolding")]
    public async Task<BaseResponse> Delete(int id, CancellationToken ct)
    {
        try
        {
            await holdingService.DeleteAsync(id, ct);
            return BaseResponseBuilder.Ok;
        }
        catch (KeyNotFoundException ex)
        {
            return BaseResponseBuilder.Build(ResponseCode.NotFound, ex.Message);
        }
    }

    [HttpPost("sources/{sourceSlotId:int}/sync")]
    [SwaggerOperation(OperationId = "SyncPlatformHoldings")]
    public async Task<BaseResponse> SyncSource(int sourceSlotId)
    {
        var taskId = $"{SyncTaskPrefix}{sourceSlotId}";
        await btm.Start(taskId, () => BTaskBuilder.Create(taskId)
            .Named(() => $"Sync platform holdings (#{sourceSlotId})")
            .Describe(() => $"Synchronize owned or favorited holdings for source slot #{sourceSlotId}.")
            .Persistent()
            .ReplaceIfExists()
            .WithServiceProvider(HttpContext.RequestServices)
            .Run(async args =>
            {
                await holdingService.SyncFromPluginAsync(
                    sourceSlotId,
                    async (percentage, count) =>
                    {
                        await args.UpdateTask(t =>
                        {
                            t.Percentage = percentage;
                            t.Process = count.ToString();
                        });
                    },
                    args.CancellationToken);
            }));

        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/actions/{actionId}")]
    [SwaggerOperation(OperationId = "InvokePlatformHoldingAction")]
    public async Task<SingletonResponse<PluginActionInvokeResponseViewModel>> InvokeHoldingAction(
        int id,
        string actionId,
        [FromBody] PluginActionInvokeInputModel? input,
        CancellationToken ct)
    {
        try
        {
            var result = await holdingService.InvokeHoldingActionAsync(id, actionId, input?.Payload, ct);
            return new SingletonResponse<PluginActionInvokeResponseViewModel>(
                new PluginActionInvokeResponseViewModel { Result = result });
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginActionInvokeResponseViewModel>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is InvalidOperationException or ArgumentException or NotSupportedException)
        {
            return SingletonResponseBuilder<PluginActionInvokeResponseViewModel>.BuildBadRequest(ex.Message);
        }
    }

    [HttpPost("import-legacy")]
    [SwaggerOperation(OperationId = "ImportLegacyPlatformHoldings")]
    public async Task<SingletonResponse<int>> ImportLegacy(CancellationToken ct)
    {
        var imported = await legacyImporter.ImportMissingHoldingsAsync(ct);
        return new SingletonResponse<int>(imported);
    }
}
