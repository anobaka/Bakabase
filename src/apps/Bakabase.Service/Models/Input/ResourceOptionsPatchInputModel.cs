using System.Collections.Generic;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Service.Models.Input
{
    public class ResourceOptionsPatchInputModel
    {
        public AdditionalCoverDiscoveringSource[]? AdditionalCoverDiscoveringSources { get; set; }
        public ResourceOptions.CoverOptionsModel? CoverOptions { get; set; }
        public PropertyValueScope[]? PropertyValueScopePriority { get; set; }
        public ResourcePropertyValueScopePreferencePutInputModel? PropertyScopePreference { get; set; }
        public ResourceSearchInputModel? SearchCriteria { get; set; }
        public ResourceOptions.SynchronizationOptionsModel? SynchronizationOptions { get; set; }
        public List<ResourceOptions.ResourceFilter>? RecentFilters { get; set; }
        public bool? KeepResourcesOnPathChange { get; set; }
        public bool? DeleteKeepResourceMarkers { get; set; }
    }
}
