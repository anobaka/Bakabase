using Bakabase.Infrastructures.Components.App;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.Abstractions.Components.FileSystem;
using System;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Models.Constants;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.ResponseModels;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;

public class ExHentaiDownloaderHelper(
    IBOptionsManager<ExHentaiOptions> optionsManager,
    IDownloaderLocalizer localizer,
    IHttpClientFactory clients, IUserStoragePolicy storagePolicy, AppService appService,
    IBOptions<DownloaderGlobalOptions> globalOptions, ThirdPartyAccessRestrictions restrictions)
    : AbstractDownloaderHelper<ExHentaiOptions>(optionsManager, localizer,
        request => ExHentaiCookieValidator.SendProbeAsync(clients, request), storagePolicy, globalOptions)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.ExHentai;

    public override async Task<DownloadTask[]> BuildTasks(DownloadTaskAddInputModel model)
    {
        var tasks = await base.BuildTasks(model);
        return ApplyDefaults(tasks);
    }

    public async Task<DownloadTask[]> BuildAcquisitionTasks(int acquisitionTaskId, DownloadTaskAddInputModel model)
    {
        if (storagePolicy.IsRestricted)
            DownloadTaskStorage.EnsureAcquisitionDirectory(model.DownloadPath, appService.AppDataDirectory, acquisitionTaskId);
        return ApplyDefaults(await BuildValidatedTasks(model));
    }

    private DownloadTask[] ApplyDefaults(DownloadTask[] tasks)
    {
        var defaults = optionsManager.Value;
        var preferTorrentDefault = defaults.PreferTorrent;
        var resultWorkflowDefault = defaults.DownloadResultWorkflowId;
        foreach (var task in tasks)
        {
            task.Options = ApplyDefaultTaskOptions(task.Options, preferTorrentDefault, resultWorkflowDefault,
                defaults.DownloadMode, defaults.SaveTorrentFile, defaults.FallbackToDirect, defaults.NoTorrentAction);
        }

        return tasks;
    }

    // Freeze the global PreferTorrent default onto the task at creation; an explicit per-task value is kept.
    internal static string ApplyDefaultTaskOptions(string? rawOptions, bool preferTorrentDefault, int? resultWorkflowDefault,
        ExHentaiDownloadMode? downloadModeDefault = null, bool saveTorrentFileDefault = false,
        bool fallbackToDirectDefault = true, ExHentaiNoTorrentAction? noTorrentActionDefault = null)
    {
        ExHentaiTaskOptionsPatch? patch = null;
        if (!string.IsNullOrWhiteSpace(rawOptions))
        {
            try
            {
                patch = JsonSerializer.Deserialize<ExHentaiTaskOptionsPatch>(rawOptions, JsonSerializerOptions.Web);
            }
            catch (JsonException)
            {
                // ignored: malformed options fall back to defaults
            }
        }

        var resultWorkflowId = patch?.DownloadResultWorkflowSpecified == true
            ? patch.DownloadResultWorkflowId : resultWorkflowDefault;
        var explicitLegacySeedOnly = patch?.NoTorrentAction == null &&
            (patch?.DownloadMode == ExHentaiDownloadMode.TorrentFile ||
             patch?.DownloadMode == null && patch?.PreferTorrent == true);
        var options = new ExHentaiTaskOptions
        {
            PreferTorrent = patch?.PreferTorrent ?? preferTorrentDefault,
            // Creation alone adopts the new default. Existing rows are read directly and keep
            // their legacy nullable mode and no-torrent behavior until explicitly edited.
            DownloadMode = patch?.DownloadMode ?? (patch?.PreferTorrent.HasValue == true
                ? patch.PreferTorrent.Value
                    ? explicitLegacySeedOnly ? ExHentaiDownloadMode.TorrentFile : ExHentaiDownloadMode.Torrent
                    : ExHentaiDownloadMode.Direct
                : downloadModeDefault ?? (preferTorrentDefault ? ExHentaiDownloadMode.Torrent : ExHentaiDownloadMode.Direct)),
            SaveTorrentFile = patch?.SaveTorrentFile ?? saveTorrentFileDefault,
            FallbackToDirect = patch?.FallbackToDirect ?? fallbackToDirectDefault,
            // An older client can explicitly forbid fallback without knowing NoTorrentAction.
            // Preserve that opt-out ahead of newer global defaults; an explicit new policy wins.
            NoTorrentAction = patch?.NoTorrentAction ?? (patch?.FallbackToDirect == false || explicitLegacySeedOnly
                ? ExHentaiNoTorrentAction.Fail : noTorrentActionDefault ?? ExHentaiNoTorrentAction.DirectDownload),
            DownloadResultWorkflowId = resultWorkflowId is > 0 ? resultWorkflowId : null,
            // Carried over rather than reset, so re-submitting a task does not throw away a
            // still-valid torrent verdict.
            NoTorrentCheckedAt = patch?.NoTorrentCheckedAt,
            TorrentFoundAt = patch?.TorrentFoundAt,
            TorrentDownloadedAt = patch?.TorrentDownloadedAt
        };
        return JsonSerializer.Serialize(options, JsonSerializerOptions.Web);
    }

    protected override string CookieValidationUrl => ExHentaiClient.Domain;

    protected override HttpRequestMessage CreateCookieValidationRequest(string cookie) =>
        ExHentaiCookieValidator.CreateProbe(cookie);

    protected override Task<bool> IsCookieValidResponse(HttpResponseMessage response) =>
        ExHentaiCookieValidator.IsAuthenticatedAsync(response, restrictions);

    protected override async Task<BaseResponse> ValidateCommonRequirementsAsync(DownloadTaskAddInputModel model)
    {
        // First run the base common validation
        var baseValidation = await base.ValidateCommonRequirementsAsync(model);
        if (!baseValidation.IsSuccess())
        {
            return baseValidation;
        }

        // ExHentai-specific common validation
        // Validate rate limiting settings - ExHentai requires at least 1 second
        if (model.Interval.HasValue && model.Interval.Value < 1000)
        {
            return BaseResponseBuilder.BuildBadRequest(
                "ExHentai requires minimum 1000ms interval to avoid rate limiting");
        }

        return BaseResponseBuilder.Ok;
    }

    protected override async Task<BaseResponse> ValidateSpecificRequirementsAsync(DownloadTaskAddInputModel model)
    {
        if (model.Type == (int)ExHentaiDownloadTaskType.Watched && model.Keys is not { Count: > 0 })
            model.Keys = ["https://exhentai.org/watched"];
        // Validate that keys are required and present
        var keysValidation = ValidateKeysRequired(model);
        if (!keysValidation.IsSuccess())
        {
            return keysValidation;
        }

        // Custom validation: Check if keys are valid URLs or gallery IDs
        foreach (var key in model.Keys!)
        {
            if (!IsValidExHentaiKey(key))
            {
                return BaseResponseBuilder.BuildBadRequest(
                    $"Invalid ExHentai key format: {key}. Must be URL or gallery ID.");
            }
        }

        return BaseResponseBuilder.Ok;
    }

    private static bool IsValidExHentaiKey(string key)
    {
        // Check if it's a URL
        if (Uri.TryCreate(key, UriKind.Absolute, out var uri))
        {
            return uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort && uri.UserInfo.Length == 0 &&
                   new GalleryDownloadTargetMatcher().Match(uri, key) != null;
        }

        // Check if it's a numeric gallery ID
        return long.TryParse(key, out var galleryId) && galleryId > 0;
    }
}
