using Bakabase.Service.Services.Telemetry;
using System;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.Identity;
using Bakabase.Service.Components.Federation;
using Bootstrap.Components.Storage;
using System.Threading;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bootstrap.Models.Constants;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Helpers;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.App;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Dependency.Exceptions;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Models.Configs;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.InsideWorld.Models.Models.Aos;
using Bakabase.InsideWorld.Models.RequestModels;
using Bakabase.Modules.Property;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.Property.Models.View;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Abstractions.Models.View;
using Bakabase.Modules.Search.Models.Db;
using Bakabase.Modules.StandardValue;
using Bakabase.Service.Extensions;
using Bakabase.Service.Models.Input;
using Bakabase.Service.Models.View;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using StackExchange.Profiling;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;

namespace Bakabase.Service.Controllers;

[Route("~/resource")]
public partial class ResourceController(
    IResourceService service,
    FfMpegService ffMpegService,
    IBOptionsManager<ResourceOptions> resourceOptionsManager,
    FfMpegService ffMpegInstaller,
    ILogger<ResourceController> logger,
    IPropertyService propertyService,
    ICustomPropertyService customPropertyService,
    ICustomPropertyValueService customPropertyValueService,
    IPropertyLocalizer propertyLocalizer,
    IMediaLibraryV2Service mediaLibraryV2Service,
    IMediaLibraryResourceMappingService mappingService,
    BTaskManager taskManager,
    IBOptionsManager<FileSystemOptions> fsOptionsManager,
    IPropertyValueScopePreferenceService scopePreferenceService,
    Bakabase.Abstractions.Components.ResourceMove.ResourceMoveGuard resourceMoveGuard,
    Bakabase.Abstractions.Components.Localization.IBakabaseLocalizer bakabaseLocalizer,
    IResourceProfileService resourceProfileService,
    IPlaceholderResourceService placeholderResourceService,
    IResourceMaterializationService materializationService,
    INodeIdentityProvider nodeIdentity)
    : Controller
{
    [HttpGet("search-operation")]
    [SwaggerOperation(OperationId = "GetSearchOperationsForProperty")]
    [RemoteAccessible]
    public async Task<ListResponse<SearchOperation>> GetSearchOperationsForProperty(
        PropertyPool propertyPool, int propertyId)
    {
        PropertyType? pt;
        if (propertyPool != PropertyPool.Custom)
        {
            pt = PropertySystem.Builtin.TryGet((ResourceProperty) propertyId)?.Type;
        }
        else
        {
            var p = await customPropertyService.GetByKey(propertyId);
            pt = p.Type;
        }

        if (!pt.HasValue)
        {
            return ListResponseBuilder<SearchOperation>.NotFound;
        }

        return GetSearchOperationsByPropertyType(pt.Value);
    }

    [HttpGet("search-operation/by-type")]
    [SwaggerOperation(OperationId = "GetSearchOperationsByPropertyType")]
    [RemoteAccessible]
    public ListResponse<SearchOperation> GetSearchOperationsByPropertyType(PropertyType propertyType)
    {
        var psh = PropertySystem.Property.TryGetSearchHandler(propertyType);
        return new ListResponse<SearchOperation>(psh?.SearchOperations.Keys);
    }

    [HttpGet("filter-value-property")]
    [SwaggerOperation(OperationId = "GetFilterValueProperty")]
    [RemoteAccessible]
    public async Task<SingletonResponse<PropertyViewModel>> GetFilterValueProperty(PropertyPool propertyPool,
        int propertyId,
        SearchOperation operation)
    {
        var p = await propertyService.GetProperty(propertyPool, propertyId);

        var psh = PropertySystem.Property.TryGetSearchHandler(p.Type);
        if (psh?.SearchOperations.TryGetValue(operation, out var options) != true)
        {
            return SingletonResponseBuilder<PropertyViewModel>.NotFound;
        }

        if (options?.ConvertProperty != null)
        {
            p = options.ConvertProperty(p);
        }

        return new SingletonResponse<PropertyViewModel>(p.ToViewModel(propertyLocalizer));
    }

    [HttpGet("last-search")]
    [SwaggerOperation(OperationId = "GetLastResourceSearch")]
    [RemoteAccessible]
    public async Task<SingletonResponse<ResourceSearchViewModel?>> GetLastResourceSearch()
    {
        var ls = resourceOptionsManager.Value.LastSearchV2;
        if (ls == null)
        {
            return new SingletonResponse<ResourceSearchViewModel?>(null);
        }

        ResourceSearchDbModel[] arr = [ls];
        var viewModels = await arr.ToViewModels(propertyService, propertyLocalizer, service);
        return new SingletonResponse<ResourceSearchViewModel?>(viewModels[0]);
    }

    private static bool TryNormalizeSavedSearchColor(string? raw, out string? normalized)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            normalized = null;
            return true;
        }

        var trimmed = raw.Trim();
        if (trimmed.Length == 4 && trimmed[0] == '#' &&
            trimmed.Skip(1).All(Uri.IsHexDigit))
        {
            normalized = $"#{trimmed[1]}{trimmed[1]}{trimmed[2]}{trimmed[2]}{trimmed[3]}{trimmed[3]}".ToLowerInvariant();
            return true;
        }

        if (trimmed.Length == 7 && trimmed[0] == '#' &&
            trimmed.Skip(1).All(Uri.IsHexDigit))
        {
            normalized = trimmed.ToLowerInvariant();
            return true;
        }

        normalized = null;
        return false;
    }

    [HttpPost("saved-search")]
    [SwaggerOperation(OperationId = "SaveNewResourceSearch")]
    [ProductEvent("saved_search_created", "saved_search")]
    public async Task<SingletonResponse<SavedSearchViewModel>> SaveNewSearch([FromBody] SavedSearchAddInputModel model)
    {
        if (!TryNormalizeSavedSearchColor(model.Color, out var normalizedColor))
        {
            return SingletonResponseBuilder<SavedSearchViewModel>.BuildBadRequest($"Invalid hex color: {model.Color}");
        }

        model.Search.StandardPageable();
        var ss = resourceOptionsManager.Value.BuildNewSavedSearch(null, model.Search.ToDbModel(), model.DisplayMode, normalizedColor);
        await resourceOptionsManager.SaveAsync(x =>
        {
            x.SavedSearches.Add(ss);
        });
        return await GetSavedSearch(ss.Id);
    }

    [HttpPut("saved-search")]
    [SwaggerOperation(OperationId = "PutSavedSearchName")]
    public async Task<BaseResponse> PutSavedSearchName(string id, [FromBody] string? name = null)
    {
        if (resourceOptionsManager.Value.SavedSearches.All(x => x.Id != id))
        {
            return BaseResponseBuilder.BuildBadRequest($"Can't find search with id: {id}");
        }

        var normalized = (name ?? string.Empty).Trim();
        await resourceOptionsManager.SaveAsync(options =>
        {
            var search = options.SavedSearches.FirstOrDefault(x => x.Id == id);
            if (search != null)
            {
                search.Name = normalized;
            }
        });
        return BaseResponseBuilder.Ok;
    }

    [HttpPut("saved-search/color")]
    [SwaggerOperation(OperationId = "PutSavedSearchColor")]
    public async Task<BaseResponse> PutSavedSearchColor(string id, [FromBody] string? color = null)
    {
        if (resourceOptionsManager.Value.SavedSearches.All(x => x.Id != id))
        {
            return BaseResponseBuilder.BuildBadRequest($"Can't find search with id: {id}");
        }

        if (!TryNormalizeSavedSearchColor(color, out var normalizedColor))
        {
            return BaseResponseBuilder.BuildBadRequest($"Invalid hex color: {color}");
        }

        await resourceOptionsManager.SaveAsync(options =>
        {
            var search = options.SavedSearches.FirstOrDefault(x => x.Id == id);
            if (search != null)
            {
                search.Color = normalizedColor;
            }
        });
        return BaseResponseBuilder.Ok;
    }

    [HttpPut("saved-search/order")]
    [SwaggerOperation(OperationId = "PutSavedSearchOrder")]
    public async Task<BaseResponse> PutSavedSearchOrder([FromBody] string[] ids)
    {
        await resourceOptionsManager.SaveAsync(options =>
        {
            var byId = new Dictionary<string, ResourceOptions.SavedSearch>(options.SavedSearches.Count);
            foreach (var item in options.SavedSearches)
            {
                byId.TryAdd(item.Id, item);
            }

            var reordered = new List<ResourceOptions.SavedSearch>(options.SavedSearches.Count);
            var seen = new HashSet<string>();

            foreach (var id in ids ?? [])
            {
                if (seen.Add(id) && byId.TryGetValue(id, out var item))
                {
                    reordered.Add(item);
                }
            }

            foreach (var item in options.SavedSearches)
            {
                if (seen.Add(item.Id))
                {
                    reordered.Add(item);
                }
            }

            options.SavedSearches = reordered;
        });

        return BaseResponseBuilder.Ok;
    }

    [HttpPut("saved-search/display-mode")]
    [SwaggerOperation(OperationId = "PutSavedSearchDisplayMode")]
    public async Task<BaseResponse> PutSavedSearchDisplayMode(string id, [FromBody] FilterDisplayMode displayMode)
    {
        var searches = resourceOptionsManager.Value.SavedSearches;
        var search = searches.FirstOrDefault(x => x.Id == id);
        if (search == null)
        {
            return BaseResponseBuilder.BuildBadRequest($"Can't find search with id: {id}");
        }

        search.DisplayMode = displayMode;
        await resourceOptionsManager.SaveAsync(x => { x.SavedSearches = searches; });
        return BaseResponseBuilder.Ok;
    }

    // A unified query belongs to the viewing server. Saving it must not execute
    // foreign property IDs against this server or alter an owner's saved tabs.
    [HttpPut("saved-search/criteria")]
    [SwaggerOperation(OperationId = "PutSavedSearchCriteria")]
    public async Task<BaseResponse> PutSavedSearchCriteria([FromBody] ResourceSearchInputModel model, string? id = null)
    {
        model.StandardPageable();
        if (id != null && resourceOptionsManager.Value.SavedSearches.All(search => search.Id != id))
            return BaseResponseBuilder.BuildBadRequest($"Can't find search with id: {id}");
        var criteria = model.ToDbModel();
        await resourceOptionsManager.SaveAsync(options =>
        {
            options.LastSearchV2 = criteria;
            var search = options.SavedSearches.FirstOrDefault(search => search.Id == id);
            if (search != null) search.Search = criteria;
        });
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("saved-search")]
    [SwaggerOperation(OperationId = "GetSavedSearch")]
    [RemoteAccessible]
    public async Task<SingletonResponse<SavedSearchViewModel>> GetSavedSearch(string id)
    {
        var searches = resourceOptionsManager.Value.SavedSearches;
        var search = searches.FirstOrDefault(x => x.Id == id);
        if (search == null)
        {
            return SingletonResponseBuilder<SavedSearchViewModel>.NotFound;
        }
                
        var dbModels = new[] { search.Search };
        var viewModels = await ResolveSavedSearches(dbModels);
        return new SingletonResponse<SavedSearchViewModel>(new SavedSearchViewModel(id, viewModels[0], search.Name, search.DisplayMode, search.Color));
    }

    [HttpGet("saved-searches")]
    [SwaggerOperation(OperationId = "GetSavedSearches")]
    [RemoteAccessible]
    public async Task<ListResponse<SavedSearchViewModel>> GetSavedSearches()
    {
        // Keep IDs and presentation settings paired with the criteria captured before
        // property resolution, even if a tab is renamed or removed while it is pending.
        var searches = resourceOptionsManager.Value.SavedSearches
            .Select(search => (search.Id, search.Search, search.Name, search.DisplayMode, search.Color)).ToArray();
        var viewModels = await ResolveSavedSearches(searches.Select(search => search.Search));
        return new ListResponse<SavedSearchViewModel>(searches.Select((search, index) =>
            new SavedSearchViewModel(search.Id, viewModels[index], search.Name, search.DisplayMode, search.Color)));
    }

    private async Task<List<ResourceSearchViewModel>> ResolveSavedSearches(IEnumerable<ResourceSearchDbModel> searches)
    {
        var self = await nodeIdentity.GetAsync();
        return await searches.ToViewModels(propertyService, propertyLocalizer, service,
            new ResourceSearchOwner {ServerId = self.NodeId, LibraryEpoch = self.LibraryEpoch});
    }

    [HttpDelete("saved-search")]
    [SwaggerOperation(OperationId = "DeleteSavedSearch")]
    public async Task<BaseResponse> DeleteSavedSearch(string id)
    {
        await resourceOptionsManager.SaveAsync(x =>
        {
            x.SavedSearches.RemoveAll(z => z.Id == id);
        });
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("saved-searches")]
    [SwaggerOperation(OperationId = "DeleteSavedSearches")]
    public async Task<BaseResponse> DeleteSavedSearches([FromQuery] string[] ids)
    {
        var idSet = new HashSet<string>(ids ?? []);
        if (idSet.Count == 0)
        {
            return BaseResponseBuilder.Ok;
        }

        await resourceOptionsManager.SaveAsync(x =>
        {
            x.SavedSearches.RemoveAll(z => idSet.Contains(z.Id));
        });
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("search")]
    [SwaggerOperation(OperationId = "SearchResources")]
    [RemoteAccessible]
    [ProductEvent("resource_search_completed", "search")]
    public async Task<SearchResponse<Resource>> Search([FromBody] ResourceSearchInputModel model, bool saveSearch, string? searchId = null, ResourceAdditionalItem additionalItems = ResourceAdditionalItem.All)
    {
        using (MiniProfiler.Current.Step("StandardPageable"))
        {
            model.StandardPageable();
        }

        // Searching is read-only for a remote viewer: remembering the criteria would
        // overwrite the last search (and any saved search) the person at the host
        // machine left behind, from a device that is only browsing.
        if (saveSearch && HttpContext.GetRemoteAccessContext() is {IsUnrestricted: false})
        {
            saveSearch = false;
        }

        if (saveSearch)
        {
            // Fire-and-forget: save search criteria in background to avoid blocking search response
            var dbModel = model.ToDbModel();
            _ = Task.Run(async () =>
            {
                try
                {
                    await resourceOptionsManager.SaveAsync(a =>
                    {
                        a.LastSearchV2 = dbModel;
                        if (searchId.IsNotEmpty())
                        {
                            var search = a.SavedSearches.FirstOrDefault(x => x.Id == searchId);
                            if (search != null)
                            {
                                search.Search = dbModel;
                            }
                        }
                    });
                }
                catch (Exception ex)
                {
                    logger.LogError(ex, "Failed to save search criteria");
                }
            });
        }

        using (MiniProfiler.Current.Step("InputModel.ToDomainModel"))
        {
            var domainModel = await model.ToDomainModel(propertyService);

            using (MiniProfiler.Current.Step("ResourceService.Search"))
            {
                return await service.Search(domainModel, additionalItems);
            }
        }
    }

    [HttpPost("search/ids")]
    [SwaggerOperation(OperationId = "SearchAllResourceIds")]
    [RemoteAccessible]
    public async Task<ListResponse<int>> SearchAllIds([FromBody] ResourceSearchInputModel model)
    {
        model.StandardPageable();

        var domainModel = await model.ToDomainModel(propertyService);

        return new ListResponse<int>(await service.GetAllIds(domainModel));
    }

    [HttpGet("keys")]
    [SwaggerOperation(OperationId = "GetResourcesByKeys")]
    [RemoteAccessible]
    public async Task<ListResponse<Resource>> GetByKeys([FromQuery] int[] ids,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.None)
    {
        return new ListResponse<Resource>(await service.GetByKeys(ids, additionalItems));
    }

    [HttpGet("{id:int}/hierarchy-context")]
    [SwaggerOperation(OperationId = "GetResourceHierarchyContext")]
    [RemoteAccessible]
    public async Task<SingletonResponse<ResourceHierarchyContextViewModel>> GetHierarchyContext(int id)
    {
        var (ancestors, childrenCount) = await service.GetHierarchyContext(id);
        var ancestorViewModels = ancestors.Select(a => new ResourceAncestorViewModel(
            a.Id,
            a.DisplayName,
            a.ParentId
        )).ToList();

        return new SingletonResponse<ResourceHierarchyContextViewModel>(
            new ResourceHierarchyContextViewModel(ancestorViewModels, childrenCount > 0 ? childrenCount : null));
    }

    // [HttpPut("{id}")]
    // [SwaggerOperation(OperationId = "PatchResource")]
    // public async Task<BaseResponse> Update(int id, [FromBody] ResourceUpdateRequestModel model)
    // {
    // 	return await _service.Patch(id, model);
    // }

    [RunsOnUserMachine(Reason = "Opening a resource folder happens on the machine you are sitting at.")]
    [HttpGet("directory")]
    [SwaggerOperation(OperationId = "OpenResourceDirectory")]
    public async Task<BaseResponse> Open(int id)
    {
        var resource = await service.Get(id, ResourceAdditionalItem.None);
        // Resource.Path is nullable — a resource row with no path can't be
        // opened on disk; return a 400 instead of letting Path.Combine throw.
        if (!resource.HasLocalPath)
        {
            return BaseResponseBuilder.BuildBadRequest($"Resource {id} has no path.");
        }

        var rawFileOrDirectoryName = resource.Path;
        // https://github.com/Bakabase/InsideWorld/issues/51
        if (!System.IO.File.Exists(rawFileOrDirectoryName) && !Directory.Exists(rawFileOrDirectoryName))
        {
            rawFileOrDirectoryName = resource.Directory;
        }

        // Resource path can be stale (folder moved/deleted outside Bakabase).
        // GetAttributes throws DirectoryNotFoundException in that case;
        // surface a 400 with the missing path instead of a 500.
        if (string.IsNullOrEmpty(rawFileOrDirectoryName) ||
            (!System.IO.File.Exists(rawFileOrDirectoryName) && !Directory.Exists(rawFileOrDirectoryName)))
        {
            return BaseResponseBuilder.BuildBadRequest(
                $"Could not find a part of the path '{rawFileOrDirectoryName}'.");
        }

        var rawAttributes = System.IO.File.GetAttributes(rawFileOrDirectoryName);
        var openInDirectory = (rawAttributes & FileAttributes.Directory) != FileAttributes.Directory;
        if (OperatingSystem.IsLinux() && openInDirectory)
            LinuxFileManager.RevealInParentDirectory(rawFileOrDirectoryName);
        else
            OsShell.Open(rawFileOrDirectoryName, openInDirectory);
        return BaseResponseBuilder.Ok;
    }

    [HttpPut("media-libraries")]
    [SwaggerOperation(OperationId = "SetResourceMediaLibraries")]
    public async Task<BaseResponse> SetMediaLibraries([FromBody] ResourceSetMediaLibrariesRequestModel model)
    {
        return await service.SetMediaLibraries(model.Ids, model.MediaLibraryIds);
    }

    [HttpPost("media-library-mappings")]
    [SwaggerOperation(OperationId = "GetResourceMediaLibraryMappings")]
    [RemoteAccessible]
    public async Task<SingletonResponse<Dictionary<int, int[]>>> GetMediaLibraryMappings([FromBody] int[] resourceIds)
    {
        var mappings = await mappingService.GetByResourceIds(resourceIds);
        var result = mappings
            .GroupBy(m => m.ResourceId)
            .ToDictionary(g => g.Key, g => g.Select(m => m.MediaLibraryId).ToArray());

        // Ensure all requested resource IDs are in the result (even if they have no mappings)
        foreach (var id in resourceIds)
        {
            if (!result.ContainsKey(id))
            {
                result[id] = Array.Empty<int>();
            }
        }

        return new SingletonResponse<Dictionary<int, int[]>>(result);
    }

    // [HttpPost("nfo")]
    // [SwaggerOperation(OperationId = "StartResourceNfoGenerationTask")]
    // public async Task<BaseResponse> StartNfoGenerationTask()
    // {
    // 	await _service.TryToGenerateNfoInBackground();
    // 	return BaseResponseBuilder.Ok;
    // }

    [HttpGet("{id}/previewer")]
    [SwaggerOperation(OperationId = "GetResourceDataForPreviewer")]
    [RemoteAccessible]
    public async Task<ListResponse<PreviewerItem>> GetResourceDataForPreviewer(int id)
    {
        var resource = await service.Get(id, ResourceAdditionalItem.None);

        if (resource == null)
        {
            return ListResponseBuilder<PreviewerItem>.NotFound;
        }

        var filePaths = new List<string>();
        if (System.IO.File.Exists(resource.Path))
        {
            filePaths.Add(resource.Path);
        }
        else
        {
            if (Directory.Exists(resource.Path))
            {
                filePaths.AddRange(Directory.GetFiles(resource.Path, "*", SearchOption.AllDirectories));
            }
            else
            {
                return ListResponseBuilder<PreviewerItem>.NotFound;
            }
        }

        var items = new List<PreviewerItem>();
        var ffmpegIsReady = false;
        if (filePaths.Any(f => f.InferMediaType() == MediaType.Video))
        {
            try
            {
                await ffMpegInstaller.EnsureReadyAsync(HttpContext.RequestAborted);
                ffmpegIsReady = true;
            }
            catch (DependencyNotInstalledException)
            {
                // Video previews are optional; image previews still work without ffmpeg.
            }
        }

        foreach (var f in filePaths)
        {
            var type = f.InferMediaType();
            switch (type)
            {
                case MediaType.Image:
                    items.Add(new PreviewerItem
                    {
                        Duration = 1,
                        FilePath = f.StandardizePath()!,
                        Type = type
                    });
                    break;
                case MediaType.Video:
                    if (ffmpegIsReady)
                    {
                        items.Add(new PreviewerItem
                        {
                            Duration = (int) Math.Ceiling(
                                (await ffMpegService.GetDuration(f, HttpContext.RequestAborted))),
                            FilePath = f.StandardizePath()!,
                            Type = type
                        });
                    }

                    break;
                case MediaType.Text:
                case MediaType.Audio:
                case MediaType.Unknown:
                    // Not available for previewing
                    break;
                default:
                    throw new ArgumentOutOfRangeException();
            }
        }

        return new ListResponse<PreviewerItem>(items);
    }

    [HttpPut("{id:int}/property-value")]
    [SwaggerOperation(OperationId = "PutResourcePropertyValue")]
    // The write lands in the database, not on the host's screen, so it is
    // meaningful from another device — rating from a phone is the use case.
    [RemoteAccessible]
    [ProductEvent("property_edit_completed", "properties")]
    public async Task<BaseResponse> PutPropertyValue(int id, [FromBody] ResourcePropertyValuePutInputModel model)
    {
        return await service.PutPropertyValue(id, model);
    }

    [HttpGet("{id:int}/property-value-scope-preference")]
    [SwaggerOperation(OperationId = "GetResourcePropertyValueScopePreferences")]
    [RemoteAccessible]
    public async Task<ListResponse<PropertyValueScopePreference>> GetPropertyValueScopePreferences(int id)
    {
        var prefs = await scopePreferenceService.GetByResourceIds(new[] {id});
        return new ListResponse<PropertyValueScopePreference>(prefs);
    }

    [HttpPut("{id:int}/property-value-scope-preference")]
    [SwaggerOperation(OperationId = "PutResourcePropertyValueScopePreference")]
    public async Task<SingletonResponse<PropertyValueScopePreference>> PutPropertyValueScopePreference(
        int id, [FromBody] ResourcePropertyValueScopePreferencePutInputModel model,
        [FromServices] IProviderSlotRegistry slots)
    {
        if (!ResourceOptions.ValidPropertyOrder(model, slots))
            return SingletonResponseBuilder<PropertyValueScopePreference>.BuildBadRequest(
                "Choose a valid property and distinct value sources.");
        var pref = await scopePreferenceService.Upsert(new PropertyValueScopePreference
        {
            ResourceId = id,
            PropertyPool = model.PropertyPool,
            PropertyId = model.PropertyId,
            Priorities = model.Priorities is {Length: > 0} ? model.Priorities : null
        });
        return new SingletonResponse<PropertyValueScopePreference>(pref);
    }

    [HttpDelete("{id:int}/property-value-scope-preference")]
    [SwaggerOperation(OperationId = "DeleteResourcePropertyValueScopePreference")]
    public async Task<BaseResponse> DeletePropertyValueScopePreference(int id,
        [FromQuery] PropertyPool propertyPool, [FromQuery] int propertyId)
    {
        await scopePreferenceService.Delete(id, propertyPool, propertyId);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Bulk update property values across multiple resources using batch operations
    /// </summary>
    [HttpPut("bulk/property-value")]
    [SwaggerOperation(OperationId = "BulkPutResourcePropertyValue")]
    [ProductEvent("bulk_edit_completed", "properties")]
    public async Task<BaseResponse> BulkPutPropertyValue([FromBody] BulkResourcePropertyValuePutInputModel model)
    {
        if (model.ResourceIds.Count == 0)
        {
            return BaseResponseBuilder.BuildBadRequest("No resource IDs provided");
        }

        var propertyValueModel = new ResourcePropertyValuePutInputModel
        {
            PropertyId = model.PropertyId,
            IsCustomProperty = model.IsCustomProperty,
            Value = model.Value,
            IsBizValue = model.IsBizValue
        };

        return await service.BulkPutPropertyValue(model.ResourceIds.ToArray(), propertyValueModel);
    }

    [RunsOnUserMachine(Reason = "A player starts on the machine you are sitting at.")]
    [HttpGet("{resourceId}/play")]
    [SwaggerOperation(OperationId = "PlayResourceFile")]
    public async Task<BaseResponse> Play(int resourceId, string? file)
    {
        if (file.IsNullOrEmpty())
        {
            var playableItemProviders = HttpContext.RequestServices.GetRequiredService<IEnumerable<IPlayableItemProvider>>();
            var localFileProvider = playableItemProviders.FirstOrDefault(p => p.Origin == DataOrigin.FileSystem);
            var resource = await service.Get(resourceId, ResourceAdditionalItem.PlayableItem);
            if (resource != null && localFileProvider != null && localFileProvider.AppliesTo(resource))
            {
                var result = await localFileProvider.GetPlayableItemsAsync(resource, HttpContext.RequestAborted);
                file = result.Items.Select(i => i.Key).FirstOrDefault();
            }
        }

        if (file.IsNullOrEmpty())
        {
            return BaseResponseBuilder.BuildBadRequest("No playable file was found.");
        }

        return await service.PlayItem(resourceId, DataOrigin.FileSystem, file);
    }

    [RunsOnUserMachine(Reason = "A player starts on the machine you are sitting at.")]
    [HttpGet("{resourceId}/play-item")]
    [SwaggerOperation(OperationId = "PlayResourceItem")]
    public async Task<ActionResult<BaseResponse>> PlayItem(int resourceId, DataOrigin origin, string key, bool explicitChoice = false,
        string? nativeTransport = null)
    {
        // A managed view's desktop relay consumes this choice. Launching here would use this server's own path.
        if (nativeTransport != null)
        {
            Response.StatusCode = 400;
            return BaseResponseBuilder.BuildBadRequest("A remote playback method requires a managed resource.");
        }
        var result = await service.PlayItem(resourceId, origin, key);
        if (result is PlaybackUnavailableResponse) return Conflict(result);
        return result;
    }

    [HttpGet("{id}/playable-items")]
    [SwaggerOperation(OperationId = "GetResourcePlayableItems")]
    [RemoteAccessible]
    public async Task<ListResponse<PlayableItem>> GetPlayableItems(int id)
    {
        var items = await service.DiscoverPlayableItems(id, HttpContext.RequestAborted);
        return new ListResponse<PlayableItem>(items);
    }

    [HttpGet("{id:int}/media-manifest")]
    [SwaggerOperation(OperationId = "GetResourceMediaManifest")]
    [RemoteAccessible]
    public async Task<SingletonResponse<ResourceMediaManifestViewModel>> GetMediaManifest(
        int id,
        [FromServices] Bakabase.Service.Components.Playback.ResourceMediaManifestService manifestService)
    {
        var manifest = await manifestService.BuildAsync(id, HttpContext.RequestAborted);
        return manifest == null
            ? SingletonResponseBuilder<ResourceMediaManifestViewModel>.NotFound
            : new SingletonResponse<ResourceMediaManifestViewModel>(manifest);
    }

    /// <summary>
    /// The players configured for this resource, after profile inheritance is resolved.
    /// </summary>
    /// <remarks>
    /// Read by a managed server's relay, which starts the player itself and so needs to
    /// know which one the user chose. The executable paths in here belong to whichever
    /// machine configured them, so the relay matches them to a known player and
    /// substitutes its own installation rather than trying to run them as-is.
    /// </remarks>
    [HttpGet("{id:int}/effective-player-options")]
    [SwaggerOperation(OperationId = "GetResourceEffectivePlayerOptions")]
    [RemoteAccessible]
    public async Task<SingletonResponse<ResourceProfilePlayerOptions?>> GetEffectivePlayerOptions(int id)
    {
        var resource = await service.Get(id, ResourceAdditionalItem.None);

        return resource == null
            ? new SingletonResponse<ResourceProfilePlayerOptions?>(null)
            : new SingletonResponse<ResourceProfilePlayerOptions?>(
                await resourceProfileService.GetEffectivePlayerOptions(resource));
    }

    [RunsOnUserMachine(Reason = "A player starts on the machine you are sitting at.")]
    [HttpGet("play/random")]
    [SwaggerOperation(OperationId = "PlayRandomResource")]
    public async Task<BaseResponse> PlayRandom()
    {
        return await service.PlayRandomResource();
    }

    /// <summary>
    /// Picks a random resource with something playable, without playing it.
    /// </summary>
    /// <remarks>
    /// The picking half of random play, split out for a managed server's relay: it starts the
    /// player itself but cannot choose what to play, because the resources, the
    /// playable-file cache and the live fallback probe are all here.
    /// </remarks>
    [HttpGet("play/random/candidate")]
    [SwaggerOperation(OperationId = "PickRandomPlayableItem")]
    [RemoteAccessible]
    public async Task<SingletonResponse<PlayableItemPick?>> PickRandomPlayable()
    {
        return new SingletonResponse<PlayableItemPick?>(await service.PickRandomPlayableItem());
    }

    [HttpPost("bulk-delete/preview")]
    [SwaggerOperation(OperationId = "PreviewResourceDeletion")]
    public async Task<SingletonResponse<ResourceDeletionReview>> PreviewResourceDeletion(
        [FromBody] ReviewedResourceDeletionInput input,
        [FromServices] Bakabase.InsideWorld.Business.Services.ReviewedResourceDeletion deletion, CancellationToken ct)
        => new(await deletion.PreviewAsync(input, ct));

    [HttpPost("bulk-delete/apply")]
    [SwaggerOperation(OperationId = "ApplyReviewedResourceDeletion")]
    public async Task<SingletonResponse<ResourceDeletionOutcome>> ApplyReviewedResourceDeletion(
        [FromBody] ReviewedResourceDeletionInput input,
        [FromServices] Bakabase.InsideWorld.Business.Services.ReviewedResourceDeletion deletion, CancellationToken ct)
        => new(await deletion.ApplyAsync(input, ct));

    [HttpPost("bulk-delete")]
    [SwaggerOperation(OperationId = "BulkDeleteResources")]
    public async Task<BaseResponse> BulkDelete([FromBody] BulkDeleteResourcesInputModel model,
        [FromServices] Bakabase.InsideWorld.Business.Services.ReviewedResourceDeletion deletion, CancellationToken ct)
    {
        var lockedId = resourceMoveGuard.FirstLockedResourceId(model.Ids);
        if (lockedId.HasValue)
        {
            return BaseResponseBuilder.Build(ResponseCode.Conflict,
                bakabaseLocalizer.ResourceMove_ResourceIsLocked(lockedId.Value));
        }

        // Previously DELETE /resource/ids?ids=... — for selections in the tens
        // of thousands the URL outgrew browser/Kestrel limits and the request
        // never left the client (issue #1098).
        if (model.DeleteFiles)
        {
            var result = await deletion.DeleteBulkFilesAsync(model.Ids, ct);
            if (result.KeptFiles is {Length: > 0})
            {
                var reasons = string.Join(", ", result.KeptFiles.Select(k => k.Reason).Where(r => !string.IsNullOrWhiteSpace(r)).Distinct());
                return BaseResponseBuilder.Build(ResponseCode.Conflict,
                    string.IsNullOrEmpty(reasons)
                        ? "Some paths are protected. Review the selection before deleting."
                        : $"Some paths are protected ({reasons}). Review the selection before deleting.");
            }
            if (result.ReviewChanged || result.FailedIds.Length != 0)
            {
                var details = result.FailedItems is {Length: > 0}
                    ? string.Join("; ", result.FailedItems
                        .GroupBy(f => (f.Reason, f.Operation, f.NativeDomain, f.NativeCode, f.NativeMessage))
                        .Select(g =>
                        {
                            var parts = new List<string> { g.Key.Reason };
                            if (!string.IsNullOrWhiteSpace(g.Key.Operation)) parts.Add(g.Key.Operation);
                            if (g.Key.NativeCode.HasValue)
                                parts.Add(string.IsNullOrWhiteSpace(g.Key.NativeDomain)
                                    ? g.Key.NativeCode.Value.ToString()
                                    : $"{g.Key.NativeDomain} {g.Key.NativeCode.Value}");
                            if (!string.IsNullOrWhiteSpace(g.Key.NativeMessage)) parts.Add(g.Key.NativeMessage);
                            return $"{string.Join(" · ", parts)} ({g.Count()})";
                        }))
                    : null;
                return BaseResponseBuilder.Build(ResponseCode.Conflict,
                    string.IsNullOrEmpty(details)
                        ? "Deletion was not completed. Refresh and review the selection."
                        : $"Deletion was not completed ({details}). Refresh and review the selection.");
            }
        }
        else await service.DeleteByKeys(model.Ids);
        return BaseResponseBuilder.Ok;
    }

    [HttpPut("{id:int}/pin")]
    [SwaggerOperation(OperationId = "PinResource")]
    [RemoteAccessible]
    public async Task<BaseResponse> Pin(int id, bool pin)
    {
        await service.Pin(id, pin);
        return BaseResponseBuilder.Ok;
    }

    [HttpPut("transfer")]
    [SwaggerOperation(OperationId = "TransferResourceData")]
    public async Task<BaseResponse> Transfer([FromBody] ResourceTransferInputModel model)
    {
        var involvedIds = model.Items.SelectMany(i => new[] { i.FromId, i.ToId });
        var lockedId = resourceMoveGuard.FirstLockedResourceId(involvedIds);
        if (lockedId.HasValue)
        {
            return BaseResponseBuilder.Build(ResponseCode.Conflict,
                bakabaseLocalizer.ResourceMove_ResourceIsLocked(lockedId.Value));
        }

        await service.Transfer(model);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/materialize")]
    [SwaggerOperation(OperationId = "MaterializeResource")]
    public async Task<SingletonResponse<ResourceMaterializeResultViewModel>> Materialize(int id,
        [FromBody] ResourceMaterializeInputModel model)
    {
        var standardized = model.Path.StandardizePath();
        if (string.IsNullOrEmpty(standardized) ||
            (!System.IO.Directory.Exists(standardized) && !System.IO.File.Exists(standardized)))
        {
            return SingletonResponseBuilder<ResourceMaterializeResultViewModel>.Build(
                ResponseCode.InvalidPayloadOrOperation, bakabaseLocalizer.PathIsNotFound(model.Path));
        }

        // Asked before acting rather than caught after: merging deletes a resource, and the user
        // deserves to be told which one before that happens.
        var occupant = (await service.GetAllDbModels(r => r.Id != id))
            .FirstOrDefault(r => !string.IsNullOrEmpty(r.Path) &&
                                 string.Equals(r.Path, standardized, StringComparison.OrdinalIgnoreCase));

        if (occupant != null && !model.MergeIfOccupied)
        {
            var occupantResource = await service.Get(occupant.Id, ResourceAdditionalItem.DisplayName);
            return new SingletonResponse<ResourceMaterializeResultViewModel>(
                new ResourceMaterializeResultViewModel(false, null, occupant.Id,
                    occupantResource?.DisplayName, false));
        }

        var result = await materializationService.MaterializeAsync(id, standardized,
            new MaterializationOptions(MergeIfPathOwnedByAnotherResource: model.MergeIfOccupied),
            HttpContext.RequestAborted);

        return new SingletonResponse<ResourceMaterializeResultViewModel>(
            new ResourceMaterializeResultViewModel(true, result.Path, result.MergedResourceId, null,
                result.Merged));
    }

    [HttpPost("{id:int}/dematerialize")]
    [SwaggerOperation(OperationId = "DematerializeResource")]
    public async Task<BaseResponse> Dematerialize(int id)
    {
        // The files are not deleted — the resource simply stops claiming to have them, keeping its
        // identity, properties and name.
        await materializationService.DematerializeAsync(id, HttpContext.RequestAborted);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("placeholder")]
    [SwaggerOperation(OperationId = "CreatePlaceholderResources")]
    public async Task<ListResponse<ResourcePlaceholderResultViewModel>> CreatePlaceholders(
        [FromBody] ResourcePlaceholderInputModel model)
    {
        var results = new List<ResourcePlaceholderResultViewModel>();

        for (var i = 0; i < model.Items.Count; i++)
        {
            var item = model.Items[i];
            try
            {
                var result = await ResolveItem(placeholderResourceService, item, HttpContext.RequestAborted);
                results.Add(new ResourcePlaceholderResultViewModel(i, result.ResourceId, result.Created,
                    result.Name, null));
            }
            catch (Exception ex)
            {
                // One bad line must not cost the user the other nineteen.
                logger.LogWarning(ex, "[Placeholder] Item {Index} could not be resolved", i);
                results.Add(new ResourcePlaceholderResultViewModel(i, null, false, null, ex.Message));
            }
        }

        if (model.AcquireImmediately)
        {
            logger.LogInformation(
                "[Placeholder] Immediate acquisition was requested but the acquisition pipeline is not wired up yet; {Count} resources were created and left alone",
                results.Count);
        }

        return new ListResponse<ResourcePlaceholderResultViewModel>(results);
    }

    /// <summary>
    /// Picks the shape of one requested item. An explicit site identity wins; then an explicit shared link;
    /// then whatever the free-text field turns out to be, so a client can offer one box and let the
    /// user paste a name, a work id or a link into it.
    /// </summary>
    private static async Task<PlaceholderResourceResult> ResolveItem(IPlaceholderResourceService service,
        ResourcePlaceholderItemInputModel item, CancellationToken ct)
    {
        if (item.ThirdPartyId.HasValue && !string.IsNullOrWhiteSpace(item.ExternalId))
        {
            // Accepts the platform's page URL as well as a bare id.
            var key = ExternalIdentityParser.TryExtractFor(item.ThirdPartyId.Value, item.ExternalId, out var extracted)
                ? extracted
                : item.ExternalId;
            return await service.CreateOrMatchByExternalIdentity(item.ThirdPartyId.Value, key, ct: ct);
        }

        if (!string.IsNullOrWhiteSpace(item.SharedUrl))
        {
            return await service.CreateOrMatchBySharedUrl(item.SharedUrl, ct: ct);
        }

        var text = item.Title?.Trim();
        if (string.IsNullOrEmpty(text))
        {
            throw new ArgumentException("An item needs a title, an external identity or a shared link.");
        }

        if (ExternalIdentityParser.TryExtract(text, out var source, out var sourceKey))
        {
            return await service.CreateOrMatchByExternalIdentity(source, sourceKey, ct: ct);
        }

        if (Uri.TryCreate(text, UriKind.Absolute, out var uri) &&
            (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
        {
            return await service.CreateOrMatchBySharedUrl(text, ct: ct);
        }

        return await service.CreateByTitle(text, ct);
    }

    [HttpGet("paths")]
    [SwaggerOperation(OperationId = "SearchResourcePaths")]
    [RemoteAccessible]
    public async Task<ListResponse<ResourcePathInfoViewModel>> SearchPaths(string keyword)
    {
        var resources =
            await service.GetAll(
                x => x.Path != null && x.Path.Contains(keyword, StringComparison.OrdinalIgnoreCase),
                ResourceAdditionalItem.None);
        var viewModels = resources.Select(r => new ResourcePathInfoViewModel(r.Id, r.Path, r.FileName));

        return new ListResponse<ResourcePathInfoViewModel>(viewModels);
    }

    [HttpPut("{id:int}/cover")]
    [SwaggerOperation(OperationId = "SaveCover")]
    public async Task<BaseResponse> SaveCover(int id, [FromBody] ResourceCoverSaveInputModel model)
    {
        var data = Convert.FromBase64String(model.Base64String.Split(',')[1]);
        await service.SaveCover(id, data, model.SaveMode);
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("{id:int}/cover/candidates")]
    [SwaggerOperation(OperationId = "GetResourceCoverCandidates")]
    [RemoteAccessible]
    public async Task<ListResponse<string>> GetCoverCandidates(int id,
        [FromServices] IUserStoragePolicy storagePolicy, CancellationToken ct)
    {
        var resource = await service.Get(id, ResourceAdditionalItem.None);
        if (resource == null) return ListResponseBuilder<string>.NotFound;
        if (!resource.HasLocalPath || string.IsNullOrWhiteSpace(resource.Path))
            return new ListResponse<string>([]);
        storagePolicy.EnsurePathAllowed(resource.Path);
        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(resource.Path));
        if (!System.IO.File.Exists(root) && !Directory.Exists(root))
            return new ListResponse<string>([]);

        const int maxCandidates = 5000;
        var results = new List<string>();
        if (Directory.Exists(root))
        {
            var files = Directory.EnumerateFiles(root, "*", new EnumerationOptions
            {
                RecurseSubdirectories = true,
                IgnoreInaccessible = true,
                AttributesToSkip = FileAttributes.ReparsePoint
            });
            foreach (var file in files)
            {
                ct.ThrowIfCancellationRequested();
                if (!InternalOptions.ImageExtensions.Contains(Path.GetExtension(file),
                        StringComparer.OrdinalIgnoreCase)) continue;
                if (!storagePolicy.IsPathAllowed(file)) continue;
                results.Add(file.StandardizePath()!);
                if (results.Count >= maxCandidates) break;
            }
            results.Sort(StringComparer.OrdinalIgnoreCase);
        }
        else if (InternalOptions.ImageExtensions.Contains(Path.GetExtension(root), StringComparer.OrdinalIgnoreCase) &&
                 storagePolicy.IsPathAllowed(root))
        {
            results.Add(root.StandardizePath()!);
        }

        return new ListResponse<string>(results);
    }

    [HttpPut("{id:int}/cover/from-file")]
    [SwaggerOperation(OperationId = "SaveCoverFromFile")]
    [RemoteAccessible]
    public async Task<BaseResponse> SaveCoverFromFile(int id,
        [FromBody] ResourceCoverSaveFromFileInputModel model,
        [FromServices] IUserStoragePolicy storagePolicy, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(model?.FilePath) || model.FilePath.Length > 4096 ||
            !Enum.IsDefined(model.SaveMode))
            return BaseResponseBuilder.BuildBadRequest("Choose an image file from this resource.");

        var resource = await service.Get(id, ResourceAdditionalItem.None);
        if (resource == null) return BaseResponseBuilder.NotFound;
        if (!ManagedLibraryResourceFiles.IsWithin(resource, model.FilePath) || !System.IO.File.Exists(model.FilePath))
            return BaseResponseBuilder.BuildBadRequest("Choose an image file belonging to this resource.");
        if (!InternalOptions.ImageExtensions.Contains(Path.GetExtension(model.FilePath),
                StringComparer.OrdinalIgnoreCase))
            return BaseResponseBuilder.BuildBadRequest("Only image files can be used as a cover.");

        storagePolicy.EnsurePathAllowed(model.FilePath);
        var bytes = await System.IO.File.ReadAllBytesAsync(model.FilePath, ct);
        await service.SaveCover(id, bytes, model.SaveMode);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/files/delete")]
    [SwaggerOperation(OperationId = "DeleteResourceFiles")]
    [RemoteAccessible]
    public async Task<BaseResponse> DeleteResourceFiles(int id,
        [FromBody] ResourceDeleteFilesInputModel model,
        [FromServices] IUserStoragePolicy storagePolicy, CancellationToken ct)
    {
        if (model?.FilePaths is not { Length: > 0 and <= 100 })
            return BaseResponseBuilder.BuildBadRequest("Choose between 1 and 100 files to delete.");

        var resource = await service.Get(id, ResourceAdditionalItem.None);
        if (resource == null) return BaseResponseBuilder.NotFound;
        if (!resource.HasLocalPath || resource.IsFile || string.IsNullOrWhiteSpace(resource.Path) ||
            !Directory.Exists(resource.Path))
            return BaseResponseBuilder.BuildBadRequest("Files can only be deleted from a directory resource.");

        var root = Path.TrimEndingDirectorySeparator(Path.GetFullPath(resource.Path));
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        var targets = new List<string>(model.FilePaths.Length);
        foreach (var path in model.FilePaths)
        {
            if (string.IsNullOrWhiteSpace(path) || path.Length > 4096 ||
                !ManagedLibraryResourceFiles.IsWithin(resource, path))
                return BaseResponseBuilder.BuildBadRequest("Choose files belonging to this resource.");
            var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
            if (string.Equals(full, root, comparison) || !System.IO.File.Exists(full))
                return BaseResponseBuilder.BuildBadRequest("Choose existing files inside this resource.");
            storagePolicy.EnsureTreeMutationAllowed(full);
            targets.Add(full);
        }

        var errors = new List<string>();
        var deletedAny = false;
        foreach (var target in targets.Distinct(OperatingSystem.IsWindows()
                     ? StringComparer.OrdinalIgnoreCase
                     : StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            try
            {
                if (System.IO.File.Exists(target))
                {
                    FileUtils.Delete(target, false, true);
                    deletedAny = true;
                }
            }
            catch (Exception e)
            {
                errors.Add($"[{Path.GetFileName(target)}] {e.Message}");
            }
        }

        if (deletedAny)
        {
            await service.RefreshResourceCache(id, ct);
        }

        return errors.Count > 0
            ? BaseResponseBuilder.Build(ResponseCode.SystemError, string.Join(Environment.NewLine, errors))
            : BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/likes")]
    [SwaggerOperation(OperationId = "IncrementResourceLikeCount")]
    [RemoteAccessible]
    public Task<SingletonResponse<int>> IncrementLikeCount(int id) => ChangeLikeCount(id, reset: false);

    [HttpPost("{id:int}/likes/decrement")]
    [SwaggerOperation(OperationId = "DecrementResourceLikeCount")]
    [RemoteAccessible]
    public async Task<SingletonResponse<int>> DecrementLikeCount(int id) =>
        await service.DecrementLikeCount(id) is { } count
            ? new SingletonResponse<int> {Data = count}
            : SingletonResponseBuilder<int>.NotFound;

    [HttpDelete("{id:int}/likes")]
    [SwaggerOperation(OperationId = "ResetResourceLikeCount")]
    [RemoteAccessible]
    public Task<SingletonResponse<int>> ResetLikeCount(int id) => ChangeLikeCount(id, reset: true);

    private async Task<SingletonResponse<int>> ChangeLikeCount(int id, bool reset) =>
        await service.ChangeLikeCount(id, reset) is { } count
            ? new SingletonResponse<int> {Data = count}
            : SingletonResponseBuilder<int>.NotFound;

    [HttpPut("seen-in-list")]
    [SwaggerOperation(OperationId = "MarkResourcesSeenInList")]
    [RemoteAccessible]
    public async Task<BaseResponse> MarkSeenInList([FromBody] int[] ids, [FromQuery] Guid? listSessionId = null)
    {
        await service.MarkSeenInList(ids, listSessionId);
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("{id:int}/played-at")]
    [SwaggerOperation(OperationId = "MarkResourceAsNotPlayed")]
    [RemoteAccessible]
    public async Task<BaseResponse> MarkAsNotPlayed(int id)
    {
        await service.MarkAsNotPlayed(id);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Records that a resource was played, for playback the server did not start
    /// itself.
    /// <para>
    /// Launching a player through <c>/play-item</c> writes the history as a side
    /// effect, but playing in the browser never did — so watching something on a
    /// phone, or in the built-in player on the host, left no trace in "last played"
    /// or the history page. The player calls this when playback actually begins.
    /// </para>
    /// </summary>
    /// <param name="item">
    /// The file that was played, identifying which part of a multi-file resource it
    /// was. Optional; the resource's own timestamp is updated either way.
    /// </param>
    [HttpPost("{id:int}/played-at")]
    [SwaggerOperation(OperationId = "MarkResourceAsPlayed")]
    [RemoteAccessible]
    public async Task<BaseResponse> MarkAsPlayed(int id, [FromQuery] string? item)
    {
        await service.MarkPlayed(new Dictionary<int, string> {[id] = item ?? string.Empty});
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Records that several resources were played, one file each.
    /// </summary>
    /// <remarks>
    /// Batch play writes one history entry per resource, and a relay that started
    /// the players would otherwise make a request per resource for a selection that could
    /// run to hundreds.
    /// </remarks>
    [HttpPost("played-at/bulk")]
    [SwaggerOperation(OperationId = "MarkResourcesAsPlayed")]
    [RemoteAccessible]
    public async Task<BaseResponse> MarkManyAsPlayed([FromBody] MarkResourcesPlayedInputModel model)
    {
        var played = model.Items
            .GroupBy(i => i.ResourceId)
            .ToDictionary(g => g.Key, g => g.First().Item ?? string.Empty);

        if (played.Count > 0)
        {
            await service.MarkPlayed(played);
        }

        return BaseResponseBuilder.Ok;
    }


    [HttpGet("search/keyword-recommendation")]
    [SwaggerOperation(OperationId = "GetResourceSearchKeywordRecommendation")]
    public async Task<ListResponse<string>> GetResourceSearchKeywordRecommendation(string keyword,
        int maxCount = 10)
    {
        var keywords = new List<string>();
        var mediaLibraries = await mediaLibraryV2Service.GetAll(x => x.Name.Contains(keyword));
        keywords.AddRange(mediaLibraries.Select(ml => ml.Name).Distinct());

        var set = keywords.ToHashSet();

        if (keywords.Count < maxCount)
        {
            var pvs = await customPropertyValueService.GetAll(null, CustomPropertyValueAdditionalItem.BizValue,
                false);
            var propertyValuesGroups = pvs.GroupBy(d => d.PropertyId).ToDictionary(d => d.Key, d => d.ToArray());
            foreach (var (pId, values) in propertyValuesGroups)
            {
                var p = values[0].Property!.ToProperty();
                var psh = PropertySystem.Property.GetSearchHandler(p.Type);
                var filter = psh.BuildSearchFilterByKeyword(p, keyword);
                if (filter != null)
                {
                    foreach (var pv in values)
                    {
                        if (psh.IsMatch(pv.Value, filter.Operation, filter.DbValue))
                        {
                            var pd = PropertySystem.Property.GetDescriptor(p.Type);
                            var bizValue = pd.GetBizValue(p, filter.DbValue);
                            var svh = StandardValueSystem.GetHandler(p.Type.GetBizValueType());
                            var kw = svh.BuildDisplayValue(pv.BizValue);
                            if (kw.IsNotEmpty() && set.Add(kw))
                            {
                                keywords.Add(kw);
                            }

                            if (keywords.Count >= maxCount)
                            {
                                break;
                            }
                        }
                    }
                }
            }
        }

        return new ListResponse<string>(keywords);
    }

    #region Multi-Library Support

    /// <summary>
    /// Get all media library mappings for a resource
    /// </summary>
    [HttpGet("{id:int}/media-libraries")]
    [SwaggerOperation(OperationId = "GetResourceMediaLibraries")]
    [RemoteAccessible]
    public async Task<ListResponse<MediaLibraryResourceMapping>> GetResourceMediaLibraries(int id)
    {
        var mappings = await mappingService.GetByResourceId(id);
        return new ListResponse<MediaLibraryResourceMapping>(mappings);
    }

    /// <summary>
    /// Add a media library mapping to a resource
    /// </summary>
    [HttpPost("{id:int}/media-libraries/{mediaLibraryId:int}")]
    [SwaggerOperation(OperationId = "AddResourceMediaLibraryMapping")]
    public async Task<BaseResponse> AddResourceMediaLibraryMapping(int id, int mediaLibraryId)
    {
        // Verify the resource exists
        var resource = await service.Get(id, ResourceAdditionalItem.None);
        if (resource == null)
        {
            return BaseResponseBuilder.NotFound;
        }

        // Verify the media library exists
        var mediaLibrary = await mediaLibraryV2Service.Get(mediaLibraryId);
        if (mediaLibrary == null)
        {
            return BaseResponseBuilder.BuildBadRequest($"Media library {mediaLibraryId} not found");
        }

        await mappingService.EnsureMappings(id, new[] { mediaLibraryId });
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Remove a media library mapping from a resource
    /// </summary>
    [HttpDelete("{id:int}/media-libraries/{mediaLibraryId:int}")]
    [SwaggerOperation(OperationId = "RemoveResourceMediaLibraryMapping")]
    public async Task<BaseResponse> RemoveResourceMediaLibraryMapping(int id, int mediaLibraryId)
    {
        var mappings = await mappingService.GetByResourceId(id);
        var mapping = mappings.FirstOrDefault(m => m.MediaLibraryId == mediaLibraryId);
        if (mapping == null)
        {
            return BaseResponseBuilder.NotFound;
        }

        await mappingService.Delete(mapping.Id);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Replace all media library mappings for a resource
    /// </summary>
    [HttpPut("{id:int}/media-libraries")]
    [SwaggerOperation(OperationId = "ReplaceResourceMediaLibraryMappings")]
    public async Task<BaseResponse> ReplaceResourceMediaLibraryMappings(int id, [FromBody] ResourceMediaLibraryMappingInputModel model)
    {
        // Verify the resource exists
        var resource = await service.Get(id, ResourceAdditionalItem.None);
        if (resource == null)
        {
            return BaseResponseBuilder.NotFound;
        }

        // Verify all media libraries exist
        var mediaLibraries = await mediaLibraryV2Service.GetByKeys(model.MediaLibraryIds.ToArray());
        var foundIds = mediaLibraries.Select(m => m.Id).ToHashSet();
        var notFoundIds = model.MediaLibraryIds.Where(id => !foundIds.Contains(id)).ToList();
        if (notFoundIds.Any())
        {
            return BaseResponseBuilder.BuildBadRequest($"Media libraries not found: {string.Join(", ", notFoundIds)}");
        }

        await mappingService.ReplaceMappings(id, model.MediaLibraryIds);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Bulk add media library mappings to multiple resources
    /// </summary>
    [HttpPost("bulk/media-libraries")]
    [SwaggerOperation(OperationId = "BulkAddResourceMediaLibraryMappings")]
    public async Task<BaseResponse> BulkAddMediaLibraryMappings([FromBody] BulkResourceMediaLibraryMappingInputModel model)
    {
        // Verify all resources exist
        var resources = await service.GetByKeys(model.ResourceIds.ToArray());
        if (resources.Count != model.ResourceIds.Count)
        {
            var foundIds = resources.Select(r => r.Id).ToHashSet();
            var notFoundIds = model.ResourceIds.Where(id => !foundIds.Contains(id)).ToList();
            return BaseResponseBuilder.BuildBadRequest($"Resources not found: {string.Join(", ", notFoundIds)}");
        }

        // Verify all media libraries exist
        var mediaLibraries = await mediaLibraryV2Service.GetByKeys(model.MediaLibraryIds.ToArray());
        var foundMlIds = mediaLibraries.Select(m => m.Id).ToHashSet();
        var notFoundMlIds = model.MediaLibraryIds.Where(id => !foundMlIds.Contains(id)).ToList();
        if (notFoundMlIds.Any())
        {
            return BaseResponseBuilder.BuildBadRequest($"Media libraries not found: {string.Join(", ", notFoundMlIds)}");
        }

        foreach (var resourceId in model.ResourceIds)
        {
            await mappingService.EnsureMappings(resourceId, model.MediaLibraryIds);
        }

        return BaseResponseBuilder.Ok;
    }

    #endregion

    #region Source Links & Conflict Resolution

    /// <summary>
    /// Get source links for a resource
    /// </summary>
    [HttpGet("{id:int}/source-links")]
    [SwaggerOperation(OperationId = "GetResourceSourceLinks")]
    [RemoteAccessible]
    public async Task<ListResponse<ResourceSourceLink>> GetResourceSourceLinks(int id)
    {
        var sourceLinkService = HttpContext.RequestServices.GetRequiredService<IResourceSourceLinkService>();
        var links = await sourceLinkService.GetByResourceId(id);
        return new ListResponse<ResourceSourceLink>(links);
    }

    /// <summary>
    /// Get conflicting resources for a given resource.
    /// Conflicting resources share source links but are not the same resource.
    /// </summary>
    [HttpGet("{id:int}/conflicts")]
    [SwaggerOperation(OperationId = "GetResourceConflicts")]
    [RemoteAccessible]
    public async Task<ListResponse<Resource>> GetResourceConflicts(int id,
        ResourceAdditionalItem additionalItems = ResourceAdditionalItem.All)
    {
        var conflictIds = await service.GetConflictingResourceIds(id);
        if (conflictIds.Count == 0)
        {
            return new ListResponse<Resource>([]);
        }

        var resources = await service.GetByKeys(conflictIds.ToArray(), additionalItems);
        return new ListResponse<Resource>(resources);
    }

    /// <summary>
    /// Merge multiple resources into one target resource.
    /// </summary>
    [HttpPost("merge")]
    [SwaggerOperation(OperationId = "MergeResources")]
    [ProductEvent("resource_merged", "resources")]
    public async Task<BaseResponse> MergeResources([FromBody] ResourceMergeInputModel model)
    {
        var targetResource = await service.Get(model.TargetResourceId);
        if (targetResource == null)
        {
            return BaseResponseBuilder.BuildBadRequest($"Target resource {model.TargetResourceId} not found");
        }

        await service.MergeResources(model);
        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// Archive / upload a file from a paired peer (e.g., mobile local node) into this server's
    /// managed mobile inbox and register it as a Resource (optionally mapped to a MediaLibraryV2).
    /// Management-level (not [RemoteAccessible]): requires host loopback or a paired device.
    /// </summary>
    [HttpPost("archive-upload")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(512L * 1024 * 1024)]
    [SwaggerOperation(OperationId = "ArchiveUploadResource")]
    public async Task<SingletonResponse<ResourceArchiveUploadResultViewModel>> ArchiveUpload(
        Microsoft.AspNetCore.Http.IFormFile file,
        [FromForm] int? mediaLibraryId = null,
        [FromForm] string? subFolder = null,
        [FromServices] IFileManager? fileManager = null)
    {
        if (file == null || file.Length == 0)
        {
            return SingletonResponseBuilder<ResourceArchiveUploadResultViewModel>.BuildBadRequest("File is empty.");
        }

        const long maxArchiveBytes = 512L * 1024 * 1024;
        if (file.Length > maxArchiveBytes)
        {
            return SingletonResponseBuilder<ResourceArchiveUploadResultViewModel>.BuildBadRequest(
                "File exceeds the 512 MiB archive upload limit.");
        }

        if (mediaLibraryId.HasValue && await mediaLibraryV2Service.Get(mediaLibraryId.Value) == null)
        {
            return SingletonResponseBuilder<ResourceArchiveUploadResultViewModel>.BuildBadRequest(
                $"Media library {mediaLibraryId.Value} not found.");
        }

        fileManager ??= HttpContext.RequestServices.GetRequiredService<IFileManager>();
        var rawName = Path.GetFileName(file.FileName ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(rawName))
        {
            rawName = $"mobile-upload-{DateTime.UtcNow:yyyyMMddHHmmss}.bin";
        }
        var invalidChars = Path.GetInvalidFileNameChars();
        var safeFileName = new string(rawName.Select(c => invalidChars.Contains(c) ? '_' : c).ToArray());
        if (safeFileName.Length > 180)
        {
            var ext = Path.GetExtension(safeFileName);
            safeFileName = safeFileName[..Math.Max(1, 180 - ext.Length)] + ext;
        }

        var safeFolder = "inbox";
        if (!string.IsNullOrWhiteSpace(subFolder))
        {
            var cleaned = new string(subFolder.Trim()
                .Where(c => !invalidChars.Contains(c) && c != '/' && c != '\\' && c != '.')
                .Take(64)
                .ToArray()).Trim();
            if (!string.IsNullOrWhiteSpace(cleaned))
            {
                safeFolder = cleaned;
            }
        }

        var targetDir = fileManager.BuildAbsolutePath("mobile-inbox", safeFolder);
        Directory.CreateDirectory(targetDir);
        var candidate = Path.Combine(targetDir, safeFileName);
        if (System.IO.File.Exists(candidate))
        {
            var stem = Path.GetFileNameWithoutExtension(safeFileName);
            var ext = Path.GetExtension(safeFileName);
            candidate = Path.Combine(targetDir, $"{stem}_{DateTime.UtcNow:yyyyMMddHHmmss}_{Guid.NewGuid():N}"[..Math.Min(180, stem.Length + 26)] + ext);
        }

        await using (var fs = new FileStream(candidate, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, true))
        {
            await file.CopyToAsync(fs, HttpContext.RequestAborted);
        }

        var standardizedPath = candidate.StandardizePath()!;
        var now = DateTime.Now;
        var resource = new Resource
        {
            Path = standardizedPath,
            IsFile = true,
            CreatedAt = now,
            UpdatedAt = now,
            FileCreatedAt = now,
            FileModifiedAt = now
        };
        await service.AddOrPutRange([resource]);
        var saved = (await service.GetAll(x => x.Path == standardizedPath, ResourceAdditionalItem.None)).FirstOrDefault();
        var resourceId = saved?.Id ?? resource.Id;
        if (resourceId > 0 && mediaLibraryId.HasValue)
        {
            await mappingService.EnsureMappings(resourceId, [mediaLibraryId.Value]);
        }

        return new SingletonResponse<ResourceArchiveUploadResultViewModel>(
            new ResourceArchiveUploadResultViewModel(resourceId, standardizedPath, mediaLibraryId));
    }

    #endregion
}

/// <summary>
/// Result of archiving a file from a paired peer node into this server's managed inbox.
/// </summary>
public sealed record ResourceArchiveUploadResultViewModel(int ResourceId, string SavedPath, int? MediaLibraryId);

/// <summary>
/// Input model for bulk resource media library mapping
/// </summary>
public class BulkResourceMediaLibraryMappingInputModel
{
    /// <summary>
    /// Resource IDs to add mappings to
    /// </summary>
    public List<int> ResourceIds { get; set; } = new();

    /// <summary>
    /// Media library IDs to associate with the resources
    /// </summary>
    public List<int> MediaLibraryIds { get; set; } = new();
}
