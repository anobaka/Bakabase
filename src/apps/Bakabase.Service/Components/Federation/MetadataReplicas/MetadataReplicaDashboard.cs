using System;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Models.View;

namespace Bakabase.Service.Components.Federation.MetadataReplicas;

public sealed partial class MetadataReplicaQuery
{
    /// <summary>Use one complete generation for the counts and the ranked libraries, even during a rebuild.</summary>
    public async Task<DashboardResourceOverviewViewModel> DashboardAsync(ReplicaIdentity owner,
        DateTime monday, DateTime now, CancellationToken ct)
    {
        await QuerySlots.WaitAsync(ct);
        try
        {
            await using var connection = await store.OpenAsync(owner, ct);
            using var transaction = connection.BeginTransaction(deferred: true);
            var status = await MetadataReplicaStore.RequireActiveAsync(connection, transaction, ct);
            var sync = await MetadataReplicaStore.ReadSyncStateAsync(connection, transaction, ct);
            if (sync.RefreshPending)
                throw new FederationAccessException("MetadataRefreshPending", 503, "The latest resource data is still syncing.");

            await using var command = connection.CreateCommand();
            command.Transaction = transaction;
            command.Parameters.AddWithValue("$g", status.ActiveGeneration!);
            command.Parameters.AddWithValue("$monday", monday.Ticks);
            command.Parameters.AddWithValue("$now", now.Ticks);
            command.CommandText = """
                SELECT COUNT(*), COUNT(CASE WHEN path <> '' THEN 1 END),
                    COUNT(CASE WHEN created BETWEEN $monday AND $now THEN 1 END),
                    (SELECT COUNT(*) FROM catalog WHERE generation=$g AND kind='collections'),
                    (SELECT COUNT(*) FROM catalog WHERE generation=$g AND kind='mediaLibraries')
                FROM resources WHERE generation=$g
                """;
            DashboardResourceOverviewViewModel overview;
            await using (var reader = await command.ExecuteReaderAsync(ct))
            {
                await reader.ReadAsync(ct);
                var total = reader.GetInt32(0);
                var withPath = reader.GetInt32(1);
                overview = new()
                {
                    TotalResourceCount = total, LocalResourceCount = withPath, PendingResourceCount = total - withPath,
                    ThisWeekAddedCount = reader.GetInt32(2), CollectionCount = reader.GetInt32(3),
                    MediaLibraryCount = reader.GetInt32(4)
                };
            }

            // Count the same memberships that back the library search filter. Cached resourceCount in the
            // catalog can be older than a resource delta. Joining the catalog also preserves empty libraries.
            command.CommandText = """
                WITH membership AS (
                    SELECT value_key, COUNT(DISTINCT resource_id) AS count
                    FROM postings
                    WHERE generation=$g AND pool=$pool AND property_id=$property AND value_key IS NOT NULL
                    GROUP BY value_key
                )
                SELECT CAST(c.key AS INTEGER) AS id, json_extract(c.json,'$.name'), COALESCE(m.count,0) AS resources
                FROM catalog AS c LEFT JOIN membership AS m ON m.value_key=c.key
                WHERE c.generation=$g AND c.kind='mediaLibraries'
                ORDER BY resources DESC, id LIMIT $limit
                """;
            command.Parameters.AddWithValue("$pool", (int)PropertyPool.Internal);
            command.Parameters.AddWithValue("$property", (int)InternalProperty.MediaLibraryV2Multi);
            command.Parameters.AddWithValue("$limit", DashboardResourceOverviewViewModel.MediaLibraryLimit);
            await using var libraries = await command.ExecuteReaderAsync(ct);
            while (await libraries.ReadAsync(ct))
                overview.MediaLibraries.Add(new()
                {
                    Id = libraries.GetInt32(0), Name = libraries.IsDBNull(1) ? "" : libraries.GetString(1),
                    ResourceCount = libraries.GetInt32(2)
                });
            return overview;
        }
        finally { QuerySlots.Release(); }
    }
}
