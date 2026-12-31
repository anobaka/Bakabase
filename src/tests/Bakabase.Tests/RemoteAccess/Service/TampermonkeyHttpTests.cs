using System.IO;
using System.Net;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Components.Tampermonkey;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Infrastructures.Components.Configurations.App;
using Bakabase.TestKit.Implementations;
using Bakabase.Service.Controllers;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using AppContext = Bakabase.Infrastructures.Components.App.AppContext;

namespace Bakabase.Tests.RemoteAccess.Service;

[TestClass]
public class TampermonkeyHttpTests
{
    private sealed class ScriptAsset : IDisposable
    {
        public string FilePath { get; }

        public ScriptAsset(bool exists = true)
        {
            FilePath = Path.Combine(Path.GetTempPath(), $"bakabase-http-test-{Guid.NewGuid():N}.user.js");
            if (exists)
            {
                File.WriteAllText(FilePath,
                    "// ==UserScript==\n// @grant GM_getValue\n// @grant GM_setValue\n" +
                    "// ==/UserScript==\n(function(){const stored=GM_getValue('api_base_url','');})();");
            }
        }

        public void Dispose()
        {
            if (File.Exists(FilePath)) File.Delete(FilePath);
        }
    }

    private static Task<ServiceGateHost> Start(ScriptAsset asset, ServerKind kind = ServerKind.Headless) =>
        ServiceGateHost.StartAsync([typeof(TampermonkeyController)], services =>
        {
            services.AddSingleton<IServerSelfDescription>(new ServerSelfDescription(() => kind));
            services.AddSingleton(sp => new TampermonkeyService(
                sp.GetRequiredService<AppContext>(),
                new TestBOptionsManager<AppOptions>(new AppOptions {Language = "zh-CN"}),
                asset.FilePath));
        });

    [TestMethod]
    [DataRow(ServerKind.Headless, false)]
    [DataRow(ServerKind.Headless, true)]
    [DataRow(ServerKind.Desktop, true)]
    [DataRow(ServerKind.Unknown, false)]
    public async Task Browser_install_uses_the_browser_origin_without_launching_on_the_host(ServerKind kind, bool remote)
    {
        using var asset = new ScriptAsset();
        await using var host = await Start(asset, kind);
        host.Remote.Mode = RemoteAccessMode.Unrestricted;
        using var request = host.Request(HttpMethod.Get, "/Tampermonkey/install");
        if (remote) request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
        using var response = await host.SendAsync(request);
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
        Assert.AreEqual("text/html", response.Content.Headers.ContentType!.MediaType);
        Assert.IsTrue(response.Headers.CacheControl!.NoStore);
        var html = await response.Content.ReadAsStringAsync();
        StringAssert.Contains(html, "window.location.origin");
        StringAssert.Contains(html, "window.location.replace(url.href)");
        StringAssert.Contains(html, "/script/bakabase.user.js");
    }

    [TestMethod]
    public async Task Script_defaults_to_the_requested_host_and_published_port()
    {
        using var asset = new ScriptAsset();
        await using var host = await Start(asset);
        host.Remote.Mode = RemoteAccessMode.Unrestricted;
        using var request = host.Request(HttpMethod.Get, "/Tampermonkey/script/bakabase.user.js");
        request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
        request.Headers.Host = "192.168.3.23:45678";
        using var response = await host.SendAsync(request);
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
        Assert.AreEqual("application/javascript", response.Content.Headers.ContentType!.MediaType);
        var script = await response.Content.ReadAsStringAsync();
        StringAssert.Contains(script, "\"http://192.168.3.23:45678\"");
        StringAssert.Contains(script, "// @connect      192.168.3.23\n");
        StringAssert.Contains(script, "GM_setValue('locale', \"zh\");");
        AssertUpdateMetadata(script, "http://192.168.3.23:45678");
        Assert.IsTrue(response.Headers.CacheControl!.NoStore);
    }

