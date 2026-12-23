using System.Linq.Expressions;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.View;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bootstrap.Components.Tasks;
using Bootstrap.Models.ResponseModels;
using static Bakabase.Abstractions.Models.View.ResourceDisplayNameViewModel;

namespace Bakabase.Abstractions.Services;

public interface IResourceService
{
    Task DeleteByKeys(int[] ids, bool deleteFiles = false);

    Task<List<Resource>> GetAll(Expression<Func<Models.Db.ResourceDbModel, bool>>? selector = null,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None);
    
    Task<SearchResponse<Resource>> Search(ResourceSearch model,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.All,
        bool asNoTracking = true);

    /// <summary>
    /// Lightweight search that returns only resource IDs without loading additional items.
    /// Use this to avoid circular dependencies (e.g., ResourceProfile matching).
    /// </summary>
    Task<int[]> GetAllIds(ResourceSearch model);

    /// <summary>
    /// Returns all resource IDs without any filtering or additional items.
    /// Ultra-lightweight method for preventing circular dependencies.
    /// </summary>
    Task<int[]> GetAllResourceIds();

    Task<Abstractions.Models.Domain.Resource?> Get(int id,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None);

    Task<List<Abstractions.Models.Domain.Resource>> GetByKeys(int[] ids,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None);

    Task<List<Abstractions.Models.Db.ResourceDbModel>> GetAllDbModels(
        Expression<Func<Abstractions.Models.Db.ResourceDbModel, bool>>? selector = null,
        bool asNoTracking = true);

    //
    /// <summary>
    /// <para>All properties of resources will be saved, including null values.</para>
    /// <para>Parents will be saved too, so be sure the properties of parent are fulfilled also.</para>
    /// </summary>
    /// <param name="resources"></param>
    /// <returns></returns>
    Task<List<DataChangeViewModel>> AddOrPutRange(List<Abstractions.Models.Domain.Resource> resources);

    Task RefreshParentTag();

    /// <summary>
    /// Discovers playable items from all sources linked to a resource.
    /// FileSystem results are cached; other source results are resolved on-demand.
    /// </summary>
    Task<List<PlayableItem>> DiscoverPlayableItems(int id, CancellationToken ct);

    Task<bool> Any(Func<Abstractions.Models.Db.ResourceDbModel, bool>? selector = null);

    Task<List<Abstractions.Models.Db.ResourceDbModel>> AddAll(
        IEnumerable<Abstractions.Models.Db.ResourceDbModel> resources);

    Task<BaseResponse> PutPropertyValue(int resourceId, ResourcePropertyValuePutInputModel model);

    /// <summary>
    /// Bulk update property values for multiple resources in a single batch operation.
    /// More efficient than calling PutPropertyValue multiple times.
    /// </summary>
    Task<BaseResponse> BulkPutPropertyValue(int[] resourceIds, ResourcePropertyValuePutInputModel model);

    Task<BaseResponse> Play(int resourceId, string file);

    /// <summary>
    /// Plays a specific playable item, dispatching to the appropriate provider based on origin.
    /// </summary>
    Task<BaseResponse> PlayItem(int resourceId, DataOrigin origin, string key);

    /// <summary>
    /// Records that the given resources were just played (PlayedAt + one play
    /// history entry per resource) without launching anything. Used by batch
    /// play, where a single launch covers many resources.
    /// </summary>
    /// <param name="playedItemsByResourceId">Resource id → representative played item (e.g. first file).</param>
    Task MarkPlayed(IReadOnlyDictionary<int, string> playedItemsByResourceId);

    Task<BaseResponse> ChangeMediaLibrary(int[] ids, int mediaLibraryId, Dictionary<int, string>? newPaths = null);
    /// <param name="publishChange">A move coordinator may defer the event until source-owned
    /// locations and caches have been repaired. Other callers publish immediately.</param>
    /// <param name="expectedPaths">When supplied, atomically require every resource to still
    /// exist at its expected path or the requested new path. Reject unexpected paths without
    /// changing any resource; this also makes recovery after a committed move idempotent.</param>
    Task<BaseResponse> ChangePath(int[] ids, Dictionary<int, string> newPaths, bool publishChange = true,
        Dictionary<int, string>? expectedPaths = null);

    Task Pin(int id, bool pin);
    Task<int?> ChangeLikeCount(int id, bool reset);
    Task<int?> DecrementLikeCount(int id);
    Task MarkSeenInList(int[] ids, Guid? listSessionId = null);

