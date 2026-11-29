using System.Net;
using Microsoft.AspNetCore.Http;

namespace Bakabase.Remoting.Components.UserMachine;

/// <summary>The updater trust setting is available only in the desktop's own view.</summary>
public sealed class DesktopUpdateSourceHandler(string routeKey) : IUserMachineHandler
{
    public string RouteKey => routeKey;

    public Task HandleAsync(HttpContext context, IReadOnlyDictionary<string, string> routeValues) =>
        UserMachineResponse.WriteAsync(context, HttpStatusCode.Conflict,
            "Return to this app's own view to configure its desktop update source.");
}
