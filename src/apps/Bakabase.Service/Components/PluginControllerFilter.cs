using System.Threading.Tasks;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Bakabase.Service.Components;

/// <summary>Reject stale links as soon as a package is disabled, before controller activation.</summary>
public sealed class PluginControllerFilter(IPluginHostService host) : IAsyncResourceFilter
{
    public async Task OnResourceExecutionAsync(ResourceExecutingContext context, ResourceExecutionDelegate next)
    {
        if (context.ActionDescriptor is ControllerActionDescriptor action &&
            !PackageIntegrationCatalog.IsEnabled(action.ControllerTypeInfo.Assembly, host))
        {
            context.Result = new NotFoundResult();
            return;
        }
        await next();
    }
}
