using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.Network;
using Bakabase.Infrastructures.Components.App;
using Bakabase.Infrastructures.Components.App.Models.RequestModels;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components;
using Bakabase.InsideWorld.Business.Components.Configurations;
using Bakabase.InsideWorld.Business.Components.Configurations.Extensions;
using Bakabase.Abstractions.Models.Domain.Options;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Input;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Service.Extensions;
using Bakabase.Service.Models.Input;
using Bakabase.Service.Models.View;
using Bakabase.Service.Services;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.StandardValue.Abstractions.Configurations;
using Bakabase.Modules.StandardValue.Extensions;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Microsoft.Extensions.Localization;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Models.Db;
using Bootstrap.Components.Orm;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Services.Telemetry;

namespace Bakabase.Service.Controllers
{
    [Route("options")]
    public class OptionsController : Controller
    {
        private readonly IStringLocalizer<SharedResource> _prevLocalizer;
        private readonly IBOptionsManager<AppOptions> _appOptionsManager;
        private readonly BakabaseOptionsManagerPool _bakabaseOptionsManager;
        private readonly IGuiAdapter _guiAdapter;
        private readonly IPropertyService _propertyService;
        private readonly IPropertyLocalizer _propertyLocalizer;
        private readonly IResourceService _resourceService;
        private readonly IUserStoragePolicy _storagePolicy;

        public OptionsController(IStringLocalizer<SharedResource> prevLocalizer,
            IBOptionsManager<AppOptions> appOptionsManager, BakabaseOptionsManagerPool bakabaseOptionsManager,
            IGuiAdapter guiAdapter, IPropertyService propertyService, IPropertyLocalizer propertyLocalizer,
            IResourceService resourceService, IUserStoragePolicy storagePolicy)
        {
            _prevLocalizer = prevLocalizer;
            _appOptionsManager = appOptionsManager;
            _bakabaseOptionsManager = bakabaseOptionsManager;
            _guiAdapter = guiAdapter;
            _propertyService = propertyService;
            _propertyLocalizer = propertyLocalizer;
            this._resourceService = resourceService;
            _storagePolicy = storagePolicy;
        }

        [HttpGet("app")]
        [SwaggerOperation(OperationId = "GetAppOptions")]
        public async Task<SingletonResponse<AppOptions>> GetAppOptions()
        {
            return new SingletonResponse<AppOptions>(_appOptionsManager.Value);
        }

        [HttpPatch("app")]
        [SwaggerOperation(OperationId = "PatchAppOptions")]
        public async Task<BaseResponse> PatchAppOptions([FromBody] AppOptionsPatchRequestModel model)
        {
            if (model.MaxBackupVersions is < 1)
            {
                return BaseResponseBuilder.BuildBadRequest("The number of retained backup versions must be at least 1.");
            }

            UiTheme? newUiTheme = null;
            await _appOptionsManager.SaveAsync(options =>
            {
                if (model.Language.IsNotEmpty())
                {
                    var normalizedLanguage = AppService.NormalizeLanguageCode(model.Language);
                    if (options.Language != normalizedLanguage)
                    {
                        options.Language = normalizedLanguage;
                        AppService.SetCulture(options.Language);
                    }
                }

                if (model.EnableAnonymousDataTracking.HasValue)
                {
                    options.EnableAnonymousDataTracking = model.EnableAnonymousDataTracking.Value;
                }

                if (model.EnableAutomaticBackup.HasValue)
                {
                    options.EnableAutomaticBackup = model.EnableAutomaticBackup.Value;
                }

                if (model.MaxBackupVersions.HasValue)
                {
                    options.MaxBackupVersions = model.MaxBackupVersions.Value;
                }

                if (model.EnablePreReleaseChannel.HasValue)
                {
                    options.EnablePreReleaseChannel = model.EnablePreReleaseChannel.Value;
                }

                if (model.CloseBehavior.HasValue)
                {
                    options.CloseBehavior = model.CloseBehavior.Value;
                }

                if (model.UiTheme.HasValue && model.UiTheme != options.UiTheme)
                {
                    options.UiTheme = model.UiTheme.Value;
                    newUiTheme = model.UiTheme;
                }

                if (model.ListeningPorts != null)
                {
                    options.ListeningPorts = model.ListeningPorts;
                }

                if (model.AutoListeningPortCount.HasValue)
                {
                    options.AutoListeningPortCount = model.AutoListeningPortCount.Value;
                }

                if (model.TimeZoneId != null)
                {
                    options.TimeZoneId = model.TimeZoneId.Length == 0 ? null : model.TimeZoneId;
                }

            });

            if (model.EnableAnonymousDataTracking == false)
                HttpContext?.RequestServices.GetService<ProductTelemetry>()?.DiscardPending();

            if (newUiTheme.HasValue)
            {
                _guiAdapter.ChangeUiTheme(newUiTheme.Value);
            }

            return BaseResponseBuilder.Ok;
        }

        [HttpPut("app")]
        [SwaggerOperation(OperationId = "PutAppOptions")]
        public async Task<BaseResponse> PutAppOptions([FromBody] AppOptions model)
        {
            if (model.MaxBackupVersions < 1)
            {
                return BaseResponseBuilder.BuildBadRequest("The number of retained backup versions must be at least 1.");
            }

            await _appOptionsManager.SaveAsync(model);
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("ui")]
        [SwaggerOperation(OperationId = "GetUIOptions")]
        public async Task<SingletonResponse<UIOptions>> GetUIOptions()
        {
            return new SingletonResponse<UIOptions>(_bakabaseOptionsManager.Get<UIOptions>().Value);
        }

