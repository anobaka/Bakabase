using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.Modules.Alias.Abstractions.Models.Domain;
using Bakabase.Modules.Alias.Abstractions.Services;
using Bakabase.Modules.Alias.Models.Input;
using Bakabase.Service.Models.Input;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Components.Storage;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Org.BouncyCastle.Math.EC.Rfc7748;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Service.Components.RemoteAccess;

namespace Bakabase.Service.Controllers
{
    [Route("~/play-history")]
    public class PlayHistoryController(IPlayHistoryService service) : Controller
    {
        [SwaggerOperation(OperationId = "SearchPlayHistories")]
        [RemoteAccessible]
        [HttpGet]
        public async Task<SearchResponse<PlayHistoryDbModel>> SearchGroups(PlayHistorySearchInputModel model)
        {
            return await service.Search(null, model.PageIndex, model.PageSize);
        }

        [SwaggerOperation(OperationId = "GetInProgressConsumption")]
        [RemoteAccessible]
        [HttpGet("progress/in-progress")]
        public async Task<ListResponse<ResourceConsumptionProgressDbModel>> GetInProgress(
            [FromServices] IResourceConsumptionProgressService progressService,
            [FromQuery] int pageSize = 20,
            [FromQuery] bool includeCompleted = false)
        {
            return new ListResponse<ResourceConsumptionProgressDbModel>(
                await progressService.GetInProgress(pageSize, includeCompleted));
        }

        [SwaggerOperation(OperationId = "GetConsumptionProgressByResources")]
        [RemoteAccessible]
        [HttpGet("progress/by-resources")]
        public async Task<ListResponse<ResourceConsumptionProgressDbModel>> GetProgressByResources(
            [FromServices] IResourceConsumptionProgressService progressService,
            [FromQuery] int[] ids)
        {
            return new ListResponse<ResourceConsumptionProgressDbModel>(
                await progressService.GetByResourceIds(ids ?? []));
        }

        [SwaggerOperation(OperationId = "GetResourceConsumptionProgress")]
        [RemoteAccessible]
        [HttpGet("progress/{resourceId:int}")]
        public async Task<SingletonResponse<ResourceConsumptionProgressDbModel?>> GetProgress(
            int resourceId,
            [FromServices] IResourceConsumptionProgressService progressService)
        {
            return new SingletonResponse<ResourceConsumptionProgressDbModel?>(
                await progressService.GetByResourceId(resourceId));
        }

        [SwaggerOperation(OperationId = "PutResourceConsumptionProgress")]
        [RemoteAccessible]
        [HttpPut("progress/{resourceId:int}")]
        public async Task<SingletonResponse<ResourceConsumptionProgressDbModel>> PutProgress(
            int resourceId,
            [FromBody] ResourceConsumptionProgressInputModel model,
            [FromServices] IResourceConsumptionProgressService progressService)
        {
            var saved = await progressService.Upsert(new ResourceConsumptionProgressDbModel
            {
                ResourceId = resourceId,
                ItemKey = model.ItemKey,
                MediaType = model.MediaType,
                PositionSeconds = model.PositionSeconds,
                DurationSeconds = model.DurationSeconds,
                PageIndex = model.PageIndex,
                TotalPages = model.TotalPages,
                ReadingMode = model.ReadingMode,
                Completed = model.Completed
            });
            return new SingletonResponse<ResourceConsumptionProgressDbModel>(saved);
        }

        [SwaggerOperation(OperationId = "DeleteResourceConsumptionProgress")]
        [RemoteAccessible]
        [HttpDelete("progress/{resourceId:int}")]
        public async Task<BaseResponse> DeleteProgress(
            int resourceId,
            [FromServices] IResourceConsumptionProgressService progressService)
        {
            await progressService.DeleteByResourceId(resourceId);
            return BaseResponseBuilder.Ok;
        }
    }
}