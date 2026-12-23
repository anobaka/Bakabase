using System.Collections.Generic;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Db;

namespace Bakabase.Abstractions.Services;

public interface IResourceConsumptionProgressService
{
    Task<ResourceConsumptionProgressDbModel?> GetByResourceId(int resourceId);
    Task<List<ResourceConsumptionProgressDbModel>> GetByResourceIds(IEnumerable<int> resourceIds);
    Task<List<ResourceConsumptionProgressDbModel>> GetInProgress(int pageSize = 20, bool includeCompleted = false);
    Task<ResourceConsumptionProgressDbModel> Upsert(ResourceConsumptionProgressDbModel model);
    Task DeleteByResourceId(int resourceId);
}
