using System.Net;
using System.Net.Http.Json;
using System.Net.WebSockets;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Remoting.Components.Connection;
using Bakabase.Service.Components.Access;
using Bakabase.Service.Controllers;
using Bakabase.Tests.RemoteAccess.Service;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests.Access;

[TestClass]
public class InstanceAccessTests
{
    private static Task<ServiceGateHost> Start() =>
        ServiceGateHost.StartAsync([typeof(AccessController), typeof(GuardProbeController), typeof(RemoteAccessController)]);

    private static async Task<HttpResponseMessage> Send(ServiceGateHost host, HttpMethod method, string path,
        string? json = null, string? cookie = null, bool remote = false)
    {
        using var request = host.Request(method, path, json: json);
        if (cookie != null) request.Headers.Add("Cookie", cookie);
        if (remote) request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.0.2.12");
        return await host.SendAsync(request);
    }

    private static string Cookie(HttpResponseMessage response)
    {
        Assert.AreEqual(HttpStatusCode.NoContent, response.StatusCode);
        var issued = response.Headers.GetValues("Set-Cookie").Last();
        StringAssert.Contains(issued.ToLowerInvariant(), "httponly");
        StringAssert.Contains(issued.ToLowerInvariant(), "samesite=strict");
        return issued.Split(';')[0];
    }

    [TestMethod]
    public async Task Local_instance_locks_with_remote_access_off_and_survives_restart()
    {
        await using var host = await Start();
        host.Remote.Mode = RemoteAccessMode.Disabled;
        var open = await Send(host, HttpMethod.Get, "/access/session");
        Assert.AreEqual("open", (await open.Content.ReadFromJsonAsync<AccessSessionViewModel>())!.State);
        var cookie = Cookie(await Send(host, HttpMethod.Put, "/access/password", """{"password":"first"}"""));
        var restarted = new InstanceAccessSessions(host.Root, TimeProvider.System);
        Assert.AreEqual("locked", restarted.Read(new DefaultHttpContext().Request).State);
        foreach (var path in new[] { "/test-probe/read", "/hub/ui/negotiate", "/mcp", "/federation/local/servers" })
        {
            var response = await Send(host, HttpMethod.Get, path);
            Assert.AreEqual(HttpStatusCode.Unauthorized, response.StatusCode, path);
            Assert.AreEqual("PasswordRequired", response.Headers.GetValues("X-Bakabase-Access").Single(), path);
        }
        Assert.AreEqual(HttpStatusCode.OK, (await Send(host, HttpMethod.Get, "/")).StatusCode);
        Assert.AreEqual(HttpStatusCode.OK, (await Send(host, HttpMethod.Get, "/test-probe/read", cookie: cookie)).StatusCode);
        Assert.AreEqual(HttpStatusCode.Forbidden, (await Send(host, HttpMethod.Get, "/test-probe/read", cookie: cookie, remote: true)).StatusCode);

        var invalid = await Send(host, HttpMethod.Delete, "/access/password", """{"currentPassword":"wrong"}""", cookie);
        Assert.AreEqual(HttpStatusCode.Unauthorized, invalid.StatusCode);
        var second = Cookie(await Send(host, HttpMethod.Post, "/access/session", """{"password":"first"}"""));
        var updated = Cookie(await Send(host, HttpMethod.Put, "/access/password", """{"currentPassword":"first","password":"second"}""", cookie));
        foreach (var revoked in new[] { cookie, second })
            Assert.AreEqual(HttpStatusCode.Unauthorized, (await Send(host, HttpMethod.Get, "/test-probe/read", cookie: revoked)).StatusCode);
        using var crossSite = host.Request(HttpMethod.Delete, "/access/password", origin: "https://other.example", json: """{"currentPassword":"second"}""");
        crossSite.Headers.Add("Cookie", updated);
        Assert.AreEqual(HttpStatusCode.Forbidden, (await host.SendAsync(crossSite)).StatusCode);
        Assert.AreEqual(HttpStatusCode.NoContent, (await Send(host, HttpMethod.Delete, "/access/session", cookie: updated)).StatusCode);
        Assert.AreEqual(HttpStatusCode.Unauthorized, (await Send(host, HttpMethod.Get, "/test-probe/read", cookie: updated)).StatusCode);
        var last = Cookie(await Send(host, HttpMethod.Post, "/access/session", """{"password":"second"}"""));
        Assert.AreEqual(HttpStatusCode.NoContent, (await Send(host, HttpMethod.Delete, "/access/password", """{"currentPassword":"second"}""", last)).StatusCode);
        Assert.AreEqual(HttpStatusCode.OK, (await Send(host, HttpMethod.Get, "/test-probe/read")).StatusCode);
    }

