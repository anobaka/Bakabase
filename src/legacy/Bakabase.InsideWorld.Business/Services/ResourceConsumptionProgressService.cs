using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Services;
using Bootstrap.Components.Orm;

namespace Bakabase.InsideWorld.Business.Services;

public class ResourceConsumptionProgressService(
    FullMemoryCacheResourceService<BakabaseDbContext, ResourceConsumptionProgressDbModel, int> orm)
    : IResourceConsumptionProgressService
{
    public async Task<ResourceConsumptionProgressDbModel?> GetByResourceId(int resourceId)
    {
        return await orm.GetFirstOrDefault(x => x.ResourceId == resourceId);
    }

    public async Task<List<ResourceConsumptionProgressDbModel>> GetByResourceIds(IEnumerable<int> resourceIds)
    {
        var idSet = resourceIds.Where(id => id > 0).Distinct().ToHashSet();
        if (idSet.Count == 0)
        {
            return [];
        }

        return await orm.GetAll(x => idSet.Contains(x.ResourceId));
    }

    public async Task<List<ResourceConsumptionProgressDbModel>> GetInProgress(int pageSize = 20, bool includeCompleted = false)
    {
        var clamped = Math.Clamp(pageSize, 1, 100);
        var all = await orm.GetAll(includeCompleted ? null : x => !x.Completed);
        return all
            .OrderByDescending(x => x.UpdatedAt)
            .Take(clamped)
            .ToList();
    }

    public async Task<ResourceConsumptionProgressDbModel> Upsert(ResourceConsumptionProgressDbModel model)
    {
        var now = DateTime.UtcNow;
        var existing = await orm.GetFirstOrDefault(x => x.ResourceId == model.ResourceId);
        if (existing != null)
        {
            existing.ItemKey = model.ItemKey;
            existing.MediaType = model.MediaType;
            existing.PositionSeconds = model.PositionSeconds;
            existing.DurationSeconds = model.DurationSeconds;
            existing.PageIndex = model.PageIndex;
            existing.TotalPages = model.TotalPages;
            existing.ReadingMode = model.ReadingMode;
            existing.Completed = model.Completed;
            existing.UpdatedAt = now;
            await orm.Update(existing);
            return existing;
        }

        var created = model with { Id = 0, UpdatedAt = now };
        await orm.Add(created);
        return created;
    }

    public async Task DeleteByResourceId(int resourceId)
    {
        var existing = await orm.GetFirstOrDefault(x => x.ResourceId == resourceId);
        if (existing != null)
        {
            await orm.RemoveByKey(existing.Id);
        }
    }
}
