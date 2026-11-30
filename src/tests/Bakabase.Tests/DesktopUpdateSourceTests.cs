using System.Net;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Infrastructures.Components.App.Upgrade;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Service.Components;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Controllers;
using Bakabase.TestKit.Implementations;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging.Abstractions;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Newtonsoft.Json.Serialization;

namespace Bakabase.Tests;

[TestClass]
public sealed class DesktopUpdateSourceTests
{
    private string _directory = null!;
    private string? _environment;
    private BakabaseUpdateSource _source = null!;

    [TestInitialize]
    public void Initialize()
    {
        _directory = Directory.CreateTempSubdirectory("desktop-feed-").FullName;
        _source = new(true, _directory, () => _environment);
    }

    [TestCleanup]
    public void Cleanup() => Directory.Delete(_directory, true);

    [DataTestMethod]
    [DataRow("https://updates.example.org/Bakabase", "https://updates.example.org/Bakabase/")]
    [DataRow("  http://192.168.1.30:8080/feed/  ", "http://192.168.1.30:8080/feed/")]
    [DataRow("http://172.31.0.2", "http://172.31.0.2/")]
    [DataRow("http://[fd00::1]/updates", "http://[fd00::1]/updates/")]
    [DataRow("http://[::1]:8000", "http://[::1]:8000/")]
    [DataRow("http://nas.local/files", "http://nas.local/files/")]
    [DataRow("http://nas.home.arpa/feed", "http://nas.home.arpa/feed/")]
    [DataRow("http://nas.lan/feed", "http://nas.lan/feed/")]
    [DataRow("http://nas/files", "http://nas/files/")]
    [DataRow("  ", null)]
    public void NormalizesDirectoryUrls(string input, string? expected) =>
        Assert.AreEqual(expected, BakabaseUpdateSource.Normalize(input));

    [DataTestMethod]
    [DataRow("updates")]
    [DataRow("file:///private/files")]
    [DataRow("https://user:password@cdn.example/release")]
    [DataRow("https://@cdn.example/release")]
    [DataRow("https://example.org/path?token=secret")]
    [DataRow("https://example.org/#anchor")]
    [DataRow("http://public.example.org/releases")]
    [DataRow("http://172.32.0.10/path")]
    [DataRow("http://8.8.8.8")]
    [DataRow("https://example.org\\news")]
    [DataRow("https://example.org/a\nb")]
    public void RejectsInvalidRoots(string input)
    {
        var error = Assert.ThrowsExactly<ArgumentException>(() => BakabaseUpdateSource.Normalize(input));
        Assert.IsFalse(error.Message.Contains(input, StringComparison.Ordinal));
    }

    [TestMethod]
    public void PersistsAcrossWorkspacesRespectsOperatorOverrideAndRestoresDefault()
    {
        var second = new BakabaseUpdateSource(true, _directory, () => _environment);
        Assert.AreEqual(BakabaseUpdateSource.DefaultBaseUrl, second.GetBaseUrl());
        using (_source.AcquireLease()) _source.Save("http://localhost:9999/updates");
        var saved = second.GetSnapshot();
        Assert.AreEqual("http://localhost:9999/updates/", saved.Url);

        _environment = " https://operator.example/bakabase ";
        Assert.AreEqual("https://operator.example/bakabase", second.GetBaseUrl());
        Assert.IsTrue(second.Describe().EnvironmentOverride);
        Assert.IsTrue(second.Describe().HasCustomSource);
        using (_source.AcquireLease())
            Assert.ThrowsExactly<InvalidOperationException>(() => _source.Save("https://other.example.org"));
        _environment = "https://operator:secret@operator.example/updates";
        Assert.AreEqual(new AppUpdateSourceView(true, true, true), second.Describe());
        _environment = null;
        using (_source.AcquireLease()) _source.Save(null);
        Assert.IsFalse(second.Describe().HasCustomSource);
        Assert.AreEqual(BakabaseUpdateSource.DefaultBaseUrl, second.GetBaseUrl());
        using (_source.AcquireLease()) _source.Save(saved.Url);
        Assert.AreNotEqual(saved, second.GetSnapshot());
        var headless = new BakabaseUpdateSource(false, _directory, () => null);
        Assert.IsFalse(headless.Describe().Supported);
        Assert.AreEqual(BakabaseUpdateSource.DefaultBaseUrl, headless.GetBaseUrl());
        Assert.ThrowsExactly<InvalidOperationException>(() => headless.Save(null));
    }

