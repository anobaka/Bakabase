using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Federation.Security;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using Bakabase.Service.Components.Federation.MetadataReplicas;

namespace Bakabase.Service.Components.Federation;

/// <summary>
/// Declared management capabilities of a peer node. Older peers omit this field and are treated as
/// full-featured desktop/server hosts; mobile peers advertise a lightweight subset so management UIs
/// hide unsupported desktop-only controls (enhancers, bulk modification, workflows, subscriptions, transcoding).
/// </summary>
public sealed record ManagedLibraryCapabilities(
    bool SupportsEnhancer = true,
    bool SupportsBulkModification = true,
    bool SupportsWorkflow = true,
    bool SupportsSubscription = true,
    bool SupportsPathMarkConfig = true,
    bool SupportsTranscode = true,
    bool SupportsSummaryEdits = true,
    bool SupportsMediaManifest = true)
{
    public static ManagedLibraryCapabilities Full { get; } = new();

    public static ManagedLibraryCapabilities MobileDefault { get; } = new(
        SupportsEnhancer: false,
        SupportsBulkModification: false,
        SupportsWorkflow: false,
        SupportsSubscription: false,
        SupportsPathMarkConfig: false,
        SupportsTranscode: false,
        SupportsSummaryEdits: false,
        SupportsMediaManifest: true);

    public static ManagedLibraryCapabilities ForKind(ServerKind? kind) =>
        kind == ServerKind.Mobile ? MobileDefault : Full;
}

public sealed record ManagedLibraryInfo(string ServerId, string Name, string LibraryEpoch, int ContractVersion = 1,
    string? SummaryEditorVersion = null, ServerKind? Kind = null, ManagedLibraryCapabilities? Capabilities = null);
public sealed record ManagedLibrarySource(string ServerId, string? Name, string? LibraryEpoch, bool IsLocal,
    bool Available, string? ErrorCode = null, string? Error = null, int ContractVersion = 1,
    ManagedMetadataStatus? Metadata = null, ServerKind? Kind = null, ManagedLibraryCapabilities? Capabilities = null);
public sealed record ManagedLibrarySources(IReadOnlyList<ManagedLibrarySource> Sources);