    Task Transfer(ResourceTransferInputModel model);
    Task SaveCover(int id, byte[] imageBytes, CoverSaveMode mode);

    /// <summary>
    /// CacheType - Data
    /// </summary>
    /// <returns></returns>
    Task<CacheOverviewViewModel> GetCacheOverview();
    Task<ResourceFileSystemCache?> GetResourceCache(int id);

    /// <summary>
    /// Invalidate the covers for a resource so they get re-resolved on next access.
    /// Called after external cover download completes.
    /// </summary>
    Task InvalidateResourceCovers(int resourceId);

    Task DeleteResourceCacheByResourceIdAndCacheType(int resourceId, ResourceCacheType type);
    Task DeleteResourceCacheByMediaLibraryIdAndCacheType(int mediaLibraryId, ResourceCacheType type);
    Task DeleteResourceCacheByResourceIdsAndCacheType(IEnumerable<int> resourceIds, ResourceCacheType type);
    Task DeleteUnassociatedResourceCacheByCacheType(ResourceCacheType type);
    Task DeleteAllResourceCacheByCacheType(ResourceCacheType type);

    /// <summary>
    /// Clears cache for a resource and rebuilds it, respecting individual cache toggles.
    /// </summary>
    Task<ResourceFileSystemCache?> RefreshResourceCache(int resourceId, CancellationToken ct);

    /// <summary>
    /// Refreshes the cache for many resources sequentially, reporting progress. Intended to be
    /// driven from a background task so a large selection doesn't block a request.
    /// </summary>
    Task RefreshResourcesCache(IReadOnlyCollection<int> resourceIds, Func<int, string?, Task>? onProgress,
        CancellationToken ct);

    Task MarkAsNotPlayed(int id);

    Task<Resource[]> GetAllGeneratedByMediaLibraryV2(int[]? ids = null, ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None);

    /// <summary>
    /// Get resources by media library ID using MediaLibraryResourceMapping
    /// </summary>
    /// <param name="mediaLibraryId">Media library ID</param>
    /// <param name="additionalItems">Additional items to include</param>
    /// <returns>List of resources associated with the media library</returns>
    Task<List<Resource>> GetByMediaLibraryId(int mediaLibraryId, ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None);

    /// <summary>
    /// Set media libraries for resources, replacing existing mappings.
    /// </summary>
    /// <param name="resourceIds">Resource IDs to update</param>
    /// <param name="mediaLibraryIds">Media library IDs to set</param>
    /// <returns>Response indicating success or failure</returns>
    Task<BaseResponse> SetMediaLibraries(int[] resourceIds, int[] mediaLibraryIds);

    /// <summary>
    /// Get conflicting resource IDs for a given resource.
    /// Conflict = resources sharing some source links but not being the same resource.
    /// </summary>
    Task<List<int>> GetConflictingResourceIds(int resourceId);

    /// <summary>
    /// Merge multiple resources into one target resource.
    /// Transfers selected property values and source links to the target, then deletes the others.
    /// </summary>
    Task MergeResources(ResourceMergeInputModel model);

    Segment[] BuildDisplayNameSegmentsForResource(Resource resource, string template,
        (string Left, string Right)[] wrappers);

    string BuildDisplayNameForResource(Resource resource, string template, (string Left, string Right)[] wrappers);

    /// <summary>
    /// Play a random resource that has playable files cached.
    /// </summary>
    Task<BaseResponse> PlayRandomResource();

    /// <summary>
    /// Picks a random resource with something playable, without playing it.
    /// </summary>
    /// <remarks>
    /// The half of random play that only the server can do — it holds the resources, the
    /// playable-file cache and the live probe. A managed server's relay asks for a pick and
    /// then starts the player itself, so both share one definition of "random" instead of
    /// the relay inventing a weaker one over whatever it has mapped.
    /// </remarks>
    /// <returns>Null when nothing playable was found.</returns>
    Task<PlayableItemPick?> PickRandomPlayableItem();

    /// <summary>
    /// Gets the hierarchy context for a resource, including ancestors and children count.
    /// </summary>
    /// <param name="resourceId">The resource ID</param>
    /// <returns>A tuple containing the list of ancestors (from root to immediate parent) and the count of children</returns>
    Task<(List<Resource> Ancestors, int ChildrenCount)> GetHierarchyContext(int resourceId);
}
