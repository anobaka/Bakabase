using System;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Federation.Security;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Service.Components.Federation;

/// <summary>Older managers could forward these task-creation actions as named library operations.</summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class OwnerOnlyAcquisitionAttribute : Attribute;

/// <summary>Protect owner-local IDs against a restored/replaced data directory. Ordinary local APIs are unchanged.</summary>
public sealed class ManagedLibraryEpochFilter : IAsyncActionFilter
{
    public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        var expected = context.HttpContext.Request.Query["managedLibraryEpoch"].ToString();
        if (string.IsNullOrEmpty(expected)) { await next(); return; }
        if (context.ActionDescriptor.EndpointMetadata.Any(item => item is OwnerOnlyAcquisitionAttribute))
        {
            context.Result = new ObjectResult(new {code = "ManagedAcquisitionReadOnly",
                message = "Manage acquisition tasks on the device that owns them."}) {StatusCode = 403};
            return;
        }
        var identity = context.HttpContext.RequestServices.GetRequiredService<INodeIdentityProvider>();
        var current = await identity.GetAsync(context.HttpContext.RequestAborted);
        if (!NodeRequestSignature.IsIdentifier(expected) || current.LibraryEpoch != expected)
        {
            context.Result = new ConflictObjectResult(new {code = "LibraryEpochChanged",
                message = "This device's library was replaced. Refresh its resources before making changes."});
            return;
        }
        await next();
    }
}
