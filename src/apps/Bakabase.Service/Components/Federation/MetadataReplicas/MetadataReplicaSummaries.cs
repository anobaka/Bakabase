using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.Federation.Security;
using Microsoft.Data.Sqlite;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Bakabase.Service.Components.Federation.MetadataReplicas;

/// <summary>Paged task and memo views from one complete owner snapshot. No live owner endpoints are called.</summary>
internal static class MetadataReplicaSummaries
{
    internal static bool Supports(string operation) => operation is "acquisitionTaskSummaries" or "collectionMemoSummaries";

    internal static async Task<object> ReadAsync(MetadataReplicaStore store, ReplicaIdentity owner,
        ManagedLibraryRequest request, CancellationToken ct)
    {
        if (request.Id != null || request.Ids != null || request.Body != null ||
            request.Query?.Keys.Any(k => k is not ("pageIndex" or "pageSize")) == true)
            throw InvalidPage();
        int Number(string key, int fallback, int maximum)
        {
            if (request.Query == null || !request.Query.TryGetValue(key, out var values)) return fallback;
            return values is {Length: 1} && int.TryParse(values[0], NumberStyles.None, CultureInfo.InvariantCulture, out var n)
                && n >= 1 && n <= maximum ? n : throw InvalidPage();
        }
        var pageIndex = Number("pageIndex", 1, int.MaxValue);
        var pageSize = Number("pageSize", 25, ManagedLibraryOperations.MaximumPageSize);
        var memos = request.Operation == "collectionMemoSummaries";
        var kind = memos ? MetadataSummaryProjection.Targets : MetadataSummaryProjection.Tasks;
        await using var connection = await store.OpenAsync(owner, ct);
        using var tx = connection.BeginTransaction(deferred: true);
        var state = await MetadataReplicaStore.RequireActiveAsync(connection, tx, ct);
        var generation = state.ActiveGeneration!;
        var snapshot = FormattableString.Invariant($"{generation}/{state.ActiveSequence}/{state.Checkpoint?.CatalogRevision}");
        SqliteCommand Command(string sql)
        {
            var command = connection.CreateCommand();
            command.Transaction = tx;
            command.CommandText = sql;
            command.Parameters.AddWithValue("$generation", generation);
            return command;
        }

        using (var capability = Command("SELECT 1 FROM catalog WHERE generation=$generation AND kind='summaryCapabilities' AND key='v1'"))
            if (await capability.ExecuteScalarAsync(ct) == null)
                throw new FederationAccessException("MetadataSummaryUnsupported", 409,
                    "Update the source device and finish metadata synchronization to view this information.");

        using var count = Command("SELECT count(*) FROM catalog WHERE generation=$generation AND kind=$kind");
        count.Parameters.AddWithValue("$kind", kind);
        var totalCount = (long)(await count.ExecuteScalarAsync(ct))!;
        // Older tasks took their name from a library resource. Look up that owner's current
        // replica row, so subsequent resource renames also work without re-exporting the task.
        using var page = Command(memos ? """
            SELECT json FROM catalog WHERE generation=$generation AND kind=$kind
            ORDER BY json_extract(json,'$.name') COLLATE NOCASE,key LIMIT $size OFFSET $offset
            """ : """
            SELECT c.json, CASE WHEN nullif(trim(json_extract(c.json,'$.title')),'') IS NULL THEN
                (SELECT json_extract(r.json,'$.displayName') FROM resources r
                 WHERE r.generation=c.generation AND r.id=json_extract(c.json,'$.resourceId')) END
            FROM catalog c WHERE generation=$generation AND kind=$kind ORDER BY key DESC LIMIT $size OFFSET $offset
            """);
        page.Parameters.AddWithValue("$kind", kind);
        page.Parameters.AddWithValue("$size", pageSize);
        page.Parameters.AddWithValue("$offset", (long)(pageIndex - 1) * pageSize);
        var remaining = MetadataReplicaStore.MaxBatchBytes;
        JObject Parse(string json)
        {
            remaining -= Encoding.UTF8.GetByteCount(json);
            if (remaining < 0) throw new ReplicaBudgetExceededException("Summary page exceeds its byte budget. Request fewer items.");
            // Keep the original offset and fractional seconds, including when the host uses a
            // different default JSON date format for its ordinary controllers.
            using var reader = new JsonTextReader(new StringReader(json)) {DateParseHandling = DateParseHandling.None};
            return JObject.Load(reader);
        }
        var items = new List<JObject>();
        using (var reader = await page.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
            {
                var item = Parse(reader.GetString(0));
                if (!memos)
                {
                    item.Remove("resourceId");
                    if (!reader.IsDBNull(1)) item["title"] = reader.GetString(1);
                }
                items.Add(item);
            }
        if (!memos) return new {code = 0, data = items, totalCount, pageIndex, pageSize, snapshot};

        var ranges = items.ToDictionary(x => (int)x["id"]!, x => (JArray)(x["ranges"] = new JArray()));
        if (ranges.Count > 0)
        {
            using var children = Command("""
                SELECT json FROM catalog WHERE generation=$generation AND kind='memoRanges'
                AND json_extract(json,'$.targetId') IN (SELECT value FROM json_each($ids))
                ORDER BY json_extract(json,'$.targetId'),json_extract(json,'$.startAt'),json_extract(json,'$.endAt'),key
                """);
            children.Parameters.AddWithValue("$ids", JsonConvert.SerializeObject(ranges.Keys));
            using var reader = await children.ExecuteReaderAsync(ct);
            while (await reader.ReadAsync(ct))
            {
                var row = Parse(reader.GetString(0));
                ranges[(int)row["targetId"]!].Add(row);
            }
        }
        using var settings = Command("SELECT json FROM catalog WHERE generation=$generation AND kind='memoSettings' LIMIT 1");
        var settingsJson = await settings.ExecuteScalarAsync(ct) as string;
        if (settingsJson != null) return new {code = 0, data = items, totalCount, pageIndex, pageSize, snapshot, settings = Parse(settingsJson)};
        // Older memo targets may predate the singleton. Mirror the owner's inherited start without creating settings there.
        using var earliest = Command("SELECT min(json_extract(json,'$.startAt')) FROM catalog WHERE generation=$generation AND kind='memoRanges'");
        return new {code = 0, data = items, totalCount, pageIndex, pageSize, snapshot,
            settings = new {startAt = await earliest.ExecuteScalarAsync(ct) as string, reverse = true}};
    }

    private static FederationAccessException InvalidPage() => new("InvalidManagedOperation", 400, "Invalid summary page parameters.");
}
