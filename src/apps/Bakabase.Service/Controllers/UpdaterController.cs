using System;
using System.Threading.Tasks;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.Service.Components.Changelog;
using Bakabase.Service.Components.Federation;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;
using Bakabase.Service.Models.View;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Hosting;
using Bakabase.Service.Components;
using Bakabase.Service.Components.ServerData;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers
{
    [Route("~/updater")]
    public class UpdaterController : Controller
    {
        private readonly DesktopAppUpdater _appUpdater;
        private readonly IGuiAdapter _guiAdapter;
        private readonly IHostApplicationLifetime _lifetime;
        private readonly ChangelogService? _changelogService;
        private readonly IBOptionsManager<AppOptions>? _appOptionsManager;

        public UpdaterController(
            DesktopAppUpdater appUpdater,
            IGuiAdapter guiAdapter,
            IHostApplicationLifetime lifetime,
            ChangelogService? changelogService = null,
            IBOptionsManager<AppOptions>? appOptionsManager = null)
        {
            _appUpdater = appUpdater;
            _guiAdapter = guiAdapter;
            _lifetime = lifetime;
            _changelogService = changelogService;
            _appOptionsManager = appOptionsManager;
        }

        private bool IsSourceEditorLocal() => HttpContext.GetRemoteAccessContext() is { IsLoopback: true } &&
            !Request.Headers.Authorization.ToString().TrimStart().StartsWith(RemoteRequestSignature.Scheme, StringComparison.OrdinalIgnoreCase) &&
            FederationAccessMiddleware.IsLocalCaller(HttpContext);

        [HttpGet("app/source")]
        [RunsOnUserMachine(Reason = "Update sources belong to this desktop installation.", HasBrowserFallback = true)]
        [SwaggerOperation(OperationId = "GetAppUpdateSource")]
        public ActionResult<SingletonResponse<AppUpdateSourceView>> GetAppUpdateSource()
        {
            if (!IsSourceEditorLocal()) return StatusCode(403);
            return new SingletonResponse<AppUpdateSourceView>(_appUpdater.DescribeSource());
        }

        [HttpPut("app/source")]
        [RunsOnUserMachine(Reason = "Update sources belong to this desktop installation.")]
        [SwaggerOperation(OperationId = "SetAppUpdateSource")]
        public async Task<ActionResult<SingletonResponse<AppUpdateSourceView>>> SetAppUpdateSource(
            [FromBody] AppUpdateSourceInput input)
        {
            if (!IsSourceEditorLocal()) return StatusCode(403);
            if (input == null || !ModelState.IsValid) return BadRequest(BaseResponseBuilder.BuildBadRequest("Invalid update source."));
            if (_guiAdapter is NullGuiAdapter) return Conflict(ServerUpdateResponse());
            try { return new SingletonResponse<AppUpdateSourceView>(await _appUpdater.SetSource(input.BaseUrl)); }
            catch (ArgumentException e) { return BadRequest(BaseResponseBuilder.BuildBadRequest(e.Message)); }
            catch (InvalidOperationException e) { return Conflict(BaseResponseBuilder.BuildBadRequest(e.Message)); }
        }

        [HttpGet("app/new-version")]
        [SwaggerOperation(OperationId = "GetNewAppVersion")]
        public async Task<SingletonResponse<AppVersionCheckViewModel>> CheckNewAppVersion()
        {
            if (_guiAdapter is NullGuiAdapter)
            {
                if (_changelogService == null || _appOptionsManager == null)
                {
                    return new SingletonResponse<AppVersionCheckViewModel>(new AppVersionCheckViewModel
                    {
                        RunningVersion = ServerAppDataImport.RunningVersion.ToString(),
                        UpdateCheckUnavailable = true,
                        ManualUpdateOnly = true
                    });
                }

                var serverVersion = await _changelogService.GetServerUpdateInfoAsync(
                    ServerAppDataImport.RunningVersion.ToString(),
                    _appOptionsManager.Value.EnablePreReleaseChannel,
                    HttpContext.RequestAborted);
                if (serverVersion == null)
                {
                    return new SingletonResponse<AppVersionCheckViewModel>
                    {
                        Code = (int) ResponseCode.SystemError,
                        Message = "Could not reach the release archive."
                    };
                }

                return new SingletonResponse<AppVersionCheckViewModel>(serverVersion);
            }

            return new SingletonResponse<AppVersionCheckViewModel>(
                AppVersionCheckViewModel.From(await _appUpdater.CheckNewVersion()));
        }

        [HttpPost("app/update")]
        [SwaggerOperation(OperationId = "StartUpdatingApp")]
        public async Task<BaseResponse> StartUpdatingApp()
        {
            if (_guiAdapter is NullGuiAdapter) return ServerUpdateResponse();
            return await _appUpdater.StartUpdating();
        }

        [HttpDelete("app/update")]
        [SwaggerOperation(OperationId = "StopUpdatingApp")]
        public async Task<BaseResponse> StopUpdatingApp()
        {
            await _appUpdater.StopUpdating();
            return BaseResponseBuilder.Ok;
        }

        [HttpPost("app/restart")]
        [SwaggerOperation(OperationId = "RestartAndUpdateApp")]
        public async Task<BaseResponse> RestartAndUpdateApp()
        {
            if (_guiAdapter is NullGuiAdapter) return ServerUpdateResponse();
            // Validate the downloaded package before acknowledging the request. The response
            // must finish before stopping the web host; the shell then keeps a native progress
            // window visible while it releases tasks, database connections and the host.
            var workspace = SetupChildConnection.Current;
            if (workspace != null) await workspace.ReserveRestartAsync();
            var reserved = false;
            var prepared = false;
            try
            {
                var launchUpdater = await _appUpdater.PrepareUpdateRestart(workspace?.ParentProcessId);
                prepared = true;
                if (_guiAdapter is IUpdateRestartCoordinator coordinator)
                {
                    if (!coordinator.TryReserveUpdateRestart(launchUpdater))
                    {
                        return BaseResponseBuilder.BuildBadRequest("Bakabase is already closing or updating.");
                    }

                    Response.OnCompleted(() =>
                    {
                        coordinator.BeginReservedUpdateRestart();
                        return Task.CompletedTask;
                    });
                    // OnCompleted is not guaranteed if the browser disconnects during the
                    // response. The user already requested the update, so start the same
                    // reserved path on abort too; the coordinator ignores a duplicate start.
                    HttpContext.RequestAborted.Register(coordinator.BeginReservedUpdateRestart);
                }
                else
                {
                    if (_lifetime.ApplicationStopping.IsCancellationRequested)
                    {
                        return BaseResponseBuilder.BuildBadRequest("Bakabase is already closing.");
                    }

                    // Headless host: its services stop before ApplicationStopped starts Velopack.
                    _lifetime.ApplicationStopped.Register(launchUpdater);
                    Response.OnCompleted(() =>
                    {
                        _lifetime.StopApplication();
                        return Task.CompletedTask;
                    });
                    HttpContext.RequestAborted.Register(_lifetime.StopApplication);
                }

                reserved = true;
                return BaseResponseBuilder.Ok;
            }
            finally
            {
                if (prepared && !reserved) await _appUpdater.CancelPreparedRestart();
                if (!reserved && workspace != null) await workspace.ReserveRestartAsync(release: true);
            }
        }

        private static BaseResponse ServerUpdateResponse() => BaseResponseBuilder.BuildBadRequest(
            "Update the standalone server by replacing its Docker image or server release, then restart with the same appdata directory.");
    }
}
