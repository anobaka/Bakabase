using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.Modules.StandardValue.Extensions;
using Bootstrap.Extensions;
using Bootstrap.Components.Orm;

namespace Bakabase.InsideWorld.Business.Extensions;

public static class ResourceCacheExtensions
{
    // Background preparation and live discovery can finish different fields of the same
    // cache row concurrently. Only serialize the read/merge/write, never a directory scan.
    private static readonly SemaphoreSlim[] WriteLocks =
        Enumerable.Range(0, 128).Select(_ => new SemaphoreSlim(1, 1)).ToArray();

    internal static async Task SaveDiscoveryAsync(
        this FullMemoryCacheResourceService<BakabaseDbContext, ResourceCacheDbModel, int> orm,
        int resourceId, ResourceCacheType type, string? serializedPaths)
    {
        var gate = WriteLocks[(uint)resourceId % WriteLocks.Length];
        await gate.WaitAsync();
        try
        {
            var existing = await orm.GetByKey(resourceId);
            var cache = existing ?? new ResourceCacheDbModel {ResourceId = resourceId};
            var updated = type switch
            {
                ResourceCacheType.Covers => cache with {CoverPaths = serializedPaths},
                ResourceCacheType.PlayableFiles => cache with {PlayableFilePaths = serializedPaths},
                _ => throw new ArgumentOutOfRangeException(nameof(type))
            };
            updated.CachedTypes |= type;
            if (existing == null) await orm.Add(updated);
            else if (existing != updated) await orm.Update(updated);
        }
        finally
        {
            gate.Release();
        }
    }

    public static ResourceFileSystemCache ToDomainModel(this ResourceCacheDbModel model)
    {
        var rc = new ResourceFileSystemCache
        {
            CachedTypes = SpecificEnumUtils<ResourceCacheType>.Values
                .Where(x => model.CachedTypes.HasFlag(x))
                .ToList()
        };

        if (model.CachedTypes.HasFlag(ResourceCacheType.Covers))
        {
            if (model.CoverPaths.IsNotEmpty())
            {
                // CoverPaths are written by LocalFileCoverProvider into AppData → resolve to absolute.
                rc.CoverPaths = AppDataPaths.ResolveAll(
                    model.CoverPaths.DeserializeAsStandardValue<List<string>>(StandardValueType.ListString));
            }
        }

        if (model.CachedTypes.HasFlag(ResourceCacheType.PlayableFiles))
        {
            if (model.PlayableFilePaths.IsNotEmpty())
            {
                // PlayableFilePaths point to user-disk content (resource folders), not AppData.
                rc.PlayableFilePaths =
                    model.PlayableFilePaths.DeserializeAsStandardValue<List<string>>(StandardValueType.ListString);
            }
        }

        return rc;
    }

    /// <summary>
    /// Serialize in-memory absolute cover paths into the form stored in
    /// <see cref="ResourceCacheDbModel.CoverPaths"/>: relativize AppData paths, then encode as
    /// a ListString. Symmetric to the resolve in <see cref="ToDomainModel"/>.
    /// </summary>
    public static string? SerializeCoverPathsForDb(IEnumerable<string>? absolutePaths)
    {
        var relative = AppDataPaths.RelativizeAll(absolutePaths);
        return relative is null ? null : ((object)relative).SerializeAsStandardValue(StandardValueType.ListString);
    }
}
