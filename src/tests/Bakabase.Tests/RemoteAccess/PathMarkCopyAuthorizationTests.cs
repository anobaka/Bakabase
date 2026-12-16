using System.Reflection;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Controllers;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;

namespace Bakabase.Tests.RemoteAccess;

[TestClass]
public sealed class PathMarkCopyAuthorizationTests
{
    [TestMethod]
    [DataRow(nameof(PathMarkController.AddRange))]
    [DataRow(nameof(PathMarkController.Transfer))]
    [DataRow(nameof(PathMarkController.CopyMarks))]
    public void MarkWritesRequireTheSameAccess(string action)
    {
        var controller = typeof(PathMarkController);
        var descriptor = new ControllerActionDescriptor
        {
            MethodInfo = controller.GetMethod(action)!,
            ControllerTypeInfo = controller.GetTypeInfo()
        };
        var filter = new RemoteAccessAuthorizationFilter(new ServerSelfDescription(() => ServerKind.Headless));
        var cases = new (RemoteAccessContext Context, bool Allowed)[]
        {
            (new() { IsLoopback = true, Mode = RemoteAccessMode.Disabled }, true),
            (new() { IsLoopback = false, Mode = RemoteAccessMode.Unrestricted }, true),
            (new() { IsLoopback = false, Mode = RemoteAccessMode.Enabled, Device = new RemoteDevice { Id = "paired" } }, true),
            (new() { IsLoopback = false, Mode = RemoteAccessMode.Enabled }, false)
        };

        foreach (var (remote, allowed) in cases)
        {
            var http = new DefaultHttpContext();
            http.SetRemoteAccessContext(remote);
            var context = new AuthorizationFilterContext(new ActionContext(http, new RouteData(), descriptor), []);
            filter.OnAuthorization(context);
            if (allowed) Assert.IsNull(context.Result, action);
            else Assert.AreEqual(StatusCodes.Status403Forbidden, (context.Result as ObjectResult)?.StatusCode, action);
        }
    }
}