        [HttpPatch("ui")]
        [SwaggerOperation(OperationId = "PatchUIOptions")]
        public async Task<BaseResponse> PatchUIOptions([FromBody] UIOptionsPatchRequestModel model)
        {
            if (model.NavigationLayout?.Validate() is { } navigationError)
                return BaseResponseBuilder.BuildBadRequest(navigationError);
            if (model.MediaLibraryOrder?.Validate() is { } libraryOrderError)
                return BaseResponseBuilder.BuildBadRequest(libraryOrderError);

            await _bakabaseOptionsManager.Get<UIOptions>().SaveAsync(options =>
            {
                if (model.Resource != null)
                {
                    options.Resource = model.Resource;
                }

                if (model.StartupPage.HasValue)
                {
                    options.StartupPage = model.StartupPage.Value;
                }

                if (model.IsMenuCollapsed.HasValue)
                {
                    options.IsMenuCollapsed = model.IsMenuCollapsed.Value;
                }

                if (model.NavigationLayout != null)
                {
                    options.NavigationLayout = model.NavigationLayout;
                }

                if (model.MediaLibraryOrder != null)
                {
                    options.MediaLibraryOrder = model.MediaLibraryOrder.Keys.Count == 0
                        ? null
                        : model.MediaLibraryOrder;
                }

                if (model.HideResourceCovers.HasValue)
                {
                    options.HideResourceCovers = model.HideResourceCovers.Value;
                }

                if (model.ShowResourceUsage.HasValue)
                {
                    options.ShowResourceUsage = model.ShowResourceUsage.Value;
                }

                if (model.LatestUsedProperties != null)
                {
                    options.LatestUsedProperties = model.LatestUsedProperties;
                }

                if (model.ResourceDetailLayout != null)
                {
                    options.ResourceDetailLayout = model.ResourceDetailLayout;
                }

            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPut("ui/device-colors/{serverId}")]
        [RemoteAccessible]
        [SwaggerOperation(OperationId = "SetDeviceColor")]
        public async Task<BaseResponse> SetDeviceColor(string serverId, [FromBody] DeviceColorInput model)
        {
            if (!DeviceColorInput.IsValidDeviceId(serverId) || model == null || !model.IsValid())
                return BaseResponseBuilder.BuildBadRequest("Choose a valid device and a six-digit RGB color.");

            var limitReached = false;
            await _bakabaseOptionsManager.Get<UIOptions>().SaveAsync(options =>
            {
                options.DeviceColors ??= new(StringComparer.Ordinal);
                if (model.Color == null)
                    options.DeviceColors.Remove(serverId);
                else if (options.DeviceColors.ContainsKey(serverId) || options.DeviceColors.Count < 512)
                    options.DeviceColors[serverId] = model.Color.ToLowerInvariant();
                else limitReached = true;
            });
            return limitReached
                ? BaseResponseBuilder.BuildBadRequest("The saved device color limit has been reached.")
                : BaseResponseBuilder.Ok;
        }

        [HttpDelete("ui/resource-detail-layout")]
        [SwaggerOperation(OperationId = "ResetResourceDetailLayout")]
        public async Task<BaseResponse> ResetResourceDetailLayout()
        {
            await _bakabaseOptionsManager.Get<UIOptions>().SaveAsync(options =>
            {
                options.ResourceDetailLayout = null;
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPost("ui/latest-used-property")]
        [SwaggerOperation(OperationId = "AddLatestUsedProperty")]
        public async Task<BaseResponse> AddLatestUsedProperty([FromBody] UIOptions.PropertyKey[] models)
        {
            await _bakabaseOptionsManager.Get<UIOptions>().SaveAsync(options =>
            {
                foreach (var m in models)
                {
                    options.AddLatestUsedProperty(m.Pool, m.Id);
                }
            });
            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Records notices as read on this install. Idempotent, and tolerant of ids this build
        /// does not know — they are kept, since a newer UI may have sent them.
        /// </summary>
        [HttpPost("ui/notices/read")]
        [SwaggerOperation(OperationId = "MarkNoticesRead")]
        public Task<SingletonResponse<UIOptions.UINoticeOptions>> MarkNoticesRead([FromBody] string[]? ids) =>
            SaveNotices(notices => notices.MarkRead(ids));

        /// <summary>
        /// A fresh install's UI reports the upgrade-only notices it ships with, which are
        /// recorded as read so the install is never greeted with them. Ignored unless the
        /// install is still waiting for this (<see cref="UIOptions.UINoticeOptions.BaselinePending"/>).
        /// </summary>
        [HttpPost("ui/notices/baseline")]
        [SwaggerOperation(OperationId = "CaptureNoticeBaseline")]
        public Task<SingletonResponse<UIOptions.UINoticeOptions>> CaptureNoticeBaseline([FromBody] string[]? ids) =>
            SaveNotices(notices => notices.CaptureBaseline(ids));

        /// <summary>
        /// Applies <paramref name="change"/> to the notice state and answers the state after it.
        /// Tried on a copy first, so a request that changes nothing — a second window marking
        /// the same notice — neither rewrites the file nor pushes the options to every window.
        /// </summary>
        private async Task<SingletonResponse<UIOptions.UINoticeOptions>> SaveNotices(
            Func<UIOptions.UINoticeOptions, bool> change)
        {
            var manager = _bakabaseOptionsManager.Get<UIOptions>();
            var current = manager.Value.Notices ?? new UIOptions.UINoticeOptions();
            var trial = current with {ReadIds = [..current.ReadIds ?? []]};

            if (!change(trial))
            {
                return new SingletonResponse<UIOptions.UINoticeOptions>(trial);
            }

            UIOptions.UINoticeOptions? saved = null;
            await manager.SaveAsync(options =>
            {
                // Applied again to what is on disk now, under the manager's lock: another
                // window may have marked something between the trial and here.
                options.Notices ??= new UIOptions.UINoticeOptions();
                change(options.Notices);
                saved = options.Notices;
            });

            return new SingletonResponse<UIOptions.UINoticeOptions>(saved!);
        }

        [HttpGet("ui-style")]
        [SwaggerOperation(OperationId = "GetUIStyleOptions")]
        public async Task<SingletonResponse<UIStyleOptions>> GetUIStyleOptions()
        {
            return new SingletonResponse<UIStyleOptions>(
                _bakabaseOptionsManager.Get<UIStyleOptions>().Value);
        }

        [HttpPatch("ui-style")]
        [SwaggerOperation(OperationId = "PatchUIStyleOptions")]
        public async Task<BaseResponse> PatchUIStyleOptions(
            [FromBody] UIStyleOptionsPatchRequestModel model)
        {
            await _bakabaseOptionsManager.Get<UIStyleOptions>().SaveAsync(options =>
            {
                if (model.CssVariableOverwrites != null)
                {
                    foreach (var (key, value) in model.CssVariableOverwrites)
                    {
                        options.CssVariableOverwrites[key] = value;
                    }
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("downloader")]
        [SwaggerOperation(OperationId = "GetDownloaderGlobalOptions")]
        public async Task<SingletonResponse<DownloaderGlobalOptions>> GetDownloaderGlobalOptions()
        {
            return new SingletonResponse<DownloaderGlobalOptions>(_bakabaseOptionsManager.Get<DownloaderGlobalOptions>().Value);
        }

        [HttpPatch("downloader")]
        [SwaggerOperation(OperationId = "PatchDownloaderGlobalOptions")]
        public async Task<BaseResponse> PatchDownloaderGlobalOptions([FromBody] DownloaderGlobalOptionsPatchInputModel model)
        {
            if (!string.IsNullOrWhiteSpace(model.DefaultDownloadPath))
                _storagePolicy.EnsurePathAllowed(model.DefaultDownloadPath);
            await _bakabaseOptionsManager.Get<DownloaderGlobalOptions>().SaveAsync(options =>
            {
                if (model.AutoStartAfterCreation.HasValue)
                {
                    options.AutoStartAfterCreation = model.AutoStartAfterCreation.Value;
                }
                if (model.DefaultDownloadPath != null)
                    options.DefaultDownloadPath = string.IsNullOrWhiteSpace(model.DefaultDownloadPath)
                        ? null : model.DefaultDownloadPath;
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("bilibili")]
        [SwaggerOperation(OperationId = "GetBilibiliOptions")]
        public async Task<SingletonResponse<BilibiliOptions>> GetBilibiliOptions()
        {
            return new SingletonResponse<BilibiliOptions>(_bakabaseOptionsManager.Get<BilibiliOptions>().Value);
        }

        [HttpPatch("bilibili")]
        [SwaggerOperation(OperationId = "PatchBilibiliOptions")]
        public async Task<BaseResponse> PatchBilibiliOptions([FromBody] BilibiliOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<BilibiliOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("exhentai")]
        [SwaggerOperation(OperationId = "GetExHentaiOptions")]
        public async Task<SingletonResponse<ExHentaiOptions>> GetExHentaiOptions()
        {
            return new SingletonResponse<ExHentaiOptions>(_bakabaseOptionsManager.Get<ExHentaiOptions>().Value);
        }

        [HttpPatch("exhentai")]
        [SwaggerOperation(OperationId = "PatchExHentaiOptions")]
        public async Task<BaseResponse> PatchExHentaiOptions([FromBody] ExHentaiOptionsPatchInputModel model,
            [FromServices] Bakabase.Modules.Workflow.Abstractions.Services.IWorkflowDefinitionService workflows)
        {
            if (model.DownloadMode.HasValue && !Enum.IsDefined(model.DownloadMode.Value))
                return BaseResponseBuilder.BuildBadRequest("Choose a supported ExHentai download mode.");
            if (model.NoTorrentAction.HasValue && !Enum.IsDefined(model.NoTorrentAction.Value))
                return BaseResponseBuilder.BuildBadRequest("Choose a supported action when no torrent is available.");
            if (model.OriginalImageMinimumGpBalance is < 0 || model.OriginalImageMaximumGpCostPerTask is < 0)
                return BaseResponseBuilder.BuildBadRequest("Original-image GP limits must be non-negative.");
            if (model.DownloadResultWorkflowId is < 0)
                return BaseResponseBuilder.BuildBadRequest("Choose a valid download result workflow.");
            if (model.DownloadResultWorkflowId is > 0)
            {
                var workflow = await workflows.GetAsync(model.DownloadResultWorkflowId.Value);
                if (workflow == null || !workflow.Enabled ||
                    workflow.TriggerKind != Components.Downloader.DownloadResultWorkflow.Trigger)
                    return BaseResponseBuilder.BuildBadRequest("Choose an enabled workflow with the download-result-ready trigger.");
            }
            await _bakabaseOptionsManager.Get<ExHentaiOptions>().SaveAsync(options =>
            {
                if (model.DownloadResultWorkflowId.HasValue)
                    options.DownloadResultWorkflowId = model.DownloadResultWorkflowId > 0 ? model.DownloadResultWorkflowId : null;
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }

                if (model.PreferTorrent.HasValue)
                {
                    options.PreferTorrent = model.PreferTorrent.Value;
                }
                if (model.DownloadMode.HasValue) options.DownloadMode = model.DownloadMode;
                if (model.SaveTorrentFile.HasValue) options.SaveTorrentFile = model.SaveTorrentFile.Value;
                if (model.FallbackToDirect.HasValue) options.FallbackToDirect = model.FallbackToDirect.Value;
                if (model.NoTorrentAction.HasValue) options.NoTorrentAction = model.NoTorrentAction;

                if (model.PreferOriginalImages.HasValue)
                    options.PreferOriginalImages = model.PreferOriginalImages.Value;
                if (model.AllowOriginalImageGpSpending.HasValue)
                    options.AllowOriginalImageGpSpending = model.AllowOriginalImageGpSpending.Value;
                if (model.OriginalImageMinimumGpBalance.HasValue)
                    options.OriginalImageMinimumGpBalance = model.OriginalImageMinimumGpBalance.Value;
                if (model.OriginalImageMaximumGpCostPerTask.HasValue)
                    options.OriginalImageMaximumGpCostPerTask = model.OriginalImageMaximumGpCostPerTask.Value;

                if (model.PrioritizeTasksWithTorrent.HasValue)
                {
                    options.PrioritizeTasksWithTorrent = model.PrioritizeTasksWithTorrent.Value;
                }

                if (model.ShowCover.HasValue)
                {
                    options.ShowCover = model.ShowCover.Value;
                }

                // The UI has always sent this, but the patch model never carried it, so the
                // binder dropped it and the setting silently failed to save.
                if (model.AutoSyncIntervalMinutes.HasValue)
                {
                    options.AutoSyncIntervalMinutes = model.AutoSyncIntervalMinutes.Value;
                }

                if (model.TorrentCheckValidityHours.HasValue)
                {
                    options.TorrentCheckValidityHours = model.TorrentCheckValidityHours.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("filesystem")]
        [SwaggerOperation(OperationId = "GetFileSystemOptions")]
        public async Task<SingletonResponse<FileSystemOptions>> GetFileSystemOptions()
        {
            return new SingletonResponse<FileSystemOptions>(_bakabaseOptionsManager.Get<FileSystemOptions>().Value);
        }

        [HttpPatch("filesystem")]
        [SwaggerOperation(OperationId = "PatchFileSystemOptions")]
        public async Task<BaseResponse> PatchFileSystemOptions([FromBody] FileSystemOptionsPatchInputModel model)
        {
            if (model.FileMover != null)
            {
                var result = model.FileMover.StandardizeAndValidate(_prevLocalizer);
                if (result.Code != 0)
                {
                    return result;
                }
            }

            await _bakabaseOptionsManager.Get<FileSystemOptions>().SaveAsync(options =>
            {
                if (model.FileMover != null)
                {
                    options.FileMover = model.FileMover;
                }

                if (model.RecentMovingDestinations != null)
                {
                    options.RecentMovingDestinations = model.RecentMovingDestinations;
                }

                if (model.FileProcessor != null)
                {
                    options.FileProcessor = model.FileProcessor;
                }

                if (model.ShowHiddenFiles != null)
                {
                    options.ShowHiddenFiles = model.ShowHiddenFiles.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPut("filesystem/latest-moving-destination")]
        [SwaggerOperation(OperationId = "AddLatestMovingDestination")]
        public async Task<BaseResponse> AddLatestMovingDestination([FromBody] string destination)
        {
            await _bakabaseOptionsManager.Get<FileSystemOptions>().SaveAsync(options =>
            {
                options.AddRecentMovingDestination(destination.StandardizePath()!);
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("javlibrary")]
        [SwaggerOperation(OperationId = "GetJavLibraryOptions")]
        public async Task<SingletonResponse<JavLibraryOptions>> GetJavLibraryOptions()
        {
            return new SingletonResponse<JavLibraryOptions>(_bakabaseOptionsManager.Get<JavLibraryOptions>().Value);
        }

        [HttpPatch("javlibrary")]
        [SwaggerOperation(OperationId = "PatchJavLibraryOptions")]
        public async Task<BaseResponse> PatchJavLibraryOptions([FromBody] JavLibraryOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<JavLibraryOptions>().SaveAsync(options =>
            {
                if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.Collector != null)
                {
                    options.Collector = model.Collector;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("pixiv")]
        [SwaggerOperation(OperationId = "GetPixivOptions")]
        public async Task<SingletonResponse<PixivOptions>> GetPixivOptions()
        {
            return new SingletonResponse<PixivOptions>(_bakabaseOptionsManager.Get<PixivOptions>().Value);
        }

        [HttpPatch("pixiv")]
        [SwaggerOperation(OperationId = "PatchPixivOptions")]
        public async Task<BaseResponse> PatchPixivOptions([FromBody] PixivOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<PixivOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("resource")]
        [SwaggerOperation(OperationId = "GetResourceOptions")]
        public async Task<SingletonResponse<ResourceOptions>> GetResourceOptions()
        {
            return new SingletonResponse<ResourceOptions>(_bakabaseOptionsManager.Get<ResourceOptions>().Value);
        }

        [HttpPatch("resource")]
        [SwaggerOperation(OperationId = "PatchResourceOptions")]
        public async Task<BaseResponse> PatchResourceOptions([FromBody] ResourceOptionsPatchInputModel model,
            [FromServices] IProviderSlotRegistry slots)
        {
            if (model.PropertyScopePreference != null && (!ResourceOptions.ValidPropertyOrder(model.PropertyScopePreference, slots) ||
                model.PropertyValueScopePriority != null && model.PropertyScopePreference.PropertyPool == PropertyPool.All))
                return BaseResponseBuilder.BuildBadRequest("Choose a valid property and distinct value sources.");

            var prev = _bakabaseOptionsManager.Get<ResourceOptions>().Value;
            var prevKeep = prev.KeepResourcesOnPathChange;

            await _bakabaseOptionsManager.Get<ResourceOptions>().SaveAsync(options =>
            {
                if (model.AdditionalCoverDiscoveringSources != null)
                {
                    options.AdditionalCoverDiscoveringSources = model.AdditionalCoverDiscoveringSources;
                }

                if (model.CoverOptions != null)
                {
                    options.CoverOptions = model.CoverOptions;
                }

                if (model.PropertyValueScopePriority?.Any() == true)
                {
                    options.SetGlobalOrder(model.PropertyValueScopePriority);
                }

                if (model.PropertyScopePreference != null) options.SetPropertyOrder(model.PropertyScopePreference);

                if (model.SearchCriteria != null)
                {
                    options.LastSearchV2 = model.SearchCriteria.ToDbModel();
                }

                if (model.SynchronizationOptions != null)
                {
                    options.SynchronizationOptions = model.SynchronizationOptions.Optimize();
                }

                if (model.RecentFilters != null)
                {
                    options.RecentFilters = model.RecentFilters;
                }

                if (model.KeepResourcesOnPathChange.HasValue)
                {
                    options.KeepResourcesOnPathChange = model.KeepResourcesOnPathChange.Value;
                }
            });

            if (model.KeepResourcesOnPathChange == false && prevKeep)
            {
                // Toggle task registration
                var taskManager = HttpContext.RequestServices.GetRequiredService<BTaskManager>();
                const string taskId = "GenerateResourceMarker";
                await taskManager.Stop(taskId);
            }

            return BaseResponseBuilder.Ok;
        }

        [HttpPost("resource/delete-markers")]
        [SwaggerOperation(OperationId = "DeleteResourceMarkers")]
        public async Task<IActionResult> DeleteResourceMarkers()
        {
            Response.Headers.ContentType = "application/x-ndjson";

            var cacheOrm = HttpContext.RequestServices
                .GetRequiredService<
                    FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int>>();
            List<ResourceCacheDbModel> cache = null;

            try
            {
                cache = await cacheOrm.GetAll(r =>
                    (r.CachedTypes & ResourceCacheType.ResourceMarkers) == ResourceCacheType.ResourceMarkers);

                if (cache.Count == 0)
                {
                    var completeMessage = new
                    {
                        type = "complete",
                        total = 0,
                        deleted = 0,
                        failed = 0
                    };
                    await Response.WriteAsync(JsonSerializer.Serialize(completeMessage, JsonSerializerOptions.Web) + "\n", HttpContext.RequestAborted);
                    await Response.Body.FlushAsync(HttpContext.RequestAborted);
                    return new EmptyResult();
                }

                var resourceIds = cache.Select(r => r.ResourceId).ToArray();
                // A resource with no local files has no folder to hold a marker file, and
                // Path.Combine would throw on its null path.
                var resources = await _resourceService.GetAllDbModels(x =>
                    resourceIds.Contains(x.Id) && x.Path != null && x.Path != "");

                // Group resources by path - multiple resources can share the same path
                var resourcesByPath = resources.GroupBy(r => r.Path!).ToDictionary(g => g.Key, g => g.ToList());
                var uniquePaths = resourcesByPath.Keys.ToList();
                var total = uniquePaths.Count;
                var deleted = 0;
                var failed = 0;
                var processedCount = 0;

                // Delete markers by unique paths
                foreach (var path in uniquePaths)
                {
                    // Check for cancellation at the start of each iteration
                    HttpContext.RequestAborted.ThrowIfCancellationRequested();

                    try
                    {
                        var markerFilePath = System.IO.Path.Combine(path, InternalOptions.ResourceMarkerFileName);
                        if (System.IO.File.Exists(markerFilePath))
                        {
                            System.IO.File.Delete(markerFilePath);
                            deleted++;
                        }

                        // Update cache for all resources with this path
                        var resourcesWithPath = resourcesByPath[path];
                        foreach (var r in resourcesWithPath)
                        {
                            var cacheEntry = cache.FirstOrDefault(c => c.ResourceId == r.Id);
                            if (cacheEntry != null)
                            {
                                cacheEntry.CachedTypes &= ~ResourceCacheType.ResourceMarkers;
                            }
                        }

                        processedCount++;

                        // Send progress update
                        var progress = new
                        {
                            type = "progress",
                            total,
                            processed = processedCount,
                            deleted,
                            failed,
                            percentage = processedCount * 100 / total,
                            currentResourcePath = path
                        };
                        await Response.WriteAsync(JsonSerializer.Serialize(progress, JsonSerializerOptions.Web) + "\n", HttpContext.RequestAborted);
                        await Response.Body.FlushAsync(HttpContext.RequestAborted);
                    }
                    catch (OperationCanceledException)
                    {
                        throw; // Re-throw to be caught by outer handler
                    }
                    catch
                    {
                        failed++;
                        processedCount++;

                        // Send progress update even on failure
                        var progress = new
                        {
                            type = "progress",
                            total,
                            processed = processedCount,
                            deleted,
                            failed,
                            percentage = processedCount * 100 / total,
                            currentResourcePath = path
                        };
                        await Response.WriteAsync(JsonSerializer.Serialize(progress, JsonSerializerOptions.Web) + "\n", HttpContext.RequestAborted);
                        await Response.Body.FlushAsync(HttpContext.RequestAborted);
                    }
                }

                await cacheOrm.UpdateRange(cache);

                // Send complete message
                var completeMsg = new
                {
                    type = "complete",
                    total,
                    deleted,
                    failed
                };
                await Response.WriteAsync(JsonSerializer.Serialize(completeMsg, JsonSerializerOptions.Web) + "\n", HttpContext.RequestAborted);
                await Response.Body.FlushAsync(HttpContext.RequestAborted);
            }
            catch (OperationCanceledException)
            {
                // Update cache with what was processed before cancellation
                if (cache != null && cache.Count > 0)
                {
                    try
                    {
                        await cacheOrm.UpdateRange(cache);
                    }
                    catch
                    {
                        // Ignore cache update errors during cancellation
                    }
                }

                // Send cancelled message
                try
                {
                    var cancelledMsg = new
                    {
                        type = "cancelled",
                        message = "Operation was stopped by user"
                    };
                    await Response.WriteAsync(JsonSerializer.Serialize(cancelledMsg, JsonSerializerOptions.Web) + "\n");
                    await Response.Body.FlushAsync();
                }
                catch
                {
                    // Ignore write errors during cancellation
                }
            }
            catch (System.Exception ex)
            {
                var errorMsg = new
                {
                    type = "error",
                    message = ex.Message
                };
                try
                {
                    await Response.WriteAsync(JsonSerializer.Serialize(errorMsg, JsonSerializerOptions.Web) + "\n");
                    await Response.Body.FlushAsync();
                }
                catch
                {
                    // Ignore write errors
                }
            }

            return new EmptyResult();
        }

        [HttpGet("resource/recent-filters")]
        [SwaggerOperation(OperationId = "GetRecentResourceFilters")]
        public async Task<ListResponse<ResourceSearchFilterViewModel>> GetRecentResourceFilters()
        {
            var recentFilters = _bakabaseOptionsManager.Get<ResourceOptions>().Value.RecentFilters ?? [];
            var dbModels = recentFilters.ToList();
            var propertyPool = (PropertyPool)dbModels.Select(x => x.PropertyPool).Cast<int>().Distinct().Sum();
            var propertyMap = (await _propertyService.GetProperties(propertyPool)).ToMap();

            // Build ParentResource property with choices if needed
            Property? parentResourcePropertyWithChoices = null;
            if (propertyMap.TryGetValue(PropertyPool.Internal, out var internalProps) &&
                internalProps.TryGetValue((int)InternalProperty.ParentResource, out var parentResourceProperty))
            {
                var filterData = dbModels.Select(f =>
                    new Extensions.ResourceSearchExtensions.FilterData(f.PropertyPool, f.PropertyId, f.DbValue, f.Operation));

                parentResourcePropertyWithChoices = await filterData.BuildParentResourcePropertyWithChoices(
                    parentResourceProperty, _resourceService);
            }

            var viewModels = dbModels.Select(d =>
            {
                var p = propertyMap.GetValueOrDefault(d.PropertyPool)?.GetValueOrDefault(d.PropertyId);
                if (p == null)
                {
                    return null;
                }

                // Use the updated ParentResource property with choices if available
                if (parentResourcePropertyWithChoices != null &&
                    d.PropertyPool == PropertyPool.Internal &&
                    d.PropertyId == (int)InternalProperty.ParentResource)
                {
                    p = parentResourcePropertyWithChoices;
                }

                p = p.ConvertPropertyIfNecessary(d.Operation);

                var filter = new ResourceSearchFilter
                {
                    PropertyPool = d.PropertyPool,
                    PropertyId = d.PropertyId,
                    DbValue = d.DbValue.DeserializeDbValueAsStandardValue(p.Type),
                    Operation = d.Operation,
                    Property = p
                };

                return filter.ToViewModel(_propertyLocalizer);
            }).OfType<ResourceSearchFilterViewModel>().ToList();
            return new ListResponse<ResourceSearchFilterViewModel>(viewModels);
        }

        [HttpPost("resource/recent-filters")]
        [SwaggerOperation(OperationId = "AddRecentResourceFilter")]
        public async Task<BaseResponse> AddRecentResourceFilter([FromBody] ResourceOptions.ResourceFilter model)
        {
            var p = await _propertyService.GetProperty(model.PropertyPool, model.PropertyId);
            p = p.ConvertPropertyIfNecessary(model.Operation);
            var f = new ResourceSearchFilter
            {
                PropertyPool = model.PropertyPool,
                PropertyId = model.PropertyId,
                Operation = model.Operation,
                DbValue = model.DbValue.DeserializeDbValueAsStandardValue(p.Type),
                Property = p
            };
            
            if (f.IsValid())
            {
                await _bakabaseOptionsManager.Get<ResourceOptions>().SaveAsync(options =>
                {
                    options.AddRecentFilter(model);
                });
            }
            
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("thirdparty")]
        [SwaggerOperation(OperationId = "GetThirdPartyOptions")]
        public async Task<SingletonResponse<ThirdPartyOptions>> GetThirdPartyOptions()
        {
            return new SingletonResponse<ThirdPartyOptions>(_bakabaseOptionsManager.Get<ThirdPartyOptions>().Value);
        }

        [HttpPatch("thirdparty")]
        [SwaggerOperation(OperationId = "PatchThirdPartyOptions")]
        public async Task<BaseResponse> PatchThirdPartyOptions([FromBody] ThirdPartyOptionsPatchInput model)
        {
            if (model.PostParserMaxConcurrency is < 1 || model.PostParserAiMaxConcurrency is < 1)
                return BaseResponseBuilder.BuildBadRequest("Post parsing concurrency limits must be at least 1.");
            ValidatePostAcquisitionOptions(model.PostParserAcquisition);

            await _bakabaseOptionsManager.Get<ThirdPartyOptions>().SaveAsync(options =>
            {
                if (model.AutomaticallyParsingPosts.HasValue)
                {
                    options.AutomaticallyParsingPosts = model.AutomaticallyParsingPosts.Value;
                }
                if (model.PostParserAcquisition != null)
                    options.PostParserAcquisition = model.PostParserAcquisition;

                if (model.PostParserMaxConcurrency.HasValue)
                {
                    options.PostParserMaxConcurrency = model.PostParserMaxConcurrency.Value;
                }

                if (model.PostParserAiMaxConcurrency.HasValue)
                {
                    options.PostParserAiMaxConcurrency = model.PostParserAiMaxConcurrency.Value;
                }

                if (model.SimpleSearchEngines != null)
                {
                    // Replace the entire list if provided
                    options.SimpleSearchEngines = model.SimpleSearchEngines
                        .Select(x => new ThirdPartyOptions.SimpleSearchEngineOptions
                        {
                            Name = x.Name ?? string.Empty,
                            UrlTemplate = x.UrlTemplate ?? string.Empty
                        })
                        .ToList();
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPut("thirdparty")]
        [SwaggerOperation(OperationId = "PutThirdPartyOptions")]
        public async Task<BaseResponse> PutThirdPartyOptions([FromBody] ThirdPartyOptions model)
        {
            if (model.PostParserMaxConcurrency < 1 || model.PostParserAiMaxConcurrency < 1)
                return BaseResponseBuilder.BuildBadRequest("Post parsing concurrency limits must be at least 1.");
            ValidatePostAcquisitionOptions(model.PostParserAcquisition);

            await _bakabaseOptionsManager.Get<ThirdPartyOptions>().SaveAsync(model);
            return BaseResponseBuilder.Ok;
        }

        private void ValidatePostAcquisitionOptions(ThirdPartyOptions.PostParserAcquisitionOptions? options)
        {
            if (string.IsNullOrWhiteSpace(options?.OutputDirectory)) return;
            if (options.OutputDirectory.Length > 4096 || !System.IO.Path.IsPathFullyQualified(options.OutputDirectory))
                throw new ArgumentException("Choose an absolute acquisition output directory.");
            _storagePolicy.EnsurePathAllowed(options.OutputDirectory);
        }

        [HttpGet("network")]
        [SwaggerOperation(OperationId = "GetNetworkOptions")]
        public async Task<SingletonResponse<NetworkOptions>> GetNetworkOptions()
        {
            return new SingletonResponse<NetworkOptions>(_bakabaseOptionsManager.Get<NetworkOptions>().Value);
        }

        [HttpPatch("network")]
        [SwaggerOperation(OperationId = "PatchNetworkOptions")]
        public async Task<BaseResponse> PatchNetworkOptions([FromBody] NetworkOptionsPatchInputModel model)
        {
            if (model.BtMaxConcurrentDownloads is < 1 or > 20)
                return BaseResponseBuilder.BuildBadRequest("BT download concurrency must be between 1 and 20.");
            var savedNetwork = _bakabaseOptionsManager.Get<NetworkOptions>().Value;
            var customProxies = model.CustomProxies?.Select(p => p.ToOptions()).ToList() ?? savedNetwork.CustomProxies;
            if (customProxies?.Any(p => string.IsNullOrWhiteSpace(p.Id)) == true ||
                customProxies?.GroupBy(p => p.Id, StringComparer.Ordinal).Any(g => g.Count() > 1) == true)
                return BaseResponseBuilder.BuildBadRequest("Custom proxy IDs must be nonempty and unique.");
            var availableProxyIds = (customProxies ?? []).Select(p => p.Id).ToHashSet(StringComparer.Ordinal);
            var removedProxyIds = model.CustomProxies == null ? new HashSet<string>() :
                (savedNetwork.CustomProxies ?? []).Select(p => p.Id).Where(id => !availableProxyIds.Contains(id)).ToHashSet(StringComparer.Ordinal);

            // A deleted shared proxy no longer owns a selection. Tool/source entries resume
            // inheritance; independent global/BT selections explicitly return to direct.
            bool WasDeleted(NetworkOptions.ProxyModel selection) => selection.Mode == NetworkOptions.ProxyMode.UseCustom &&
                selection.CustomProxyId != null && removedProxyIds.Contains(selection.CustomProxyId);
            NetworkOptions.ProxyModel KeepOrDirect(NetworkOptions.ProxyModel selection) => WasDeleted(selection) ? new() : selection;
            var globalProxy = KeepOrDirect(model.Proxy ?? savedNetwork.Proxy);
            var btProxy = KeepOrDirect(model.BtProxy ?? savedNetwork.BtProxy ?? new());
            var sourceProxies = (model.ThirdPartyProxies ?? savedNetwork.ThirdPartyProxies)?
                .Where(p => p.Value != null && !WasDeleted(p.Value)).ToDictionary(p => p.Key, p => p.Value);
            var toolProxies = (model.DownloadToolProxies ?? savedNetwork.DownloadToolProxies)?
                .Where(p => p.Value != null && !WasDeleted(p.Value)).ToDictionary(p => p.Key, p => p.Value, StringComparer.Ordinal);

            string? ValidateSelection(NetworkOptions.ProxyModel selection, string label, IReadOnlyList<string>? schemes = null,
                bool rejectInlineCredentials = false)
            {
                if (selection.Mode is not (NetworkOptions.ProxyMode.DoNotUse or NetworkOptions.ProxyMode.UseSystem or NetworkOptions.ProxyMode.UseCustom))
                    return $"The {label} proxy mode is invalid.";
                if (selection.Mode != NetworkOptions.ProxyMode.UseCustom) return null;
                var custom = customProxies?.FirstOrDefault(p => p.Id == selection.CustomProxyId);
                if (custom == null) return $"Choose an existing custom proxy for {label}.";
                if (schemes == null) return null;
                if (!Uri.TryCreate(custom.Address, UriKind.Absolute, out var proxyUri) || !schemes.Contains(proxyUri.Scheme) ||
                    string.IsNullOrWhiteSpace(proxyUri.Host) || proxyUri.Port is < 1 or > 65535 ||
                    (rejectInlineCredentials && !string.IsNullOrEmpty(proxyUri.UserInfo)) ||
                    proxyUri.AbsolutePath is not ("" or "/") || !string.IsNullOrEmpty(proxyUri.Query) || !string.IsNullOrEmpty(proxyUri.Fragment))
                    return $"Choose a supported proxy with a host and port for {label}.";
                return null;
            }

            var validation = ValidateSelection(globalProxy, "global traffic") ?? ValidateSelection(btProxy, "BT downloads", ["http", "socks5"], true);
            if (validation != null) return BaseResponseBuilder.BuildBadRequest(validation);
            foreach (var selection in sourceProxies?.Values ?? Enumerable.Empty<NetworkOptions.ProxyModel>())
                if (ValidateSelection(selection, "source traffic") is { } error) return BaseResponseBuilder.BuildBadRequest(error);
            foreach (var (id, selection) in toolProxies ?? [])
            {
                var target = DownloadToolProxyTargets.Find(id);
                if (target == null) return BaseResponseBuilder.BuildBadRequest("Unknown download tool proxy target.");
                if (ValidateSelection(selection, target.Name, target.SupportedProxySchemes) is { } error)
                    return BaseResponseBuilder.BuildBadRequest(error);
            }
            await _bakabaseOptionsManager.Get<NetworkOptions>().SaveAsync(options =>
            {
                if (model.BtProxy != null || model.CustomProxies != null) options.BtProxy = btProxy;
                if (model.BtMaxConcurrentDownloads != null) options.BtMaxConcurrentDownloads = model.BtMaxConcurrentDownloads.Value;
                if (model.Proxy != null || model.CustomProxies != null)
                {
                    options.Proxy = globalProxy;
                }

                if (model.CustomProxies != null)
                {
                    options.CustomProxies = customProxies;
                }

                if (model.CustomTestSites != null)
                {
                    options.CustomTestSites = model.CustomTestSites;
                }

                if (model.SelectedPresetTestSiteIds != null)
                {
                    options.SelectedPresetTestSiteIds = model.SelectedPresetTestSiteIds;
                }

                if (model.ThirdPartyProxies != null || model.CustomProxies != null)
                {
                    // Entries set to inherit carry no information, so drop them rather than
                    // persisting a growing map of no-ops.
                    options.ThirdPartyProxies = sourceProxies?.Count is null or 0
                        ? null
                        : sourceProxies;
                }

                if (model.DownloadToolProxies != null || model.CustomProxies != null)
                {
                    options.DownloadToolProxies = toolProxies?.Count is null or 0 ? null : toolProxies;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPost("network/proxy-test")]
        [SwaggerOperation(OperationId = "TestProxy")]
        public async Task<ListResponse<ProxyTestResultViewModel>> TestProxy(
            [FromBody] ProxyTestInputModel model,
            [FromServices] ProxyTestService proxyTestService)
        {
            var options = _bakabaseOptionsManager.Get<NetworkOptions>().Value;

            var address = model.Address;
            NetworkOptions.ProxyOptions.ProxyCredentials? credentials = null;

            if (string.IsNullOrWhiteSpace(address) && !string.IsNullOrEmpty(model.CustomProxyId))
            {
                var saved = options.CustomProxies?.FirstOrDefault(p => p.Id == model.CustomProxyId);
                address = saved?.Address;
                credentials = saved?.Credentials;
            }

            // Null (rather than empty) means "not specified", so fall back to what the user
            // saved; an explicitly empty list means "test none of these".
            var presetIds = model.PresetSiteIds
                            ?? options.SelectedPresetTestSiteIds
                            ?? ProxyTestSites.DefaultSelectedIds.ToList();
            var customSites = model.CustomSites ?? options.CustomTestSites ?? [];

            var presetTargets = ProxyTestSites.All
                .Where(s => presetIds.Contains(s.Id))
                .Select(s => new ProxyTestTarget(s.Id, s.Name, s.Url));
            var customTargets = customSites
                .Where(u => !string.IsNullOrWhiteSpace(u))
                .Select(u => new ProxyTestTarget(u, u, u));

            var targets = presetTargets.Concat(customTargets)
                .DistinctBy(t => t.Url)
                .ToArray();

            var results = await proxyTestService.TestAsync(address, credentials, targets,
                model.UseSystemProxy, HttpContext.RequestAborted);

            return new ListResponse<ProxyTestResultViewModel>(results);
        }

        [HttpGet("task")]
        [SwaggerOperation(OperationId = "GetTaskOptions")]
        public async Task<SingletonResponse<TaskOptions>> GetTaskOptions()
        {
            return new SingletonResponse<TaskOptions>(_bakabaseOptionsManager.Get<TaskOptions>().Value);
        }

        [HttpPatch("task")]
        [SwaggerOperation(OperationId = "PatchTaskOptions")]
        public async Task<BaseResponse> PatchTaskOptions([FromBody] TaskOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<TaskOptions>().SaveAsync(options =>
            {
                if (model.Tasks != null)
                {
                    options.Tasks = model.Tasks.OrderBy(x => x.Id).ToList();
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("ai")]
        [SwaggerOperation(OperationId = "GetAIOptions")]
        public async Task<SingletonResponse<AiOptions>> GetAiOptions()
        {
            return new SingletonResponse<AiOptions>(_bakabaseOptionsManager.Get<AiOptions>().Value);
        }

        [HttpPatch("ai")]
        [SwaggerOperation(OperationId = "PatchAIOptions")]
        public async Task<BaseResponse> PatchAiOptions([FromBody] AiOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<AiOptions>().SaveAsync(options =>
            {
                if (model.DefaultProviderConfigId != null)
                {
                    options.DefaultProviderConfigId = model.DefaultProviderConfigId;
                }

                if (model.DefaultModelId != null)
                {
                    options.DefaultModelId = model.DefaultModelId;
                }

                if (model.EnableCache.HasValue)
                {
                    options.EnableCache = model.EnableCache.Value;
                }

                if (model.DefaultCacheTtlDays.HasValue)
                {
                    options.DefaultCacheTtlDays = model.DefaultCacheTtlDays.Value;
                }

                if (model.Quota != null)
                {
                    options.Quota = model.Quota;
                }

                if (model.AuditLogRequestContent.HasValue)
                {
                    options.AuditLogRequestContent = model.AuditLogRequestContent.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPut("ai")]
        [SwaggerOperation(OperationId = "PutAIOptions")]
        public async Task<BaseResponse> PutAiOptions([FromBody] AiOptions model)
        {
            await _bakabaseOptionsManager.Get<AiOptions>().SaveAsync(model);
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("soulplus")]
        [SwaggerOperation(OperationId = "GetSoulPlusOptions")]
        public async Task<SingletonResponse<SoulPlusOptions>> GetSoulPlusOptions()
        {
            return new SingletonResponse<SoulPlusOptions>(_bakabaseOptionsManager.Get<SoulPlusOptions>().Value);
        }

        [HttpPatch("soulplus")]
        [SwaggerOperation(OperationId = "PatchSoulPlusOptions")]
        public async Task<BaseResponse> PatchSoulPlusOptions([FromBody] SoulPlusOptionsPatchInputModel model)
        {
            if (model.AutoBuyThreshold < 0 || model.MinimumRemainingCoins < 0)
                return BaseResponseBuilder.BuildBadRequest("Purchase limits and minimum remaining coins must not be negative.");
            await _bakabaseOptionsManager.Get<SoulPlusOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.AutoBuyThreshold.HasValue)
                {
                    options.AutoBuyThreshold = model.AutoBuyThreshold.Value;
                }
                if (model.MinimumRemainingCoins.HasValue)
                    options.MinimumRemainingCoins = model.MinimumRemainingCoins.Value;
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpPut("soulplus")]
        [SwaggerOperation(OperationId = "PutSoulPlusOptions")]
        public async Task<BaseResponse> PutSoulPlusOptions([FromBody] SoulPlusOptions model)
        {
            if (model.AutoBuyThreshold < 0 || model.MinimumRemainingCoins < 0)
                return BaseResponseBuilder.BuildBadRequest("Purchase limits and minimum remaining coins must not be negative.");
            await _bakabaseOptionsManager.Get<SoulPlusOptions>().SaveAsync(model);
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("bangumi")]
        [SwaggerOperation(OperationId = "GetBangumiOptions")]
        public async Task<SingletonResponse<BangumiOptions>> GetBangumiOptions()
        {
            return new SingletonResponse<BangumiOptions>(_bakabaseOptionsManager.Get<BangumiOptions>().Value);
        }

        [HttpPatch("bangumi")]
        [SwaggerOperation(OperationId = "PatchBangumiOptions")]
        public async Task<BaseResponse> PatchBangumiOptions([FromBody] BangumiOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<BangumiOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.UserAgent != null)
                {
                    options.UserAgent = model.UserAgent;
                }

                if (model.Referer != null)
                {
                    options.Referer = model.Referer;
                }

                if (model.Headers != null)
                {
                    options.Headers = model.Headers;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("cien")]
        [SwaggerOperation(OperationId = "GetCienOptions")]
        public async Task<SingletonResponse<CienOptions>> GetCienOptions()
        {
            return new SingletonResponse<CienOptions>(_bakabaseOptionsManager.Get<CienOptions>().Value);
        }

        [HttpPatch("cien")]
        [SwaggerOperation(OperationId = "PatchCienOptions")]
        public async Task<BaseResponse> PatchCienOptions([FromBody] CienOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<CienOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("dlsite")]
        [SwaggerOperation(OperationId = "GetDLsiteOptions")]
        public async Task<SingletonResponse<DLsiteOptions>> GetDLsiteOptions()
        {
            return new SingletonResponse<DLsiteOptions>(_bakabaseOptionsManager.Get<DLsiteOptions>().Value);
        }

        [HttpPatch("dlsite")]
        [SwaggerOperation(OperationId = "PatchDLsiteOptions")]
        public async Task<BaseResponse> PatchDLsiteOptions([FromBody] DLsiteOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<DLsiteOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.UserAgent != null)
                {
                    options.UserAgent = model.UserAgent;
                }

                if (model.Referer != null)
                {
                    options.Referer = model.Referer;
                }

                if (model.Headers != null)
                {
                    options.Headers = model.Headers;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }

                if (model.ShowCover.HasValue)
                {
                    options.ShowCover = model.ShowCover.Value;
                }

                if (model.DeleteArchiveAfterExtraction.HasValue)
                {
                    options.DeleteArchiveAfterExtraction = model.DeleteArchiveAfterExtraction.Value;
                }

                if (model.ScanFolders != null)
                {
                    options.ScanFolders = model.ScanFolders;
                }

                // The UI has always sent this, but the patch model never carried it, so the
                // binder dropped it and the setting silently failed to save.
                if (model.AutoSyncIntervalMinutes.HasValue)
                {
                    options.AutoSyncIntervalMinutes = model.AutoSyncIntervalMinutes.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("steam")]
        [SwaggerOperation(OperationId = "GetSteamOptions")]
        public async Task<SingletonResponse<SteamOptions>> GetSteamOptions()
        {
            return new SingletonResponse<SteamOptions>(_bakabaseOptionsManager.Get<SteamOptions>().Value);
        }

        [HttpPatch("steam")]
        [SwaggerOperation(OperationId = "PatchSteamOptions")]
        public async Task<BaseResponse> PatchSteamOptions([FromBody] SteamOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<SteamOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }

                if (model.ShowCover.HasValue)
                {
                    options.ShowCover = model.ShowCover.Value;
                }

                // Both of these were sent by the UI but absent from the patch model, so the
                // binder dropped them and neither setting ever saved.
                if (model.AutoSyncIntervalMinutes.HasValue)
                {
                    options.AutoSyncIntervalMinutes = model.AutoSyncIntervalMinutes.Value;
                }

                if (model.Language != null)
                {
                    // Empty means "follow the app language", which is what null represents in
                    // storage — a null on the wire cannot say that, it only means "unspecified".
                    options.Language = string.IsNullOrWhiteSpace(model.Language) ? null : model.Language;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("fanbox")]
        [SwaggerOperation(OperationId = "GetFanboxOptions")]
        public async Task<SingletonResponse<FanboxOptions>> GetFanboxOptions()
        {
            return new SingletonResponse<FanboxOptions>(_bakabaseOptionsManager.Get<FanboxOptions>().Value);
        }

        [HttpPatch("fanbox")]
        [SwaggerOperation(OperationId = "PatchFanboxOptions")]
        public async Task<BaseResponse> PatchFanboxOptions([FromBody] FanboxOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<FanboxOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("fantia")]
        [SwaggerOperation(OperationId = "GetFantiaOptions")]
        public async Task<SingletonResponse<FantiaOptions>> GetFantiaOptions()
        {
            return new SingletonResponse<FantiaOptions>(_bakabaseOptionsManager.Get<FantiaOptions>().Value);
        }

        [HttpPatch("fantia")]
        [SwaggerOperation(OperationId = "PatchFantiaOptions")]
        public async Task<BaseResponse> PatchFantiaOptions([FromBody] FantiaOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<FantiaOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("patreon")]
        [SwaggerOperation(OperationId = "GetPatreonOptions")]
        public async Task<SingletonResponse<PatreonOptions>> GetPatreonOptions()
        {
            return new SingletonResponse<PatreonOptions>(_bakabaseOptionsManager.Get<PatreonOptions>().Value);
        }

        [HttpPatch("patreon")]
        [SwaggerOperation(OperationId = "PatchPatreonOptions")]
        public async Task<BaseResponse> PatchPatreonOptions([FromBody] PatreonOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<PatreonOptions>().SaveAsync(options =>
            {
                if (model.Accounts != null)
                {
                    options.Accounts = model.Accounts;
                }
                else if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.DefaultPath != null)
                {
                    options.DefaultPath = model.DefaultPath;
                }

                if (model.NamingConvention != null)
                {
                    options.NamingConvention = model.NamingConvention;
                }

                if (model.SkipExisting.HasValue)
                {
                    options.SkipExisting = model.SkipExisting.Value;
                }

                if (model.MaxRetries.HasValue)
                {
                    options.MaxRetries = model.MaxRetries.Value;
                }

                if (model.RequestTimeout.HasValue)
                {
                    options.RequestTimeout = model.RequestTimeout.Value;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("tmdb")]
        [SwaggerOperation(OperationId = "GetTmdbOptions")]
        public async Task<SingletonResponse<TmdbOptions>> GetTmdbOptions()
        {
            return new SingletonResponse<TmdbOptions>(_bakabaseOptionsManager.Get<TmdbOptions>().Value);
        }

        [HttpPatch("tmdb")]
        [SwaggerOperation(OperationId = "PatchTmdbOptions")]
        public async Task<BaseResponse> PatchTmdbOptions([FromBody] TmdbOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<TmdbOptions>().SaveAsync(options =>
            {
                if (model.MaxConcurrency.HasValue)
                {
                    options.MaxConcurrency = model.MaxConcurrency.Value;
                }

                if (model.RequestInterval.HasValue)
                {
                    options.RequestInterval = model.RequestInterval.Value;
                }

                if (model.Cookie != null)
                {
                    options.Cookie = model.Cookie;
                }

                if (model.UserAgent != null)
                {
                    options.UserAgent = model.UserAgent;
                }

                if (model.Referer != null)
                {
                    options.Referer = model.Referer;
                }

                if (model.Headers != null)
                {
                    options.Headers = model.Headers;
                }

                if (model.ApiKey != null)
                {
                    options.ApiKey = model.ApiKey;
                }
            });
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("av-sources")]
        [SwaggerOperation(OperationId = "GetAvSourceOptions")]
        public SingletonResponse<AvSourceOptions> GetAvSourceOptions()
        {
            return new SingletonResponse<AvSourceOptions>(_bakabaseOptionsManager.Get<AvSourceOptions>().Value);
        }

        [HttpPatch("av-sources")]
        [SwaggerOperation(OperationId = "PatchAvSourceOptions")]
        public async Task<BaseResponse> PatchAvSourceOptions([FromBody] AvSourceOptionsPatchInputModel model)
        {
            await _bakabaseOptionsManager.Get<AvSourceOptions>().SaveAsync(options =>
            {
                if (model.Sources != null)
                {
                    options.Sources = model.Sources;
                }

                if (model.PreferredSourcesByTarget != null)
                {
                    options.PreferredSourcesByTarget = model.PreferredSourcesByTarget;
                }
            });
            return BaseResponseBuilder.Ok;
        }
    }
}
