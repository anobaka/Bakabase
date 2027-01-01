using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bakabase.InsideWorld.Business;
using Microsoft.EntityFrameworkCore;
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
    public async Task<ListResponse<ProviderSlotEntry>> GetSlots(
        [FromServices] BakabaseDbContext db, CancellationToken ct, [FromQuery] ProviderSlotKind? kind = null)
    {
        var slots = slotRegistry.GetAllSlots(kind);
        var missing = pluginHost.GetMissingPluginSlots().Where(s => kind == null || s.Kind == kind)
            .ToDictionary(s => (s.Kind, s.SlotId));
        if (missing.Count == 0) return new(slots);

        // Look for actual history only when a provider is missing. An empty registration
        // left by a trial installation should never trigger a recovery prompt.
        var result = new List<ProviderSlotEntry>(slots.Count);
        foreach (var slot in slots)
        {
            if (!missing.TryGetValue((slot.Kind, slot.SlotId), out var orphan))
            {
                result.Add(slot);
                continue;
            }
            var id = slot.SlotId;
            var hasData = slot.Kind switch
            {
                ProviderSlotKind.PropertyValueScope =>
                    await db.ReservedPropertyValues.AnyAsync(v => v.Scope == id, ct) ||
                    await db.CustomPropertyValues.AnyAsync(v => v.Scope == id, ct),
                ProviderSlotKind.Enhancer =>
                    await db.EnhancementRecords.AnyAsync(v => v.EnhancerId == id, ct) ||
                    await db.Enhancements.AnyAsync(v => v.EnhancerId == id, ct),
                ProviderSlotKind.ResourceSource =>
                    await db.PlatformHoldings.AnyAsync(v => v.SourceSlotId == id, ct) ||
                    await db.ResourceSourceLinks.AnyAsync(v => (int)v.Source == id, ct),
                ProviderSlotKind.ThirdParty =>
                    await db.DownloadTasks.AnyAsync(v => (int)v.ThirdPartyId == id, ct) ||
                    await db.ResourceExternalIdentities.AnyAsync(v => (int)v.ThirdPartyId == id, ct),
                _ => false
            };
            result.Add(orphan with { HasHistoricalData = hasData });
        }
        return new(result);
    }

    /// <summary>
    /// Lists all <see cref="ProviderSlotKind.PropertyValueScope"/> layers (built-in, plugin-owned,
    /// historical unbound, and user-created custom manual layers) with their instance-level enabled state.
    /// </summary>
    [RemoteAccessible]
    [HttpGet("scopes")]
    [SwaggerOperation(OperationId = "GetInstanceValueScopes")]
    public ListResponse<ProviderSlotEntry> GetValueScopes() =>
        new(slotRegistry.GetAllSlots(ProviderSlotKind.PropertyValueScope));

    /// <summary>
    /// Enables or hides a <see cref="ProviderSlotKind.PropertyValueScope"/> layer on this Bakabase instance
    /// without deleting any stored property values.
    /// </summary>
    [HttpPut("scopes/{slotId:int}/enabled")]
    [SwaggerOperation(OperationId = "SetInstanceValueScopeEnabled")]
    public async Task<SingletonResponse<ProviderSlotEntry>> SetValueScopeEnabled(
        int slotId,
        [FromBody] PluginSlotSetEnabledInputModel input,
        CancellationToken ct)
    {
        try
        {
            var entry = await slotRegistry.SetSlotEnabledAsync(
                ProviderSlotKind.PropertyValueScope, slotId, input.Enabled, ct);
            return new SingletonResponse<ProviderSlotEntry>(entry);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is InvalidOperationException or ArgumentException)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Creates a new user-defined pure-data <see cref="ProviderSlotKind.PropertyValueScope"/> layer.
    /// </summary>
    [HttpPost("scopes")]
    [SwaggerOperation(OperationId = "CreateCustomValueScope")]
    public async Task<SingletonResponse<ProviderSlotEntry>> CreateCustomValueScope(
        [FromBody] PluginCustomScopeInputModel input,
        CancellationToken ct)
    {
        try
        {
            var entry = await slotRegistry.CreateCustomValueScopeAsync(input.DisplayName, ct);
            return new SingletonResponse<ProviderSlotEntry>(entry);
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Renames a user-created custom <see cref="ProviderSlotKind.PropertyValueScope"/> layer.
    /// </summary>
    [HttpPut("scopes/{slotId:int}")]
    [SwaggerOperation(OperationId = "RenameCustomValueScope")]
    public async Task<SingletonResponse<ProviderSlotEntry>> RenameCustomValueScope(
        int slotId,
        [FromBody] PluginCustomScopeInputModel input,
        CancellationToken ct)
    {
        try
        {
            var entry = await slotRegistry.RenameCustomValueScopeAsync(slotId, input.DisplayName, ct);
            return new SingletonResponse<ProviderSlotEntry>(entry);
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (Exception ex) when (ex is InvalidOperationException or ArgumentException)
        {
            return SingletonResponseBuilder<ProviderSlotEntry>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Deletes a user-created custom <see cref="ProviderSlotKind.PropertyValueScope"/> layer slot definition.
    /// </summary>
    [HttpDelete("scopes/{slotId:int}")]
    [SwaggerOperation(OperationId = "DeleteCustomValueScope")]
    public async Task<BaseResponse> DeleteCustomValueScope(int slotId, CancellationToken ct)
    {
        try
        {
            await slotRegistry.DeleteCustomValueScopeAsync(slotId, ct);
            return BaseResponseBuilder.Ok;
        }
        catch (KeyNotFoundException ex)
        {
            return BaseResponseBuilder.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (InvalidOperationException ex)
        {
            return BaseResponseBuilder.BuildBadRequest(ex.Message);
        }
    }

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
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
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
    /// Validates a session cookie via a loaded plugin's <c>IPluginAuthHttpContributor</c>.
    /// </summary>
    [HttpPost("{pluginId}/validate-cookie")]
    [SwaggerOperation(OperationId = "ValidatePluginCookie")]
    public async Task<SingletonResponse<Bakabase.Plugin.Abstractions.PluginCookieValidationResult>> ValidatePluginCookie(
        string pluginId,
        [FromBody] PluginValidateCookieInputModel input,
        CancellationToken ct)
    {
        var loaded = pluginHost.TryGetLoadedPlugin(pluginId);
        if (loaded == null)
        {
            return SingletonResponseBuilder<Bakabase.Plugin.Abstractions.PluginCookieValidationResult>.Build(
                ResponseCode.NotFound, $"Plugin '{pluginId}' is not installed.");
        }

        if (loaded.State != PluginLoadState.Loaded || loaded.AuthHttp == null)
        {
            return SingletonResponseBuilder<Bakabase.Plugin.Abstractions.PluginCookieValidationResult>.BuildBadRequest(
                $"Plugin '{pluginId}' is not active or does not expose cookie validation.");
        }

        var result = await loaded.AuthHttp.ValidateCookieAsync(input.Cookie ?? string.Empty, ct);
        return new SingletonResponse<Bakabase.Plugin.Abstractions.PluginCookieValidationResult>(result);
    }

    /// <summary>
    /// Reads the isolated JSON options object persisted for a plugin under <c>plugins/data/{pluginId}/options.json</c>.
    /// </summary>
    [HttpGet("{pluginId}/options")]
    [SwaggerOperation(OperationId = "GetPluginOptions")]
    public async Task<SingletonResponse<PluginOptionsPayloadModel>> GetOptions(
        string pluginId,
        CancellationToken ct)
    {
        try
        {
            var options = await pluginHost.GetPluginOptionsAsync(pluginId, ct);
            return new SingletonResponse<PluginOptionsPayloadModel>(new PluginOptionsPayloadModel { Options = options });
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginOptionsPayloadModel>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<PluginOptionsPayloadModel>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Replaces the isolated JSON options object persisted for a plugin under <c>plugins/data/{pluginId}/options.json</c>.
    /// </summary>
    [HttpPut("{pluginId}/options")]
    [SwaggerOperation(OperationId = "PutPluginOptions")]
    public async Task<SingletonResponse<PluginOptionsPayloadModel>> PutOptions(
        string pluginId,
        [FromBody] PluginOptionsPayloadModel? input,
        CancellationToken ct)
    {
        try
        {
            using var emptyDoc = JsonDocument.Parse("{}");
            var payload = input?.Options ?? emptyDoc.RootElement;
            var saved = await pluginHost.SavePluginOptionsAsync(pluginId, payload, ct);
            return new SingletonResponse<PluginOptionsPayloadModel>(new PluginOptionsPayloadModel { Options = saved });
        }
        catch (KeyNotFoundException ex)
        {
            return SingletonResponseBuilder<PluginOptionsPayloadModel>.Build(ResponseCode.NotFound, ex.Message);
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<PluginOptionsPayloadModel>.BuildBadRequest(ex.Message);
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
