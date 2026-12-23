using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Modules.RemoteAccess.Components.Discovery;
using Bakabase.Service.Components;
using Bakabase.Service.Components.Federation;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Newtonsoft.Json;

namespace Bakabase.Tests;

[TestClass]
public class MobilePhase3CapabilitiesTests
{
    private sealed class FakeNodeIdentity(string nodeId, string name, string epoch) : INodeIdentityProvider
    {
        public Task<NodeIdentity> GetAsync(CancellationToken ct = default) =>
            Task.FromResult(new NodeIdentity(nodeId, epoch, name));
    }

    private sealed class FakeSelfDescription(ServerKind? kind, RemoteDevicePlatform? platform = null) : IServerSelfDescription
    {
        public ServerKind? Kind => kind;
        public RemoteDevicePlatform? Platform => platform;
    }

    private sealed class FakeManagedServerService(IReadOnlyList<ManagedServerView> servers,
        Func<string, HttpMethod, string, string?, ManagedServerResponse>? responder = null) : IManagedServerService
    {
        public Task<ManagedServersView> GetAsync(bool probe, CancellationToken ct = default) =>
            Task.FromResult(new ManagedServersView(true, servers, [], true));

        public Task<ManagedServerResponse> SendAsync(string serverId, HttpMethod method, string pathAndQuery, string? json,
            CancellationToken ct = default) =>
            Task.FromResult(responder != null
                ? responder(serverId, method, pathAndQuery, json)
                : new ManagedServerResponse(200, "application/json", "{}"));

        public Task<ManagedServerProbeView> ProbeAsync(string address, CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<ManagedServerDiscoveryView> DiscoverAsync(CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<ManagedServerPairingView> PairAsync(string address, string? code, CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<bool> CancelRequestAsync(string requestId, CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<bool> ForgetAsync(string serverId, CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<int> ForgetAllLocallyAsync(CancellationToken ct = default) =>
            throw new NotImplementedException();

        public Task<bool> SetPathMappingsAsync(string serverId, IReadOnlyList<ManagedServerPathMapping> mappings,
            CancellationToken ct = default, IReadOnlyList<ManagedServerPathMapping>? expectedMappings = null) =>
            throw new NotImplementedException();

        public Task<ManagedServerOpenView?> OpenAsync(string serverId, string? path, CancellationToken ct = default) =>
            throw new NotImplementedException();
    }

    [TestMethod]
    public void ServerKind_mobile_roundtrips_through_words_known_discovery_and_dart_constants()
    {
        Assert.AreEqual(3, (int)ServerKind.Mobile);
        Assert.AreEqual("mobile", ServerSelfDescriptionWords.Of(ServerKind.Mobile));
        Assert.AreEqual(ServerKind.Mobile, ServerSelfDescriptionWords.KindOf("mobile"));
        Assert.AreEqual(ServerKind.Mobile, ServerSelfDescriptionWords.KindOf("MOBILE"));
        Assert.AreEqual(ServerKind.Mobile, ServerSelfDescriptionWords.Known(ServerKind.Mobile));

        var descriptor = new RemoteAccessServerDescriptor(
            "phone-1", "Pixel 9", 34568, "2.0.0", 1, ServerKind.Mobile, RemoteDevicePlatform.Android);
        var datagram = DiscoveryProtocol.BuildProbeResponse(descriptor);
        var parsedProbe = DiscoveryProtocol.TryParseProbeResponse(datagram);
        Assert.IsNotNull(parsedProbe);
        Assert.AreEqual(ServerKind.Mobile, parsedProbe.Kind);
        Assert.AreEqual(RemoteDevicePlatform.Android, parsedProbe.Platform);

        var txt = DiscoveryProtocol.BuildTxtEntries(descriptor);
        var parsedTxt = DiscoveryProtocol.TryParseTxtEntries(txt);
        Assert.IsNotNull(parsedTxt);
        Assert.AreEqual(ServerKind.Mobile, parsedTxt.Kind);
        Assert.AreEqual(RemoteDevicePlatform.Android, parsedTxt.Platform);

        var dart = BakabaseDartConstantsGenerator.Generate();
        StringAssert.Contains(dart, "static const int mobile = 3;");
    }

    [TestMethod]
    public async Task ManagedLibraryService_reports_mobile_capabilities_for_mobile_peer_and_full_for_desktop()
    {
        var mobilePeer = new ManagedServerView(
            ServerId: "mobile-peer-1",
            Name: "My Pixel",
            Address: "http://192.168.1.50:34568",
            PairedAt: DateTime.UtcNow,
            LastConnectedAt: DateTime.UtcNow,
            PathMappings: [],
            State: ManagedServerState.Online,
            Mode: RemoteAccessMode.Enabled,
            AppVersion: "2.0.0",
            AnsweredBy: null,
            Kind: ServerKind.Mobile,
            Platform: RemoteDevicePlatform.Android);

        var managed = new FakeManagedServerService(
            [mobilePeer],
            responder: (serverId, method, path, _) =>
            {
                if (path == "/management/library/info")
                {
                    var info = new ManagedLibraryInfo(
                        serverId,
                        "My Pixel",
                        "mobile-epoch-1",
                        ContractVersion: 1,
                        Kind: ServerKind.Mobile,
                        Capabilities: ManagedLibraryCapabilities.MobileDefault);
                    return new ManagedServerResponse(200, "application/json", JsonConvert.SerializeObject(info));
                }
                return new ManagedServerResponse(404, "application/json", "{}");
            });

        var svc = new ManagedLibraryService(
            managed,
            new FakeNodeIdentity("pc-host", "Home PC", "pc-epoch-1"),
            selfDescription: new FakeSelfDescription(ServerKind.Desktop, RemoteDevicePlatform.MacOS));

        var selfInfo = await svc.InfoAsync(CancellationToken.None);
        Assert.AreEqual(ServerKind.Desktop, selfInfo.Kind);
        Assert.IsTrue(selfInfo.Capabilities!.SupportsEnhancer);
        Assert.IsTrue(selfInfo.Capabilities!.SupportsBulkModification);
        Assert.IsTrue(selfInfo.Capabilities!.SupportsTranscode);

        var sources = await svc.SourcesAsync(CancellationToken.None);
        Assert.AreEqual(2, sources.Sources.Count);
        var local = sources.Sources[0];
        var remote = sources.Sources[1];

        Assert.IsTrue(local.IsLocal);
        Assert.AreEqual(ServerKind.Desktop, local.Kind);
        Assert.IsTrue(local.Capabilities!.SupportsBulkModification);

        Assert.IsFalse(remote.IsLocal);
        Assert.AreEqual("mobile-peer-1", remote.ServerId);
        Assert.AreEqual(ServerKind.Mobile, remote.Kind);
        Assert.IsNotNull(remote.Capabilities);
        Assert.IsFalse(remote.Capabilities.SupportsEnhancer);
        Assert.IsFalse(remote.Capabilities.SupportsBulkModification);
        Assert.IsFalse(remote.Capabilities.SupportsWorkflow);
        Assert.IsFalse(remote.Capabilities.SupportsSubscription);
        Assert.IsFalse(remote.Capabilities.SupportsTranscode);
        Assert.IsTrue(remote.Capabilities.SupportsMediaManifest);
    }
}
