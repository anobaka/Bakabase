using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Components.Federation.MetadataReplicas;
using Bakabase.Service.Models.View;
using Microsoft.Data.Sqlite;

namespace Bakabase.Service.Services;

public sealed class DashboardManagedSources(ManagedLibraryService management, MetadataReplicaCoordinator coordinator,
    MetadataReplicaQuery replicas)
{
    public async Task<List<DashboardSourceOverviewViewModel>> GetAsync(DashboardResourceOverviewViewModel local,
        DateTime monday, DateTime now, CancellationToken ct)
    {
        var result = new List<DashboardSourceOverviewViewModel>();
        foreach (var source in (await management.SourcesAsync(ct)).Sources)
        {
            if (source.IsLocal)
            {
                result.Add(new(source, local));
                continue;
            }
            if (source.Metadata?.Denied == true) continue;
            if (source.Metadata?.Data.ActiveGeneration == null || string.IsNullOrEmpty(source.LibraryEpoch))
            {
                result.Add(new(source, null));
                continue;
            }
            try
            {
                // Re-check the actual pairing and epoch. Offline connections may still read a complete copy.
                var owner = await coordinator.RequireAsync(source.ServerId, source.LibraryEpoch, ct);
                var overview = await replicas.DashboardAsync(owner, monday, now, ct);
                result.Add(new(source, overview));
            }
            catch (FederationAccessException ex) when (ex.ErrorCode is "ManagedSourceDenied" or "LibraryEpochChanged")
            {
                // The pairing or identity changed after discovery. Discard every part of that owner's summary.
            }
            catch (FederationAccessException ex)
            {
                result.Add(new(source with {ErrorCode = ex.ErrorCode, Error = ex.Message}, null));
            }
            catch (ReplicaNotReadyException)
            {
                result.Add(new(source with {ErrorCode = "MetadataSyncPending"}, null));
            }
            catch (Exception ex) when (ex is SqliteException or IOException or UnauthorizedAccessException)
            {
                result.Add(new(source with {ErrorCode = "MetadataReadFailed"}, null));
            }
        }
        return result;
    }
}
