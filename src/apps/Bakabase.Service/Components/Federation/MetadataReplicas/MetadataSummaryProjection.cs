using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain.Constants;
using Bakabase.Service.Components.Acquisition.Planning;
using Microsoft.EntityFrameworkCore;
using Newtonsoft.Json;

namespace Bakabase.Service.Components.Federation.MetadataReplicas;

/// <summary>Owner-side read models. Task plans, executable settings and download credentials never enter a replica.</summary>
internal sealed class MetadataSummaryProjection(BakabaseDbContext db)
{
    internal const string Tasks = "acquisitionTasks", Targets = "memoTargets", Ranges = "memoRanges", Settings = "memoSettings";
    internal static readonly (string Kind, string Table)[] Tables =
        [(Tasks, "AcquisitionTasks"), (Targets, "CollectionMemoTargets"), (Ranges, "CollectionMemoRanges"), (Settings, "CollectionMemoSettings")];

    internal static string Key(int id) => id.ToString("D10", CultureInfo.InvariantCulture);

    internal Task<int[]> IdsAsync(string kind, int after, int take, CancellationToken ct)
    {
        var ids = kind switch
        {
            Tasks => db.AcquisitionTasks.Where(x => x.DeletedAt == null).Select(x => x.Id),
            Targets => db.CollectionMemoTargets.Select(x => x.Id),
            Ranges => db.CollectionMemoRanges.Select(x => x.Id),
            Settings => db.CollectionMemoSettings.Select(x => x.Id),
            _ => throw new ArgumentOutOfRangeException(nameof(kind))
        };
        return ids.Where(id => id > after).OrderBy(id => id).Take(take).ToArrayAsync(ct);
    }

    internal async Task<ReplicaCatalog[]> ReadAsync(string kind, int[] ids, CancellationToken ct)
    {
        ReplicaCatalog Row(int id, object data) => new(kind, Key(id), JsonConvert.SerializeObject(data));
        switch (kind)
        {
            case Tasks:
                var editable = AcquisitionPlanService.RenameableDrafts(db.AcquisitionTasks).Select(t => t.Id);
                var tasks = await db.AcquisitionTasks.AsNoTracking()
                    .Where(x => x.DeletedAt == null && Enumerable.Contains(ids, x.Id))
                    .Select(x => new {x.Id, x.Title, x.ResourceId, x.Status, x.WaitReason, x.CreatedAt, x.UpdatedAt, x.CompletedAt,
                        x.WorkflowRunId, x.BuilderId, x.Phase, x.TargetDirectory,
                        EditableTitleRevision = editable.Contains(x.Id) ? (int?)x.PlanRevision : null})
                    .ToArrayAsync(ct);
                return tasks.Select(x => Row(x.Id, new {id = x.Id, title = x.Title, resourceId = x.ResourceId, status = x.Status,
                    editableTitleRevision = x.EditableTitleRevision,
                    stage = x.WorkflowRunId != null && x.Status == AcquisitionStatus.Waiting ? null :
                        AcquisitionTask.ResolveStage(x.Status, x.WorkflowRunId, x.BuilderId, x.Phase, x.TargetDirectory, null),
                    waitReason = x.WaitReason, createdAt = Timestamp(x.CreatedAt.ToUniversalTime()),
                    updatedAt = Timestamp(x.UpdatedAt.ToUniversalTime()), completedAt = Timestamp(x.CompletedAt?.ToUniversalTime())})).ToArray();
            case Targets:
                var targets = await db.CollectionMemoTargets.AsNoTracking().Where(x => Enumerable.Contains(ids, x.Id))
                    .Select(x => new {x.Id, x.Name}).ToArrayAsync(ct);
                return targets.Select(x => Row(x.Id, new {id = x.Id, name = x.Name})).ToArray();
            case Ranges:
                var ranges = await db.CollectionMemoRanges.AsNoTracking().Where(x => Enumerable.Contains(ids, x.Id)).ToArrayAsync(ct);
                return ranges.Select(x => Row(x.Id, new {id = x.Id, targetId = x.TargetId,
                    startAt = Utc(x.StartAt), endAt = Utc(x.EndAt), url = x.Url, note = x.Note})).ToArray();
            case Settings:
                var settings = await db.CollectionMemoSettings.AsNoTracking().Where(x => Enumerable.Contains(ids, x.Id)).ToArrayAsync(ct);
                return settings.Select(x => Row(x.Id, new {startAt = Utc(x.StartAt), reverse = x.Reverse})).ToArray();
            default: throw new ArgumentOutOfRangeException(nameof(kind));
        }
    }

    // Memo inputs are normalized to UTC by their owner, SQLite does not store DateTime.Kind.
    private static string? Utc(DateTime? time) => time.HasValue ? Timestamp(DateTime.SpecifyKind(time.Value, DateTimeKind.Utc)) : null;
    private static string? Timestamp(DateTime? time) => time?.ToString("O", CultureInfo.InvariantCulture);
}