    [TestMethod]
    public async Task Unlock_preserves_network_permissions_and_paired_devices_keep_their_proof()
    {
        await using var host = await Start();
        var cookie = Cookie(await Send(host, HttpMethod.Put, "/access/password", """{"password":"test"}"""));
        Assert.AreEqual(HttpStatusCode.Forbidden, (await Send(host, HttpMethod.Get, "/test-probe/read", cookie: cookie, remote: true)).StatusCode);
        Assert.AreEqual(HttpStatusCode.OK, (await Send(host, HttpMethod.Get, "/remote-access/server-info", remote: true)).StatusCode);
        var devices = host.Services.GetRequiredService<IRemoteDeviceService>();
        var code = await devices.IssuePairingCodeAsync();
        var pair = await devices.PairWithCodeAsync(code.Code, "desktop", RemoteDevicePlatform.Windows);
        foreach (var remote in new[] { true, false })
        {
            using var signed = host.Request(HttpMethod.Get, "/test-probe/read");
            await UpstreamRequestSigner.SignAsync(signed, pair.Credentials!.DeviceId,
                RemoteRequestSignature.FromBase64Url(pair.Credentials.Key), DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            if (remote) signed.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.0.2.12");
            Assert.AreEqual(HttpStatusCode.OK, (await host.SendAsync(signed)).StatusCode);
        }
        host.Remote.RequirePairing = true;
        Assert.AreEqual(HttpStatusCode.Unauthorized, (await Send(host, HttpMethod.Get, "/access/session", cookie: cookie, remote: true)).StatusCode);
    }

    [TestMethod]
    public async Task Expired_cookie_requires_the_password_again()
    {
        var clock = new SessionClock();
        await using var host = await Start();
        var sessions = new InstanceAccessSessions(host.Root, clock);
        var context = new DefaultHttpContext();
        Assert.AreEqual(InstanceAccessSessions.Result.Success, sessions.ChangePassword(context, null, "test", false));
        context.Request.Headers.Cookie = context.Response.Headers.SetCookie.ToString().Split(';')[0];
        Assert.AreEqual("unlocked", sessions.Read(context.Request).State);
        clock.Advance = InstanceAccessSessions.Lifetime;
        Assert.AreEqual("locked", sessions.Read(context.Request).State);
    }

    private sealed class SessionClock : TimeProvider
    {
        public TimeSpan Advance { get; set; }
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Advance;
    }

    [TestMethod]
    public async Task Https_proxy_session_can_open_its_own_hub()
    {
        await using var host = await Start();
        const string browserOrigin = "https://library.example";
        using var enable = host.Request(HttpMethod.Put, "/access/password", "same-origin", browserOrigin,
            """{"password":"test"}""");
        enable.Headers.Host = "library.example";
        using var response = await host.SendAsync(enable);
        var cookie = Cookie(response);
        StringAssert.Contains(response.Headers.GetValues("Set-Cookie").Single().ToLowerInvariant(), "secure");
        using var hub = await host.OpenSocketAsync("/hub/ui", browserOrigin,
            headers: new Dictionary<string, string> { ["Cookie"] = cookie, ["Host"] = "library.example" });
        StringAssert.Contains(await ServiceGateHost.PingOverSocketAsync(hub), "pong");
    }

    [TestMethod]
    public async Task Enabling_protection_disconnects_an_open_local_hub_and_login_is_rate_limited()
    {
        await using var host = await Start();
        using var socket = await host.OpenSocketAsync("/hub/ui", host.Origin);
        StringAssert.Contains(await ServiceGateHost.PingOverSocketAsync(socket), "pong");
        Cookie(await Send(host, HttpMethod.Put, "/access/password", """{"password":"test"}"""));
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try
        {
            // SignalR can send its close frame before the WebSocket closing handshake.
            while (socket.State == WebSocketState.Open)
                await socket.ReceiveAsync(new ArraySegment<byte>(new byte[512]), timeout.Token);
        }
        catch (WebSocketException) { }
        Assert.AreNotEqual(WebSocketState.Open, socket.State);
        for (var i = 0; i < 8; i++)
            Assert.AreEqual(HttpStatusCode.Unauthorized, (await Send(host, HttpMethod.Post, "/access/session", """{"password":"wrong"}""")).StatusCode);
        Assert.AreEqual(HttpStatusCode.TooManyRequests, (await Send(host, HttpMethod.Post, "/access/session", """{"password":"wrong"}""")).StatusCode);
    }
}