/// <summary>Every local metadata read and live mutation remains bound to its owner and library incarnation.</summary>
public sealed class ManagedLibraryService(IManagedServerService managed, INodeIdentityProvider identity,
    MetadataReplicaCoordinator? replicas = null, ManagedMetadataReader? metadataReader = null,
    IServerSelfDescription? selfDescription = null)
{
    public async Task<ManagedLibraryInfo> InfoAsync(CancellationToken ct)
    {
        var self = await identity.GetAsync(ct);
        var kind = selfDescription?.Kind;
        return new ManagedLibraryInfo(self.NodeId, self.Name, self.LibraryEpoch,
            Kind: kind, Capabilities: ManagedLibraryCapabilities.ForKind(kind));
    }

    public async Task<ManagedLibrarySources> SourcesAsync(CancellationToken ct)
    {
        var self = await InfoAsync(ct);
        var connections = await managed.GetAsync(false, ct);
        if (replicas != null)
        {
            var statuses = (await replicas.StatusAsync(ct)).ToDictionary(s => s.Identity.ServerId);
            return new ManagedLibrarySources(new[] {new ManagedLibrarySource(self.ServerId, self.Name,
                self.LibraryEpoch, true, true, Kind: self.Kind, Capabilities: self.Capabilities)}.Concat(connections.Servers.Select(server =>
            {
                statuses.TryGetValue(server.ServerId, out var status);
                var available = status?.Denied != true && status?.Sync.IsOffline != true &&
                    server.State is not (ManagedServerState.Offline or ManagedServerState.Revoked or ManagedServerState.WrongServer);
                return new ManagedLibrarySource(server.ServerId, status?.Name ?? server.Name,
                    status?.Identity.LibraryEpoch, false, available, status?.Sync.ErrorCode, status?.Sync.Error,
                    Metadata: status, Kind: server.Kind, Capabilities: ManagedLibraryCapabilities.ForKind(server.Kind));
            })).ToArray());
        }
        using var limit = new SemaphoreSlim(4);
        var remote = await Task.WhenAll(connections.Servers.Select(async server =>
        {
            await limit.WaitAsync(ct);
            try
            {
                var info = await RemoteInfoAsync(server.ServerId, ct);
                var kind = info.Kind ?? server.Kind;
                return new ManagedLibrarySource(info.ServerId, info.Name, info.LibraryEpoch, false, true,
                    Kind: kind, Capabilities: info.Capabilities ?? ManagedLibraryCapabilities.ForKind(kind));
            }
            catch (FederationAccessException ex)
            {
                return new ManagedLibrarySource(server.ServerId, server.Name, null, false, false, ex.ErrorCode, ex.Message,
                    Kind: server.Kind, Capabilities: ManagedLibraryCapabilities.ForKind(server.Kind));
            }
            finally { limit.Release(); }
        }));
        return new ManagedLibrarySources(new[] {new ManagedLibrarySource(self.ServerId, self.Name,
            self.LibraryEpoch, true, true, Kind: self.Kind, Capabilities: self.Capabilities)}.Concat(remote).ToArray());
    }

    public async Task<ManagedServerResponse> ExecuteAsync(string serverId, ManagedLibraryRequest request, CancellationToken ct)
    {
        // Validate the named operation before any network request. There is no retry of a write:
        // a lost response does not establish whether the owner applied it.
        if (MetadataReplicaSummaries.Supports(request.Operation))
        {
            if (metadataReader != null && await metadataReader.TryReadAsync(serverId, request, ct) is { } summary)
                return summary;
            throw new FederationAccessException("MetadataSummaryUnsupported", 409, "This host does not support synchronized summaries.");
        }
        if (request.Operation == "summaryEditCapability")
        {
            ManagedSummaryEdits.Validate(request);
            var owner = await RequireSourceAsync(serverId, request.LibraryEpoch, ct);
            var canEdit = owner.SummaryEditorVersion == ManagedSummaryEdits.ServerVersion &&
                (replicas == null || await replicas.CanEditSummariesAsync(serverId, request.LibraryEpoch, ct));
            return new ManagedServerResponse(200, "application/json", JsonConvert.SerializeObject(new {code = 0, data = new {canEdit}}));
        }
        var operation = ManagedLibraryOperations.Build(request);
        if (metadataReader != null && await metadataReader.TryReadAsync(serverId, request, ct) is { } cached)
            return cached;
        var source = await RequireSourceAsync(serverId, request.LibraryEpoch, ct);
        if (ManagedSummaryEdits.IsEdit(request.Operation) && source.SummaryEditorVersion != ManagedSummaryEdits.ServerVersion)
            throw new FederationAccessException("ManagedSummaryVersionMismatch", 409,
                "Editing requires an online paired source running the same server version.");
        // Operational cache maintenance never modifies user metadata; exempt it from the
        // blocking metadata refresh barrier so bulk cache cleanup cannot cause 503 reads.
        var mutation = operation.Method != HttpMethod.Get && operation.Method != HttpMethod.Head &&
            request.Operation is not ("previewCustomPropertyTypeConversion" or "previewCollectionRule" or "findDataCardByIdentity" or
                "resourceSearch" or "resourceMappings" or "propertyValueResourceCounts" or
                "deleteResourceCacheByMediaLibrary" or "deleteUnassociatedResourceCache" or "deleteAllResourceCache" or
                "rebuildResourceCache" or "clearTemporaryCache" or "clearExpiredAiCache");
        await using var write = replicas != null && mutation
            ? await replicas.BeginWriteAsync(serverId, request.LibraryEpoch, ct, ManagedSummaryEdits.IsEdit(request.Operation)) : null;
        var response = await SendAsync(serverId, operation.Method, operation.Path, operation.Json, ct);
        if (request.Operation is "pathMarks" or "pathMarkStatus" &&
            (response.StatusCode == 404 || response.StatusCode == 200 && response.ContentType != "application/json"))
            throw new FederationAccessException("ManagementUpdateRequired", 409,
                "Update the managed device to view its saved rules.");
        if (request.Operation is "deleteAllResourceCache" or "rebuildResourceCache" or "clearTemporaryCache" or "clearExpiredAiCache" &&
            (response.StatusCode == 404 || response.StatusCode == 200 && response.ContentType != "application/json"))
            throw new FederationAccessException("ManagementUpdateRequired", 409,
                "Update the managed device to use this cache action.");
        if (write != null && response.StatusCode is >= 200 and < 300)
        {
            // Preserve the owner's outcome. Only the next metadata read retries synchronization,
            // never the mutation; even an unknown outcome keeps the durable freshness barrier.
            try
            {
                if (JToken.Parse(response.Body) is JObject body && (body["code"] == null || body["code"]!.ToString(Formatting.None) == "0"))
                {
                    body["metadataPending"] = true;
                    response = response with {Body = body.ToString(Formatting.None)};
                }
            }
            catch (JsonException) { }
        }
        return response;
    }

    public async Task<ManagedLibraryInfo> RequireSourceAsync(string serverId, string libraryEpoch, CancellationToken ct)
    {
        if (!NodeRequestSignature.IsIdentifier(serverId)) throw new FederationAccessException("InvalidServer", 400, "A source device identity is required.");
        if (!NodeRequestSignature.IsIdentifier(libraryEpoch)) throw new FederationAccessException("LibraryEpochChanged", 409, "A source library identity is required.");
        var self = await identity.GetAsync(ct);
        if (self.NodeId == serverId) throw new FederationAccessException("LocalSource", 400,
            "Use the ordinary local library API for this device.");
        var info = await RemoteInfoAsync(serverId, ct);
        if (info.LibraryEpoch != libraryEpoch) throw new FederationAccessException("LibraryEpochChanged", 409,
            "This device's library was replaced. Refresh its resources before making changes.");
        return info;
    }

    internal async Task<ManagedLibraryInfo> RemoteInfoAsync(string serverId, CancellationToken ct)
    {
        var response = await SendAsync(serverId, HttpMethod.Get, "/management/library/info", null, ct);
        if (response.StatusCode == 404) throw new FederationAccessException("ManagementUpdateRequired", 409,
            "Update this device to use unified library management.");
        if (response.StatusCode is < 200 or >= 300) throw new FederationAccessException("ManagedSourceUnavailable", 503,
            "This device did not allow library access. Check its connection and pairing.");
        ManagedLibraryInfo? info;
        try { info = JsonConvert.DeserializeObject<ManagedLibraryInfo>(response.Body); }
        catch (JsonException) { info = null; }
        if (info?.ContractVersion != 1 || !NodeRequestSignature.IsIdentifier(info.LibraryEpoch))
            throw new FederationAccessException("ManagementUpdateRequired", 409, "The device's management contract is not compatible.");
        if (info.ServerId != serverId) throw new FederationAccessException("ManagedSourceChanged", 409,
            "A different device answered at this address. Check the connection before continuing.");
        return info;
    }

    private async Task<ManagedServerResponse> SendAsync(string serverId, HttpMethod method, string path, string? json,
        CancellationToken ct)
    {
        try { return await managed.SendAsync(serverId, method, path, json, ct); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        { throw new FederationAccessException("ManagedSourceUnavailable", 504, "The device did not answer in time. Refresh before retrying a change."); }
        catch (Exception ex) when (ex is HttpRequestException or InvalidOperationException or NotSupportedException or System.IO.IOException)
        { throw new FederationAccessException("ManagedSourceUnavailable", 503, "The device is unavailable or its management connection changed. Refresh before retrying a change."); }
    }
}
