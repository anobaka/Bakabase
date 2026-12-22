using System.Net;
using System.Reflection;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Federation.Security;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Remoting.Components.Connection;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Controllers;
using Bakabase.TestKit.Utils;
using Bakabase.Tests.RemoteAccess.Service;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json.Linq;

namespace Bakabase.Tests.Federation;

[TestClass]
public sealed class ManagedPathMarkTests
{
    private const string Epoch = "library-one";

    [TestMethod]
    public async Task Only_read_operations_with_owner_local_keys_are_forwarded()
    {
        var api = DispatchProxy.Create<IManagedServerService, ManagedLibraryTests.ManagementWire>();
        var wire = (ManagedLibraryTests.ManagementWire)(object)api;
        var manager = new ManagedLibraryService(api, new ManagedLibraryTests.Identity());
        var page = new ManagedLibraryRequest(Epoch, "pathMarks",
            Query: new() {["afterId"] = ["8"], ["limit"] = ["15"]});
        var status = new ManagedLibraryRequest(Epoch, "pathMarkStatus", Id: 42);
        foreach (var invalid in new[]
                 {
                     page with {Query = new() {["limit"] = ["101"]}}, page with {Id = 1},
                     page with {Query = new() {["afterId"] = ["-1"]}}, status with {Id = null},
                     status with {Body = new JObject()}, status with {Ids = [1]},
                     status with {Query = new() {["path"] = ["/other"]}}, status with {Operation = "deletePathMark"}
                 })
            await Assert.ThrowsExactlyAsync<FederationAccessException>(() => manager.ExecuteAsync("source-a", invalid, default));
        Assert.IsTrue(wire.Calls.IsEmpty);
        await manager.ExecuteAsync("source-a", page, default);
        await manager.ExecuteAsync("source-a", status, default);
        Assert.IsTrue(wire.Calls.All(c => c.ServerId == "source-a" && c.Method == HttpMethod.Get && c.Json == null));
        Assert.AreEqual("/management/library/path-marks?afterId=8&limit=15&managedLibraryEpoch=library-one",
            wire.Calls.ElementAt(1).Path);
        Assert.AreEqual("/management/library/path-marks/42/status?managedLibraryEpoch=library-one", wire.Calls.Last().Path);
        wire.WriteResponse = new(404, "application/json", "{}");
        var upgrade = await Assert.ThrowsExactlyAsync<FederationAccessException>(() => manager.ExecuteAsync("source-a", page, default));
        Assert.AreEqual("ManagementUpdateRequired", upgrade.ErrorCode);
        wire.Failure = "epoch";
        var changed = await Assert.ThrowsExactlyAsync<FederationAccessException>(() => manager.ExecuteAsync("source-a", status, default));
        Assert.AreEqual("LibraryEpochChanged", changed.ErrorCode);
        Assert.AreEqual("/management/library/info", wire.Calls.Last().Path);
    }

