using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions.Slots;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Models.Input;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

[ApiController]
[Route("~/plugins")]
public sealed class PluginsController(
    IPluginHostService pluginHost,
    IProviderSlotRegistry slotRegistry) : ControllerBase
{
    /// <summary>
    /// Read-only UI descriptors of active plugins for desktop, web, and mobile clients.
    /// </summary>
    [RemoteAccessible]
    [HttpGet("descriptors")]
    [SwaggerOperation(OperationId = "GetPluginUiDescriptors")]
    public ListResponse<PluginUiDescriptor> GetDescriptors([FromQuery] string? locale = null) =>
        new(pluginHost.GetActiveUiDescriptors(locale));

    /// <summary>
    /// Read-only slot registry table mapping integer database slots to canonical plugin IDs.
    /// </summary>
    [RemoteAccessible]
    [HttpGet("slots")]
    [SwaggerOperation(OperationId = "GetProviderSlots")]
    public ListResponse<ProviderSlotEntry> GetSlots([FromQuery] ProviderSlotKind? kind = null) =>
        new(slotRegistry.GetAllSlots(kind));

    /// <summary>
    /// Serves a packaged static icon from an installed plugin directory.
    /// </summary>
    [RemoteAccessible]
    [HttpGet("{pluginId}/icon")]
    [SwaggerOperation(OperationId = "GetPluginIcon")]
    public IActionResult GetIcon(string pluginId)
    {
        var icon = pluginHost.OpenPluginIcon(pluginId);
        if (icon == null)
        {
            return NotFound();
        }

        return File(icon.Value.Stream, icon.Value.ContentType);
    }

    /// <summary>
    /// Administrative overview of installed, staged, disabled, and failed plugins.
    /// </summary>
    [HttpGet]
    [SwaggerOperation(OperationId = "GetAllPlugins")]
    public ListResponse<PluginStatusSummary> GetAll([FromQuery] string? locale = null) =>
        new(pluginHost.GetPluginStatuses(locale));

    /// <summary>
    /// Uploads and stages an offline <c>.bkp</c> plugin package for activation on restart.
    /// </summary>
    [HttpPost("packages")]
    [RequestSizeLimit(104_857_600)]
    [SwaggerOperation(OperationId = "UploadPluginPackage")]
    public async Task<SingletonResponse<PluginStatusSummary>> UploadPackage(IFormFile file, CancellationToken ct)
    {
        if (file == null || file.Length == 0)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.BuildBadRequest("A non-empty plugin package file is required.");
        }

        try
        {
            await using var stream = file.OpenReadStream();
            var status = await pluginHost.StagePackageAsync(stream, ct);
            return new SingletonResponse<PluginStatusSummary>(status);
        }
        catch (Exception ex) when (ex is InvalidDataException or InvalidOperationException or ArgumentException)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.BuildBadRequest(ex.Message);
        }
    }

    [HttpPut("{pluginId}/enabled")]
    [SwaggerOperation(OperationId = "SetPluginEnabled")]
    public async Task<SingletonResponse<PluginStatusSummary>> SetEnabled(
        string pluginId,
        [FromBody] PluginSetEnabledInputModel input,
        CancellationToken ct)
    {
        try
        {
            var status = await pluginHost.SetPluginEnabledAsync(pluginId, input.Enabled, ct);
            return new SingletonResponse<PluginStatusSummary>(status);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.BuildBadRequest(ex.Message);
        }
    }

    [HttpDelete("{pluginId}")]
    [SwaggerOperation(OperationId = "UninstallPlugin")]
    public async Task<BaseResponse> Uninstall(
        string pluginId,
        [FromQuery] bool deleteData = false,
        CancellationToken ct = default)
    {
        try
        {
            await pluginHost.StageUninstallAsync(pluginId, deleteData, ct);
            return BaseResponseBuilder.Ok;
        }
        catch (KeyNotFoundException ex)
        {
            return BaseResponseBuilder.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (ArgumentException ex)
        {
            return BaseResponseBuilder.BuildBadRequest(ex.Message);
        }
    }

    [HttpPost("slots/rebind")]
    [SwaggerOperation(OperationId = "RebindLegacyProviderSlot")]
    public async Task<SingletonResponse<ProviderSlotEntry>> RebindLegacySlot(
        [FromBody] PluginRebindLegacySlotInputModel input,
        CancellationToken ct)
    {
        try
        {
            var entry = await pluginHost.RebindLegacySlotAsync(
                input.Kind,
                input.LegacySlotId,
                input.TargetPluginId,
                ct);
            return new SingletonResponse<ProviderSlotEntry>(entry);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.BuildBadRequest(ex.Message);
        }
    }

    [HttpGet("feeds")]
    [SwaggerOperation(OperationId = "GetPluginFeeds")]
    public async Task<ListResponse<PluginFeedSource>> GetFeeds(CancellationToken ct) =>
        new(await pluginHost.GetFeedsAsync(ct));

    [HttpPost("feeds")]
    [SwaggerOperation(OperationId = "AddPluginFeed")]
    public async Task<SingletonResponse<PluginFeedSource>> AddFeed(
        [FromBody] PluginFeedAddInputModel input,
        CancellationToken ct)
    {
        try
        {
            var feed = await pluginHost.AddFeedAsync(input.Url, input.Name, ct);
            return new SingletonResponse<PluginFeedSource>(feed);
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<PluginFeedSource>.BuildBadRequest(ex.Message);
        }
    }

    [HttpDelete("feeds/{feedId}")]
    [SwaggerOperation(OperationId = "RemovePluginFeed")]
    public async Task<BaseResponse> RemoveFeed(string feedId, CancellationToken ct)
    {
        await pluginHost.RemoveFeedAsync(feedId, ct);
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("feeds/{feedId}/catalog")]
    [SwaggerOperation(OperationId = "GetPluginFeedCatalog")]
    public async Task<SingletonResponse<PluginFeedIndex>> GetFeedCatalog(string feedId, CancellationToken ct)
    {
        try
        {
            var catalog = await pluginHost.FetchFeedCatalogAsync(feedId, ct);
            return new SingletonResponse<PluginFeedIndex>(catalog);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginFeedIndex>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is InvalidDataException or HttpRequestException)
        {
            return SingletonResponseBuilder<PluginFeedIndex>.BuildBadRequest(ex.Message);
        }
    }

    [HttpPost("feeds/install")]
    [SwaggerOperation(OperationId = "InstallPluginFromFeed")]
    public async Task<SingletonResponse<PluginStatusSummary>> InstallFromFeed(
        [FromBody] PluginFeedInstallInputModel input,
        CancellationToken ct)
    {
        try
        {
            var summary = await pluginHost.InstallFromFeedAsync(input.FeedId, input.PluginId, ct);
            return new SingletonResponse<PluginStatusSummary>(summary);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is InvalidDataException or InvalidOperationException or ArgumentException or HttpRequestException)
        {
            return SingletonResponseBuilder<PluginStatusSummary>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Dispatches custom RPC calls to a loaded plugin under the isolated <c>/plugins/{pluginId}/actions/*</c> namespace.
    /// </summary>
    [HttpPost("{pluginId}/actions/{actionName}")]
    [SwaggerOperation(OperationId = "InvokePluginAction")]
    public async Task<SingletonResponse<PluginActionInvokeResponseViewModel>> InvokeAction(
        string pluginId,
        string actionName,
        [FromBody] PluginActionInvokeInputModel? input,
        CancellationToken ct)
    {
        try
        {
            using var emptyDoc = JsonDocument.Parse("{}");
            var payload = input?.Payload ?? emptyDoc.RootElement;
            var result = await pluginHost.InvokePluginActionAsync(pluginId, actionName, payload, ct);
            return new SingletonResponse<PluginActionInvokeResponseViewModel>(
                new PluginActionInvokeResponseViewModel { Result = result });
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginActionInvokeResponseViewModel>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or NotSupportedException)
        {
            return SingletonResponseBuilder<PluginActionInvokeResponseViewModel>.BuildBadRequest(ex.Message);
        }
    }
}
