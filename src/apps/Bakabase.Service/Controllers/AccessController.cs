using Bakabase.Service.Components.Access;
using Bakabase.Service.Components.RemoteAccess;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

public sealed class AccessPasswordInputModel
{
    public string? Password { get; set; }
    public string? CurrentPassword { get; set; }
}

public sealed record AccessSessionViewModel(string State, bool CanManagePassword, bool CanLock);

[Route("~/access")]
[OwnerUiOrigin("AccessOriginRejected")]
public sealed class AccessController(InstanceAccessSessions sessions) : ControllerBase
{
    [HttpGet("session"), RemoteAccessible]
    [SwaggerOperation(OperationId = "GetAccessSession")]
    public AccessSessionViewModel GetSession()
    {
        var admission = sessions.Read(Request);
        var device = HttpContext.Items.ContainsKey(InstanceAccessMiddleware.DeviceKey);
        var state = device && admission.State == "locked" ? "unlocked" : admission.State;
        var remote = HttpContext.GetRemoteAccessContext();
        return new(state, state != "locked" && (remote?.IsUnrestricted == true || device),
            admission.State == "unlocked" && !device);
    }

    [HttpPost("session"), RemoteAccessible, RequestSizeLimit(16384)]
    [SwaggerOperation(OperationId = "UnlockAccessSession")]
    public IActionResult Unlock([FromBody] AccessPasswordInputModel? input) =>
        Respond(sessions.Unlock(HttpContext, input?.Password));

    [HttpDelete("session"), RemoteAccessible]
    [SwaggerOperation(OperationId = "LockAccessSession")]
    public IActionResult Lock()
    {
        sessions.Lock(HttpContext);
        return NoContent();
    }

    [HttpPut("password"), RequestSizeLimit(16384)]
    [SwaggerOperation(OperationId = "SetAccessPassword")]
    public IActionResult SetPassword([FromBody] AccessPasswordInputModel? input) =>
        Respond(sessions.ChangePassword(HttpContext, input?.CurrentPassword, input?.Password, false));

    [HttpDelete("password"), RequestSizeLimit(16384)]
    [SwaggerOperation(OperationId = "RemoveAccessPassword")]
    public IActionResult RemovePassword([FromBody] AccessPasswordInputModel? input) =>
        Respond(sessions.ChangePassword(HttpContext, input?.CurrentPassword, null, true));

    private IActionResult Respond(InstanceAccessSessions.Result result) => result switch
    {
        InstanceAccessSessions.Result.Success => NoContent(),
        InstanceAccessSessions.Result.TooManyAttempts => StatusCode(StatusCodes.Status429TooManyRequests),
        InstanceAccessSessions.Result.InvalidPassword => Unauthorized(),
        InstanceAccessSessions.Result.Conflict => Conflict(),
        _ => BadRequest()
    };
}
