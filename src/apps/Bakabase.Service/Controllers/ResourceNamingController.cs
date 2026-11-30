using System;
using System.IO;
using System.Threading.Tasks;
using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Service.Components.RemoteAccess;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

[ApiController]
[RemoteAccessible]
[Route("~/resource-naming")]
public sealed class ResourceNamingController(ResourceNamingService service, IMediaPathGuard paths) : ControllerBase
{
    [HttpGet("providers"), SwaggerOperation(OperationId = "GetResourceNamingProviders")]
    public ListResponse<string> Providers() => new(service.ProviderIds);

    [HttpGet("providers/{providerId}/languages"), SwaggerOperation(OperationId = "GetResourceNamingLanguages")]
    public async Task<ListResponse<string>> Languages(string providerId)
    {
        try { return new(await service.GetLanguagesAsync(providerId, HttpContext.RequestAborted)); }
        catch (ArgumentException ex) { return ListResponseBuilder<string>.BuildBadRequest(ex.Message); }
    }

    [HttpPost("preview"), SwaggerOperation(OperationId = "PreviewResourceNaming")]
    public Task<SingletonResponse<ResourceNamingPreview>> Preview([FromBody] ResourceNamingPreviewInput input) =>
        Respond(input.RootPath, () => service.PreviewAsync(input, HttpContext.RequestAborted));

    [HttpPost("regroup"), SwaggerOperation(OperationId = "RegroupResourceNaming")]
    public Task<SingletonResponse<ResourceNamingRegroupResult>> Regroup([FromBody] ResourceNamingRegroupInput input) =>
        Respond(input.RootPath, () => service.RegroupAsync(input, HttpContext.RequestAborted));

    [HttpPost("apply"), SwaggerOperation(OperationId = "ApplyResourceNaming")]
    public Task<SingletonResponse<ResourceNamingResult>> Apply([FromBody] ResourceNamingApplyInput input) =>
        Respond(input.RootPath, () => service.ApplyAsync(input, HttpContext.RequestAborted));

    private async Task<SingletonResponse<T>> Respond<T>(string root, Func<Task<T>> action)
    {
        try
        {
            if (HttpContext.GetRemoteAccessContext() is not ({IsUnrestricted: true} or {IsPaired: true}) &&
                !await paths.IsServableAsync(root, HttpContext.RequestAborted))
                throw new UnauthorizedAccessException("This directory is outside the media libraries Bakabase serves.");
            return new(await action());
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or InvalidOperationException)
        {
            return SingletonResponseBuilder<T>.BuildBadRequest(ex.Message);
        }
    }
}