    [TestMethod]
    [DataRow("https://media.example:8443")]
    [DataRow("http://127.0.0.1:34568")]
    [DataRow("http://[::1]:34568")]
    public async Task Explicit_browser_or_relay_origin_survives_an_internal_http_host(string origin)
    {
        using var asset = new ScriptAsset();
        await using var host = await Start(asset);
        using var response = await host.SendAsync(HttpMethod.Get,
            "/Tampermonkey/script/bakabase.user.js?apiEndpoint=" + Uri.EscapeDataString(origin));
        Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
        var script = await response.Content.ReadAsStringAsync();
        StringAssert.Contains(script, System.Text.Json.JsonSerializer.Serialize(origin));
        AssertUpdateMetadata(script, origin);
    }

    [TestMethod]
    [DataRow(ServerKind.Headless)]
    [DataRow(ServerKind.Desktop)]
    public async Task Background_updates_keep_the_explicit_https_installation_origin(ServerKind kind)
    {
        const string origin = "https://media.example:8443";
        using var asset = new ScriptAsset();
        await using var host = await Start(asset, kind);
        using var installed = await host.SendAsync(HttpMethod.Get,
            "/Tampermonkey/script/bakabase.user.js?apiEndpoint=" + Uri.EscapeDataString(origin));
        var first = await installed.Content.ReadAsStringAsync();
        var updateUrl = new Uri(System.Text.RegularExpressions.Regex.Match(first, @"(?m)^// @updateURL\s+(\S+)").Groups[1].Value);
        Assert.AreEqual(origin, updateUrl.GetLeftPart(UriPartial.Authority));
        using var update = await host.SendAsync(HttpMethod.Get, updateUrl.PathAndQuery);
        Assert.AreEqual(HttpStatusCode.OK, update.StatusCode);
        var updated = await update.Content.ReadAsStringAsync();
        AssertUpdateMetadata(updated, origin);
        StringAssert.Contains(updated, "GM_setValue('api_base_url', \"https://media.example:8443\");");
        StringAssert.Contains(updated, "if (!GM_getValue('api_base_url', ''))");
        StringAssert.Contains(updated, "if (!GM_getValue('locale', ''))");
    }

    private static void AssertUpdateMetadata(string script, string origin)
    {
        var url = $"{origin}/Tampermonkey/script/bakabase.user.js?apiEndpoint={Uri.EscapeDataString(origin)}";
        StringAssert.Contains(script, "// @updateURL " + url);
        StringAssert.Contains(script, "// @downloadURL " + url);
    }

    [TestMethod]
    [DataRow("")]
    [DataRow("javascript:alert(1)")]
    [DataRow("https://user:password@example.com")]
    [DataRow("https://example.com/path")]
    [DataRow("https://example.com/?query=1")]
    [DataRow("https://example.com/#fragment")]
    public async Task Invalid_explicit_origin_is_rejected(string origin)
    {
        using var asset = new ScriptAsset();
        await using var host = await Start(asset);
        using var response = await host.SendAsync(HttpMethod.Get,
            "/Tampermonkey/script/bakabase.user.js?apiEndpoint=" + Uri.EscapeDataString(origin));
        Assert.AreEqual(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [TestMethod]
    [DataRow("/Tampermonkey/install")]
    [DataRow("/Tampermonkey/script/bakabase.user.js")]
    public async Task Unpaired_remote_callers_still_need_management_access(string path)
    {
        using var asset = new ScriptAsset();
        await using var host = await Start(asset);
        host.Remote.Mode = RemoteAccessMode.Enabled;
        using var request = host.Request(HttpMethod.Get, path);
        request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.3.100");
        using var response = await host.SendAsync(request);
        Assert.AreEqual(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [TestMethod]
    public async Task Missing_bundled_asset_is_reported_instead_of_installing_an_unconfigured_script()
    {
        using var asset = new ScriptAsset(exists: false);
        await using var host = await Start(asset);
        using var response = await host.SendAsync(HttpMethod.Get, "/Tampermonkey/script/bakabase.user.js");
        Assert.AreEqual(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.IsNull(response.Headers.Location);
    }
}