    [TestMethod]
    public async Task Owner_validates_pairing_and_epoch_and_checks_only_saved_paths_on_demand()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider();
        await using var lifetime = (IAsyncDisposable)provider;
        using var scope = provider.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
        var storage = new Storage();
        await using var host = await ServiceGateHost.StartAsync([typeof(ManagedPathMarkController)], services =>
        {
            services.AddSingleton<INodeIdentityProvider>(new ManagedLibraryTests.Identity());
            services.Configure<MvcOptions>(o => o.Filters.Add<ManagedLibraryEpochFilter>());
            services.AddSingleton(db);
            services.AddSingleton(scope.ServiceProvider.GetRequiredService<IPathMarkService>());
            services.AddSingleton<IUserStoragePolicy>(storage);
        });
        host.Remote.Mode = RemoteAccessMode.Unrestricted;
        var missing = Path.Combine(host.Root, "missing");
        db.MediaLibrariesV2.Add(new() {Id = 91, Name = "Source library", Paths = "[]"});
        db.PathMarks.AddRange(
            new() {Id = 1, Path = host.Root, Type = PathMarkType.Resource, ConfigJson = """{"matchMode":1,"layer":1}"""},
            new() {Id = 2, Path = missing, Type = PathMarkType.Property, IsDeleted = true, ConfigJson = "{}"},
            new() {Id = 3, Path = missing, Type = PathMarkType.Resource, SyncStatus = PathMarkSyncStatus.PendingDelete, ConfigJson = "{}"},
            new() {Id = 4, Path = missing, Type = PathMarkType.MediaLibrary, SyncStatus = PathMarkSyncStatus.Failed,
                SyncError = "Unavailable", ConfigJson = """{"mediaLibraryIds":[91]}"""});
        await db.SaveChangesAsync();
        var devices = host.Services.GetRequiredService<IRemoteDeviceService>();
        var code = await devices.IssuePairingCodeAsync();
        var credentials = (await devices.PairWithCodeAsync(code.Code, "Manager", RemoteDevicePlatform.Windows)).Credentials!;
        var key = RemoteRequestSignature.FromBase64Url(credentials.Key);
        async Task<JObject> Read(string suffix, HttpStatusCode expected = HttpStatusCode.OK, bool sign = true)
        {
            using var request = host.Request(HttpMethod.Get, ManagedLibraryOperations.PathMarksPath + suffix);
            if (sign)
                await UpstreamRequestSigner.SignAsync(request, credentials.DeviceId, key, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            using var response = await host.SendAsync(request);
            var json = await response.Content.ReadAsStringAsync();
            Assert.AreEqual(expected, response.StatusCode, json);
            return JObject.Parse(json);
        }

        const string epoch = "?managedLibraryEpoch=" + Epoch;
        await Read(epoch, HttpStatusCode.Forbidden, sign: false);
        await Read("/1/status" + epoch, HttpStatusCode.Forbidden, sign: false);
        await Read("?managedLibraryEpoch=changed", HttpStatusCode.Conflict);
        await Read(epoch + "&limit=101", HttpStatusCode.BadRequest);
        var first = (await Read(epoch + "&limit=1"))["data"]!;
        Assert.AreEqual(Epoch, first["libraryEpoch"]!.Value<string>());
        Assert.AreEqual(1, first["nextAfterId"]!.Value<int>());
        Assert.AreEqual(host.Root, first["marks"]!.Single()["path"]!.Value<string>());
        var last = (await Read(epoch + "&afterId=1"))["data"]!;
        Assert.IsNull(last["nextAfterId"]?.Value<int?>());
        var library = last["marks"]!.Single();
        Assert.AreEqual(4, library["id"]!.Value<int>());
        Assert.AreEqual("Source library", library["mediaLibraries"]!.Single()["name"]!.Value<string>());
        Assert.AreEqual("Unavailable", library["syncError"]!.Value<string>());
        await Read("/2/status" + epoch, HttpStatusCode.Conflict);
        await Read("/3/status" + epoch, HttpStatusCode.Conflict);
        Assert.AreEqual(0, storage.Probes.Count);
        Assert.IsTrue((await Read("/1/status" + epoch))["data"]!["exists"]!.Value<bool>());
        Assert.IsFalse((await Read("/4/status" + epoch))["data"]!["exists"]!.Value<bool>());
        storage.Allowed = false;
        Assert.IsNull((await Read("/1/status" + epoch))["data"]!["exists"]?.Value<bool?>());
        CollectionAssert.AreEqual(new[] {host.Root, missing, host.Root}, storage.Probes);
        Assert.AreEqual(4, await db.PathMarks.CountAsync());
    }

    private sealed class Storage : IUserStoragePolicy
    {
        public bool IsRestricted => true;
        public List<string> Probes { get; } = [];
        public bool Allowed { get; set; } = true;
        public bool IsPathAllowed(string path, UserStoragePurpose purpose = UserStoragePurpose.UserFiles)
        {
            Probes.Add(path);
            return Allowed;
        }
        public IReadOnlyList<UserStorageRoot> GetRoots(UserStoragePurpose purpose = UserStoragePurpose.UserFiles) =>
            throw new NotSupportedException();
        public void EnsurePathAllowed(string path, UserStoragePurpose purpose = UserStoragePurpose.UserFiles) =>
            throw new NotSupportedException();
        public void EnsureTreeMutationAllowed(string path) => throw new NotSupportedException();
    }
}
