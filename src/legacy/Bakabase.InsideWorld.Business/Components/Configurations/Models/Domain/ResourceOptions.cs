using System;
using System.Collections.Generic;
using System.Linq;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.Modules.Search.Models.Db;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions.Slots;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Doc.Swagger;

namespace Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain
{
    [Options]
    [SwaggerCustomModel]
    public record ResourceOptions
    {
        public DateTime LastSyncDt { get; set; }
        public DateTime LastNfoGenerationDt { get; set; }
        public ResourceSearchDbModel? LastSearchV2 { get; set; }
        public CoverOptionsModel CoverOptions { get; set; } = new();
        public bool HideChildren { get; set; }
        public PropertyValueScope[] PropertyValueScopePriority { get; set; } = [];
        // The same (All, 0) key as the resource editor stores an explicit global list.
        // Legacy numeric orders still expand omitted sources until exclusions are saved.
        public Dictionary<string, PropertyValueScopePriority[]> PropertyScopePriorities { get; set; } = [];

        public static string ScopeKey(PropertyPool pool, int id) => $"{(int)pool}-{id}";

        public static readonly string GlobalScopeKey = ScopeKey(PropertyPool.All, 0);

        public void SetGlobalOrder(PropertyValueScope[] order)
        {
            PropertyValueScopePriority = order.Distinct().ToArray();
            if (!PropertyScopePriorities.ContainsKey(GlobalScopeKey)) return;
            var updated = new Dictionary<string, PropertyValueScopePriority[]>(PropertyScopePriorities);
            updated.Remove(GlobalScopeKey);
            PropertyScopePriorities = updated;
        }

        public static bool ValidPropertyOrder(ResourcePropertyValueScopePreferencePutInputModel input,
            IProviderSlotRegistry? slots = null)
        {
            if (input.PropertyPool == PropertyPool.All)
            {
                if (input.PropertyId != 0) return false;
            }
            else if (input.PropertyPool == PropertyPool.Reserved)
            {
                if (!Enum.IsDefined((Bakabase.Abstractions.Models.Domain.Constants.ReservedProperty)input.PropertyId)) return false;
            }
            else if (input.PropertyPool != PropertyPool.Custom || input.PropertyId <= 0) return false;
            var priorities = input.Priorities;
            return priorities == null || (priorities.Length <= 32 &&
                priorities.All(p => p != null && (Enum.IsDefined(p.Scope) ||
                    slots?.GetAllSlots(ProviderSlotKind.PropertyValueScope).Any(s => s.SlotId == (int)p.Scope) == true)) &&
                priorities.DistinctBy(p => p.Scope).Count() == priorities.Length);
        }

        public void SetPropertyOrder(ResourcePropertyValueScopePreferencePutInputModel input)
        {
            var key = ScopeKey(input.PropertyPool, input.PropertyId);
            if (key == GlobalScopeKey)
                PropertyValueScopePriority = input.Priorities?.Select(p => p.Scope).ToArray() ?? [];
            var updated = new Dictionary<string, PropertyValueScopePriority[]>(PropertyScopePriorities);
            if (input.Priorities is { Length: > 0 }) updated[key] = input.Priorities;
            else updated.Remove(key);
            PropertyScopePriorities = updated;
        }

        public AdditionalCoverDiscoveringSource[] AdditionalCoverDiscoveringSources { get; set; } = [];
        public List<SavedSearch> SavedSearches { get; set; } = [];
        public int[]? IdsOfMediaLibraryRecentlyMovedTo { get; set; }
        public List<ResourceFilter> RecentFilters { get; set; } = [];
        public SynchronizationOptionsModel? SynchronizationOptions { get; set; } = new();
        /// <summary>
        /// When enabled, keep original resource identity when the folder path changes
        /// by writing a bakabase.json file containing the resource id and reusing it on next sync.
        /// </summary>
        public bool KeepResourcesOnPathChange { get; set; }

        /// <summary>
        /// Build a new SavedSearch with an empty Name. The frontend derives a
        /// display name from the current filter values; when nothing is
        /// available it falls back to a localized "Search N" placeholder.
        /// </summary>
        public SavedSearch BuildNewSavedSearch(string? id, ResourceSearchDbModel? search, FilterDisplayMode displayMode = FilterDisplayMode.Simple, string? color = null)
        {
            id ??= Guid.NewGuid().ToString("N")[..6];
            var ss = SavedSearches.FirstOrDefault(x => x.Id == id);
            if (ss != null)
            {
                return ss;
            }

            search ??= new ResourceSearchDbModel { Page = 1, PageSize = 50 };

            return new SavedSearch { Id = id, Search = search, DisplayMode = displayMode, Color = color };
        }

        public record ResourceFilter
        {
            public PropertyPool PropertyPool { get; set; }
            public int PropertyId { get; set; }
            public SearchOperation Operation { get; set; }
            /// <summary>
            /// Serialized
            /// </summary>
            public string? DbValue { get; set; }
        }

        public void AddIdOfMediaLibraryRecentlyMovedTo(int id)
        {
            const int capacity = 5;

            IdsOfMediaLibraryRecentlyMovedTo ??= [];
            var ids = IdsOfMediaLibraryRecentlyMovedTo.Where(x => x != id).ToList();
            ids.Insert(0, id);
            IdsOfMediaLibraryRecentlyMovedTo = ids.Take(capacity).ToArray();
        }

        public void AddRecentFilter(ResourceFilter filter)
        {
            const int capacity = 20;

            RecentFilters ??= [];
            
            // Remove any existing identical filter (based on PropertyPool, PropertyId, Operation, and Value)
            var existingFilters = RecentFilters.Where(f => 
                f.PropertyPool == filter.PropertyPool &&
                f.PropertyId == filter.PropertyId &&
                f.Operation == filter.Operation &&
                f.DbValue == filter.DbValue).ToList();
            
            foreach (var existing in existingFilters)
            {
                RecentFilters.Remove(existing);
            }
            
            // Add the new filter at the beginning
            RecentFilters.Insert(0, filter);
            
            // Keep only the most recent 20 filters
            if (RecentFilters.Count > capacity)
            {
                RecentFilters = RecentFilters.Take(capacity).ToList();
            }
        }

        public record CoverOptionsModel
        {
            public CoverSaveMode? SaveMode { get; set; }
        }

        public record SavedSearch
        {
            public string Id { get; set; } = Guid.NewGuid().ToString("N")[..6];
            public ResourceSearchDbModel Search { get; set; } = null!;
            public string Name { get; set; } = string.Empty;
            public FilterDisplayMode DisplayMode { get; set; } = FilterDisplayMode.Simple;
            public string? Color { get; set; }
        }

        public record SynchronizationOptionsModel
        {
            /// <summary>
            /// When enabled, path marks will be synced immediately when created or modified.
            /// When disabled, marks will be collected and synced manually or during the next sync operation.
            /// </summary>
            public bool? SyncMarksImmediately { get; set; } = true;
        }
    }
}