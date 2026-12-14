using System.Threading;
using System.Threading.Tasks;
using System;
using System.Linq;
using System.Collections.Generic;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Models.Configs;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Models.ResponseModels;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Components.RemoteAccess;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Service.Components.Federation.MetadataReplicas;

namespace Bakabase.Service.Controllers;

public sealed record ManagedResourceDisplayOptions(UIOptions.UIResourceOptions UiResource,
    PropertyValueScope[] PropertyValueScopePriority, Dictionary<string, PropertyValueScopePriority[]> PropertyScopePriorities);

public sealed record ManagedResourceDisplayOptionsPatch(PropertyValueScope[]? PropertyValueScopePriority = null,
    ResourcePropertyValueScopePreferencePutInputModel? PropertyScopePreference = null);
public sealed record ManagedMetadataControlInput(string LibraryEpoch, bool Paused);

[ApiController]
[Route("management/library")]
public sealed class ManagedLibraryInfoController(ManagedLibraryService service) : ControllerBase
{
    [HttpGet("info")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "GetManagedLibraryInfo")]
    public async Task<ManagedLibraryInfo> Info(CancellationToken ct)
    {
        var info = await service.InfoAsync(ct);
        return ManagedSummaryEdits.IsPairedManager(HttpContext)
            ? info with {SummaryEditorVersion = ManagedSummaryEdits.ServerVersion} : info;
    }
}

[ApiController]
[Route("federation/local/management")]
[FederationEndpoint(FederationEndpointKind.Local)]
[FederationServerController.InvalidRequest]
public sealed class ManagedLibraryController(ManagedLibraryService service) : FederationControllerBase
{
    [HttpPost("{serverId}/metadata/control")]
    [SwaggerOperation(OperationId = "ControlManagedMetadataSync")]
    public async Task<IActionResult> ControlMetadata(string serverId, [FromBody] ManagedMetadataControlInput input,
        [FromServices] MetadataReplicaCoordinator coordinator, CancellationToken ct)
    {
        await coordinator.ControlAsync(serverId, input.LibraryEpoch, input.Paused, ct);
        return Ok(new {code = 0});
    }
    [HttpGet("resource-display-options")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "GetManagedResourceDisplayOptions")]
    public SingletonResponse<ManagedResourceDisplayOptions> ResourceDisplayOptions(
        [FromServices] IBOptionsManager<UIOptions> uiOptions,
        [FromServices] IBOptionsManager<ResourceOptions> resourceOptions) =>
        new(new ManagedResourceDisplayOptions(uiOptions.Value.Resource,
            resourceOptions.Value.PropertyValueScopePriority, resourceOptions.Value.PropertyScopePriorities));

    [HttpPatch("resource-display-options")]
    [RemoteAccessible]
    [SwaggerOperation(OperationId = "PatchManagedResourceDisplayOptions")]
    public async Task<IActionResult> PatchResourceDisplayOptions([FromBody] ManagedResourceDisplayOptionsPatch model,
        [FromServices] IBOptionsManager<ResourceOptions> resourceOptions)
    {
        if (model.PropertyScopePreference != null)
        {
            if (model.PropertyValueScopePriority != null || !ResourceOptions.ValidPropertyOrder(model.PropertyScopePreference))
                return BadRequest(new {code = 400, message = "Choose a valid property and distinct value sources."});
            await resourceOptions.SaveAsync(options => options.SetPropertyOrder(model.PropertyScopePreference));
            return Ok(new {code = 0});
        }

        if (model.PropertyValueScopePriority == null || model.PropertyValueScopePriority.Length > 32 ||
            model.PropertyValueScopePriority.Any(scope => !Enum.IsDefined(scope)))
            return BadRequest(new {code = 400, message = "Choose valid property value sources."});
        await resourceOptions.SaveAsync(options => options.PropertyValueScopePriority = model.PropertyValueScopePriority.Distinct().ToArray());
        return Ok(new {code = 0});
    }

    [HttpGet("sources")]
    [SwaggerOperation(OperationId = "GetManagedLibrarySources")]
    [ProducesResponseType(typeof(ManagedLibrarySources), 200)]
    public async Task<IActionResult> Sources(CancellationToken ct) => FederationResult(await service.SourcesAsync(ct));

    [HttpPost("{serverId}/request")]
    [RequestSizeLimit(ManagedLibraryOperations.MaximumRequestBytes)]
    [SwaggerOperation(OperationId = "RequestManagedLibrary")]
    public async Task<IActionResult> Execute(string serverId, [FromBody] ManagedLibraryRequest request, CancellationToken ct)
    {
        var response = await service.ExecuteAsync(serverId, request, ct);
        return new ContentResult {StatusCode = response.StatusCode, ContentType = "application/json; charset=utf-8",
            Content = response.Body};
    }
    [HttpPost("{serverId}/upload")]
    [RequestSizeLimit(ManagedLibraryOperations.MaximumUploadEnvelopeBytes)]
    [SwaggerOperation(OperationId = "UploadManagedLibraryFile")]
    public async Task<IActionResult> Upload(string serverId, [FromBody] ManagedLibraryRequest request, CancellationToken ct)
    {
        if (request.Operation is not ("uploadFile" or "addResourceAcquisitionTorrent"))
            throw new FederationAccessException("InvalidManagedOperation", 400, "Choose a resource upload operation.");
        return await Execute(serverId, request, ct);
    }

}
