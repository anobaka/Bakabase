using System.Net;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business;
using Bakabase.InsideWorld.Business.Components.CollectionMemo;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Remoting.Components.Connection;
using Bakabase.Service.Components.Acquisition.Planning;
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
public sealed class ManagedSummaryEditorTests
{
    [TestMethod]
    public async Task Owner_requires_explicit_pairing_backend_proof_current_version_epoch_and_original_memo()
    {
        var provider = await TestServiceBuilder.BuildServiceProvider();
        try
        {
            using var scope = provider.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<BakabaseDbContext>();
            db.CollectionMemoTargets.Add(new() {Id = 39, Name = "Before", NormalizedName = "BEFORE"});
            await db.SaveChangesAsync();
            await using var host = await ServiceGateHost.StartAsync([typeof(ManagedSummaryEditorController)], services =>
            {
                services.AddSingleton<INodeIdentityProvider>(new ManagedLibraryTests.Identity());
                services.Configure<MvcOptions>(o => o.Filters.Add<ManagedLibraryEpochFilter>());
                services.AddSingleton(new CollectionMemoService(db));
                services.AddSingleton(new AcquisitionPlanService(db, [], null!, null!, null!, null!));
            });
            host.Remote.Mode = RemoteAccessMode.Unrestricted;
            var devices = host.Services.GetRequiredService<IRemoteDeviceService>();
            var code = await devices.IssuePairingCodeAsync();
            var credentials = (await devices.PairWithCodeAsync(code.Code, "Manager", RemoteDevicePlatform.Windows)).Credentials!;
            var key = RemoteRequestSignature.FromBase64Url(credentials.Key);
            async Task<(HttpStatusCode Status, JObject Body)> Rename(bool sign, bool proof, bool loopback = false,
                string? version = null, string epoch = "library-one")
            {
                var url = ManagedSummaryEdits.OwnerPath + "/memos/39/name?managedLibraryEpoch=" + epoch +
                    "&managedEditorVersion=" + Uri.EscapeDataString(version ?? ManagedSummaryEdits.ServerVersion);
                using var request = host.Request(HttpMethod.Put, url, json: """{"expectedName":"Before","name":"After"}""");
                if (!loopback) request.Headers.Add(ServiceGateHost.RemoteIpHeader, "192.168.1.5");
                if (sign)
                {
                    await UpstreamRequestSigner.SignAsync(request, credentials.DeviceId, key, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
                    if (proof) request.Headers.Add(ManagedSummaryEditProof.Header,
                        ManagedSummaryEditProof.Create(key, request.Headers.Authorization!.ToString()));
                }
                using var response = await host.SendAsync(request);
                return (response.StatusCode, JObject.Parse(await response.Content.ReadAsStringAsync()));
            }

            Assert.AreEqual(HttpStatusCode.Forbidden, (await Rename(false, false)).Status);
            Assert.AreEqual(HttpStatusCode.Forbidden, (await Rename(false, false, loopback: true)).Status);
            Assert.AreEqual(HttpStatusCode.Forbidden, (await Rename(true, false)).Status);
            Assert.AreEqual("ManagedSummaryVersionMismatch", (string?)(await Rename(true, true, version: "older")).Body["code"]);
            Assert.AreEqual("LibraryEpochChanged", (string?)(await Rename(true, true, epoch: "replaced")).Body["code"]);
            Assert.AreEqual("Before", (await db.CollectionMemoTargets.AsNoTracking().SingleAsync(x => x.Id == 39)).Name);
            Assert.AreEqual(HttpStatusCode.OK, (await Rename(true, true, loopback: true)).Status);
            Assert.AreEqual("After", (await db.CollectionMemoTargets.AsNoTracking().SingleAsync(x => x.Id == 39)).Name);
            var conflict = await Rename(true, true);
            Assert.AreEqual(HttpStatusCode.Conflict, conflict.Status);
            Assert.AreEqual("ManagedSummaryChanged", (string?)conflict.Body["code"]);
        }
        finally { if (provider is IAsyncDisposable owned) await owned.DisposeAsync(); }
    }
}
