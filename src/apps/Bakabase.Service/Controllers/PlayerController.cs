using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Bakabase.Modules.Player.Abstractions.Components;
using Bakabase.Modules.Player.Abstractions.Models.Domain;
using Bakabase.Modules.Player.Abstractions.Models.Input;
using Bakabase.Modules.Player.Abstractions.Services;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Service.Components.RemoteAccess;

namespace Bakabase.Service.Controllers
{
    [Route("~/player")]
    public class PlayerController(
        IBatchPlayService batchPlayService,
        IBatchPlayResourceSource batchPlayResourceSource,
        IBatchPlayPlaylistSource batchPlayPlaylistSource,
        IDevicePlaybackPreferencesStore devicePlaybackPreferencesStore) : Controller
    {
        [SwaggerOperation(OperationId = "GetDevicePlaybackPreferences")]
        [RunsOnUserMachine(Reason = "Playback preferences belong to the device you are using.")]
        [HttpGet("device-playback/preferences")]
        public async Task<SingletonResponse<DevicePlaybackPreferences>> GetDevicePlaybackPreferences()
        {
            Response.Headers.CacheControl = "no-store";
            return new(await devicePlaybackPreferencesStore.ReadAsync(HttpContext.RequestAborted));
        }

        [SwaggerOperation(OperationId = "SetDevicePlaybackPreferences")]
        [RunsOnUserMachine(Reason = "Playback preferences belong to the device you are using.")]
        [HttpPut("device-playback/preferences")]
        [RequestSizeLimit(16 * 1024)]
        public async Task<BaseResponse> SetDevicePlaybackPreferences([FromBody] DevicePlaybackPreferences model)
        {
            if (!ModelState.IsValid || model == null)
            {
                Response.StatusCode = 400;
                return BaseResponseBuilder.BuildBadRequest("Choose valid device playback preferences.");
            }

            try
            {
                model.Validate();
                await devicePlaybackPreferencesStore.WriteAsync(model, HttpContext.RequestAborted);
                return BaseResponseBuilder.Ok;
            }
            catch (ArgumentException e)
            {
                Response.StatusCode = 400;
                return BaseResponseBuilder.BuildBadRequest(e.Message);
            }
        }

        [SwaggerOperation(OperationId = "SetDevicePlaybackMethodPriority")]
        [RunsOnUserMachine(Reason = "Playback method priority belongs to this device.")]
        [HttpPatch("device-playback/preferences")]
        [RequestSizeLimit(16 * 1024)]
        public async Task<BaseResponse> SetDevicePlaybackMethodPriority([FromBody] DevicePlaybackPriorityInputModel model)
        {
            if (!ModelState.IsValid || model == null)
            {
                Response.StatusCode = 400;
                return BaseResponseBuilder.BuildBadRequest("Choose each of the four playback methods once.");
            }
            try
            {
                await devicePlaybackPreferencesStore.SetMethodPriorityAsync(model.MethodPriority, HttpContext.RequestAborted);
                return BaseResponseBuilder.Ok;
            }
            catch (ArgumentException e)
            {
                Response.StatusCode = 400;
                return BaseResponseBuilder.BuildBadRequest(e.Message);
            }
        }

        /// <summary>
        /// What a selection of resources holds: the playable files of each, and the
        /// players their profiles configure.
        /// </summary>
        /// <remarks>
        /// Read by the desktop app's relay for a server it manages, which runs the same
        /// batch-play orchestration against its own installed players and its own filesystem. It is deliberately data
        /// only — nothing here starts, opens or writes anything.
        /// </remarks>
        [SwaggerOperation(OperationId = "GetBatchPlayResourceSnapshot")]
        [HttpPost("batch-play/resource-snapshot")]
        [RemoteAccessible]
        public async Task<SingletonResponse<BatchPlayResourceSnapshot>> GetBatchPlayResourceSnapshot(
            [FromBody] BatchPlayCandidatesInputModel model)
        {
            return new SingletonResponse<BatchPlayResourceSnapshot>(
                await batchPlayResourceSource.GetSnapshotAsync(model.ResourceIds, HttpContext.RequestAborted));
        }

        /// <summary>
        /// A playlist resolved to the files it would play, in order.
        /// </summary>
        /// <remarks>
        /// The client's half of playlist batch play. Resource items are already resolved
        /// to their playable files here, so a playlist behaves the same whether it is
        /// played by the server or by a client.
        /// </remarks>
        [SwaggerOperation(OperationId = "GetBatchPlayPlaylistSnapshot")]
        [HttpGet("playlist/{playlistId:int}/batch-play/snapshot")]
        [RemoteAccessible]
        public async Task<SingletonResponse<BatchPlayPlaylistSnapshot?>> GetBatchPlayPlaylistSnapshot(int playlistId)
        {
            return new SingletonResponse<BatchPlayPlaylistSnapshot?>(
                await batchPlayPlaylistSource.GetSnapshotAsync(playlistId, HttpContext.RequestAborted));
        }

        [SwaggerOperation(OperationId = "GetBatchPlayCandidates")]
        [RunsOnUserMachine(Reason = "The candidates depend on which players are installed on your machine.")]
        [HttpPost("batch-play/candidates")]
        public async Task<ListResponse<BatchPlayCandidate>> GetBatchPlayCandidates(
            [FromBody] BatchPlayCandidatesInputModel model)
        {
            var candidates =
                await batchPlayService.GetCandidatesAsync(model.ResourceIds, HttpContext.RequestAborted);
            return new ListResponse<BatchPlayCandidate>(candidates);
        }

        [SwaggerOperation(OperationId = "BatchPlayResources")]
        [RunsOnUserMachine(Reason = "A player starts on the machine you are sitting at.")]
        [HttpPost("batch-play")]
        public async Task<SingletonResponse<BatchPlayResult>> BatchPlay([FromBody] BatchPlayInputModel model)
        {
            try
            {
                var result = await batchPlayService.PlayAsync(model, HttpContext.RequestAborted);
                return new SingletonResponse<BatchPlayResult>(result);
            }
            catch (InvalidOperationException e)
            {
                // User-environment problems (player gone, files moved, …);
                // surface the message instead of a 500.
                return SingletonResponseBuilder<BatchPlayResult>.BuildBadRequest(e.Message);
            }
        }

        [SwaggerOperation(OperationId = "GetPlaylistBatchPlayCandidates")]
        [RunsOnUserMachine(Reason = "The candidates depend on which players are installed on your machine.")]
        [HttpGet("playlist/{playlistId:int}/batch-play/candidates")]
        public async Task<ListResponse<BatchPlayCandidate>> GetPlaylistBatchPlayCandidates(int playlistId)
        {
            try
            {
                var candidates =
                    await batchPlayService.GetPlaylistCandidatesAsync(playlistId, HttpContext.RequestAborted);
                return new ListResponse<BatchPlayCandidate>(candidates);
            }
            catch (InvalidOperationException e)
            {
                return ListResponseBuilder<BatchPlayCandidate>.BuildBadRequest(e.Message);
            }
        }

        [SwaggerOperation(OperationId = "BatchPlayPlaylist")]
        [RunsOnUserMachine(Reason = "A player starts on the machine you are sitting at.")]
        [HttpPost("playlist/{playlistId:int}/batch-play")]
        public async Task<SingletonResponse<BatchPlayResult>> BatchPlayPlaylist(int playlistId,
            [FromBody] PlaylistBatchPlayInputModel model)
        {
            try
            {
                var result = await batchPlayService.PlayPlaylistAsync(playlistId, model.PlayerKey,
                    HttpContext.RequestAborted);
                return new SingletonResponse<BatchPlayResult>(result);
            }
            catch (InvalidOperationException e)
            {
                return SingletonResponseBuilder<BatchPlayResult>.BuildBadRequest(e.Message);
            }
        }
    }
}