    [TestMethod]
    public async Task RetiresPendingRestartAndLateNotificationsWhenSourceChanges()
    {
        var sessions = new List<(IAppUpdateSource Source, AppUpdater Updater)>();
        var manager = new DesktopAppUpdater(_source, source =>
        {
            var updater = new AppUpdater(NullLogger<AppUpdater>.Instance, null!, source, null!);
            sessions.Add((source, updater));
            return updater;
        });
        var observed = new List<UpdaterStatus>();
        manager.OnStateChange += state => { observed.Add(state.Status); return Task.CompletedTask; };
        await manager.SetSource("http://nas/first");
        var first = sessions.Single();
        await first.Updater.UpdateState(s => s.Status = UpdaterStatus.PendingRestart);
        Assert.AreEqual(UpdaterStatus.PendingRestart, manager.State.Status);
        await manager.SetSource("http://nas/second");
        Assert.AreEqual(UpdaterStatus.Idle, manager.State.Status);
        Assert.AreEqual("http://nas/first/", first.Source.GetBaseUrl());
        Assert.AreEqual("http://nas/second/", sessions.Last().Source.GetBaseUrl());
        var count = observed.Count;
        await first.Updater.UpdateState(s => s.Status = UpdaterStatus.PendingRestart);
        Assert.AreEqual(count, observed.Count);
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => manager.PrepareUpdateRestart(null));
        using (_source.AcquireLease())
            await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => manager.SetSource(null));
    }

    [TestMethod]
    public void EqualFilenamesCannotReuseAPackageFromADifferentMirror()
    {
        var cache = new DesktopUpdatePackageCache(_directory);
        var first = new BakabaseUpdateSource.Snapshot("https://first.example/", Guid.Empty);
        var second = new BakabaseUpdateSource.Snapshot("http://nas/updates/", Guid.NewGuid());
        var package = Path.Combine(_directory, "Bakabase-2.4.0-full.nupkg");
        var other = Path.Combine(_directory, "sq.version");
        File.WriteAllText(other, "installed manifest");
        using (cache.Acquire())
        {
            var id = cache.Claim(first);
            Assert.IsTrue(cache.Owns(id));
            File.WriteAllText(package, "first mirror");
            cache.Claim(first);
            Assert.AreEqual("first mirror", File.ReadAllText(package));
            Assert.IsFalse(cache.Owns(id));
            cache.Claim(second);
            Assert.IsFalse(File.Exists(package));
            Assert.AreEqual("installed manifest", File.ReadAllText(other));
            Assert.ThrowsExactly<InvalidOperationException>(() => cache.Acquire());
        }
    }

    [TestMethod]
    public async Task OnlyADirectLocalOriginCanReadOrWriteTheFeed()
    {
        var manager = new DesktopAppUpdater(_source, source => new AppUpdater(NullLogger<AppUpdater>.Instance, null!, source, null!));
        var context = new DefaultHttpContext();
        context.Connection.RemoteIpAddress = IPAddress.Loopback;
        context.Connection.LocalPort = 9090;
        context.Request.Scheme = "http";
        context.Request.Host = new HostString("localhost", 9090);
        context.SetRemoteAccessContext(new RemoteAccessContext { IsLoopback = true, Mode = RemoteAccessMode.Unrestricted });
        var controller = new UpdaterController(manager, new TestGuiAdapter(), null!)
            { ControllerContext = new ControllerContext { HttpContext = context } };
        Assert.AreEqual(new AppUpdateSourceView(true, false, false), controller.GetAppUpdateSource().Value!.Data);
        var saved = (await controller.SetAppUpdateSource(new("http://nas/updates"))).Value!.Data!;
        Assert.AreEqual(new AppUpdateSourceView(true, true, false), saved);
        // Use the MVC formatter's naming contract independently of JsonConvert.DefaultSettings.
        var serializer = new JsonSerializer
        {
            ContractResolver = new DefaultContractResolver
                {NamingStrategy = new CamelCaseNamingStrategy {ProcessDictionaryKeys = false}}
        };
        CollectionAssert.AreEquivalent(new[] {"supported", "hasCustomSource", "environmentOverride"},
            JObject.FromObject(saved, serializer).Properties().Select(p => p.Name).ToArray());
        Assert.AreEqual(saved, controller.GetAppUpdateSource().Value!.Data);
        var cleared = (await controller.SetAppUpdateSource(new(null))).Value!.Data;
        Assert.AreEqual(new AppUpdateSourceView(true, false, false), cleared);
        const string invalidAddress = "http://external.example/private-feed";
        var invalid = await controller.SetAppUpdateSource(new(invalidAddress));
        Assert.AreEqual(400, ((ObjectResult)invalid.Result!).StatusCode);
        Assert.IsFalse(JObject.FromObject(((ObjectResult)invalid.Result).Value!, serializer)
            .ToString(Formatting.None).Contains(invalidAddress, StringComparison.Ordinal));

        context.Request.Headers.Authorization = "Bakabase-Device peer:1:nonce:signature";
        Assert.AreEqual(403, ((StatusCodeResult)controller.GetAppUpdateSource().Result!).StatusCode);
        Assert.AreEqual(403, ((StatusCodeResult)(await controller.SetAppUpdateSource(new("http://nas/"))).Result!).StatusCode);
        context.Request.Headers.Remove("Authorization");
        context.Request.Headers.Origin = "https://foreign.example";
        Assert.AreEqual(403, ((StatusCodeResult)controller.GetAppUpdateSource().Result!).StatusCode);
        context.Request.Headers.Remove("Origin");
        context.Connection.RemoteIpAddress = IPAddress.Parse("192.168.1.5");
        context.SetRemoteAccessContext(new RemoteAccessContext { IsLoopback = false, Mode = RemoteAccessMode.Unrestricted });
        var denied = await controller.SetAppUpdateSource(new("http://nas/"));
        Assert.AreEqual(403, ((StatusCodeResult)denied.Result!).StatusCode);
        Assert.IsFalse(manager.DescribeSource().HasCustomSource);
    }
}
