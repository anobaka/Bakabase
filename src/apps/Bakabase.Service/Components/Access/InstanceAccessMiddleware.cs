using System;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Modules.Federation.Security;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Service.Components.OAuth;
using Bakabase.Service.Components.RemoteAccess;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.SpaServices.StaticFiles;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Service.Components.Access;

public sealed class InstanceAccessMiddleware(RequestDelegate next)
{
    internal const string ChallengeHeader = "X-Bakabase-Access";
    internal static readonly object AdmissionKey = new();
    internal static readonly object DeviceKey = new();

    // A TLS-terminating proxy can forward a WebSocket over HTTP. Browsers omit fetch
    // metadata on that handshake, but its Origin must still match this session's verified UI.
    internal static bool MatchesHttpsSessionOrigin(HttpContext context) =>
        context.Items[AdmissionKey] is InstanceAccessSessions.Admission { HttpsOrigin: { Length: > 0 } origin } &&
        string.Equals(origin, context.Request.Headers.Origin.ToString(), StringComparison.OrdinalIgnoreCase) &&
        string.Equals(origin, "https://" + context.Request.Host, StringComparison.OrdinalIgnoreCase) &&
        context.Request.Headers["Sec-Fetch-Site"].ToString() is "" or "same-origin";

    public async Task InvokeAsync(HttpContext context, InstanceAccessSessions sessions)
    {
        var request = context.Request;
        if (IsBootstrapAsset(request) || IsProtocolEndpoint(context) ||
            HttpMethods.IsOptions(request.Method) && request.Headers.ContainsKey("Access-Control-Request-Method"))
        {
            await next(context);
            return;
        }

        var admission = sessions.Read(request);
        var device = context.GetRemoteAccessContext()?.IsPaired == true;
        // The existing network policy skips signature work on loopback. When this instance
        // is locked, a relay on the same machine still has to prove its device identity.
        if (!device && admission.State != "open" &&
            (context.GetRemoteAccessContext()?.IsLoopback == true ||
             FederationHttpContext.GetKind(context) == FederationEndpointKind.Local) &&
            (RemoteRequestSignature.TryParseHeader(request.Headers.Authorization.ToString()) != null ||
             request.Query.ContainsKey(SignedMediaUrl.QueryKey)))
        {
            var auth = await RemoteAccessMiddleware.AuthenticateAsync(context,
                context.RequestServices.GetRequiredService<RemoteDeviceAuthenticator>());
            device = auth.Outcome == DeviceAuthOutcome.Authenticated;
            if (device && context.GetRemoteAccessContext() is { } remote)
                context.SetRemoteAccessContext(remote with { Device = auth.Device });
        }

        if (device) context.Items[DeviceKey] = true;
        context.Items[AdmissionKey] = admission;
        if (admission.State != "open" || request.Path.StartsWithSegments("/access"))
            context.Response.OnStarting(() =>
            {
                context.Response.Headers.CacheControl = "private, no-store";
                return Task.CompletedTask;
            });

        var sessionEndpoint = request.Path == "/access/session" &&
            (HttpMethods.IsGet(request.Method) || HttpMethods.IsPost(request.Method) || HttpMethods.IsDelete(request.Method));
        if (!device && !sessionEndpoint && admission.State == "locked")
        {
            context.Response.StatusCode = StatusCodes.Status401Unauthorized;
            context.Response.Headers[ChallengeHeader] = "PasswordRequired";
            var origins = context.RequestServices.GetRequiredService<ServiceCorsOrigins>();
            var origin = request.Headers.Origin.ToString();
            if (origins.TrustsDevServer && ServiceCorsOrigins.DevServerOrigins.Contains(origin, StringComparer.Ordinal))
            {
                context.Response.Headers.AccessControlAllowOrigin = origin;
                context.Response.Headers.AccessControlAllowCredentials = "true";
                context.Response.Headers.AccessControlExposeHeaders = ChallengeHeader;
            }
            await context.Response.WriteAsJsonAsync(new { code = 401, message = "PasswordRequired" });
            return;
        }
        if (!device && admission.State == "unlocked" &&
            (!OwnerUiOriginGuard.IsAllowed(context) && !MatchesHttpsSessionOrigin(context) ||
             request.Headers["Sec-Fetch-Site"] == "same-site" && request.Headers.Origin.Count == 0))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        await next(context);
    }

    private static bool IsBootstrapAsset(HttpRequest request)
    {
        if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method)) return false;
        if (request.Path.Value is "/" or "/index.html" or "/favicon.ico" or "/vite.svg") return true;
        // Only Vite's packaged assets, never user media or arbitrary routes sharing a suffix.
        return request.Path.StartsWithSegments("/assets", out var rest) && rest.Value is { Length: > 1 } file &&
               file.AsSpan(1).IndexOfAny('/', '\\') < 0 && !file.Contains("..", StringComparison.Ordinal) &&
               request.HttpContext.RequestServices.GetService<ISpaStaticFileProvider>()?.FileProvider?
                   .GetFileInfo("assets" + file).Exists == true;
    }

    private static bool IsProtocolEndpoint(HttpContext context)
    {
        var request = context.Request;
        return FederationHttpContext.GetKind(context) is FederationEndpointKind.Public or FederationEndpointKind.Export ||
               OAuthProviderRegistry.IsCallbackRequest(request) ||
               HttpMethods.IsGet(request.Method) && request.Path == "/remote-access/server-info" ||
               HttpMethods.IsPost(request.Method) && request.Path.Value is
                   "/remote-access/pair/code" or "/remote-access/pair/request" or "/remote-access/pair/claim";
    }
}
