using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Property;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.Property.Extensions;
using Bakabase.Modules.Search.Models.Db;
using Bakabase.Modules.StandardValue.Extensions;

namespace Bakabase.Modules.Search.Extensions;

public static class ResourceSearchExtensions
{
    /// <summary>
    /// Convert ResourceSearch domain model to ResourceSearchDbModel
    /// </summary>
    public static ResourceSearchDbModel ToDbModel(this ResourceSearch model)
    {
        return new ResourceSearchDbModel
        {
            Owner = model.Owner,
            DeviceIds = model.DeviceIds,
            Group = model.Group?.ToDbModel(),
            Keyword = null, // Keyword is handled separately during search
            Tags = model.Tags,
            Page = model.PageIndex,
            PageSize = model.PageSize,
            Orders = null // Orders are not stored
        };
    }

    /// <summary>
    /// Convert ResourceSearchDbModel to ResourceSearch domain model
    /// </summary>
    public static Task<ResourceSearch> ToDomainModel(this ResourceSearchDbModel dbModel, IPropertyService propertyService) =>
        dbModel.ToDomainModel(propertyService, expandKeyword: false);

    public static async Task<ResourceSearch> ToDomainModel(
        this ResourceSearchDbModel dbModel,
        IPropertyService propertyService, bool expandKeyword)
    {
        Dictionary<PropertyPool, Dictionary<int, Abstractions.Models.Domain.Property>>? propertyMap = null;
        var pools = dbModel.Group?.ExtractFilters().Where(f => f.IsValid())
            .Aggregate(default(PropertyPool), (current, filter) => current | filter.PropertyPool!.Value) ?? default;
        if (expandKeyword && !string.IsNullOrEmpty(dbModel.Keyword)) pools |= PropertyPool.Internal | PropertyPool.Custom;
        if (pools != default)
            propertyMap = (await propertyService.GetProperties(pools)).GroupBy(p => p.Pool)
                .ToDictionary(group => group.Key, group => group.ToDictionary(p => p.Id));

        var search = dbModel.ToDomainModel(propertyMap);
        if (expandKeyword && !string.IsNullOrEmpty(dbModel.Keyword))
            search.Group = WithKeyword(search.Group, dbModel.Keyword, propertyMap!);
        return search;
    }

    // A keyword searches the filename or a searchable custom property. Explicit conditions
    // still have to match separately. Keep this expansion out of saved comparison definitions.
    public static ResourceSearchFilterGroup? WithKeyword(ResourceSearchFilterGroup? explicitGroup, string? keyword,
        IReadOnlyDictionary<PropertyPool, Dictionary<int, Abstractions.Models.Domain.Property>> properties)
    {
        if (string.IsNullOrEmpty(keyword)) return explicitGroup;
        var filters = new List<ResourceSearchFilter>
        {
            new() { DbValue = keyword, Operation = SearchOperation.Contains, PropertyPool = PropertyPool.Internal,
                PropertyId = (int)InternalProperty.Filename, Property = properties[PropertyPool.Internal][(int)InternalProperty.Filename] }
        };
        if (properties.TryGetValue(PropertyPool.Custom, out var custom))
            foreach (var property in custom.Values)
                if (PropertySystem.Property.TryGetSearchHandler(property.Type)?.BuildSearchFilterByKeyword(property, keyword) is { } filter)
                    filters.Add(filter);
        var keywordGroup = new ResourceSearchFilterGroup { Combinator = SearchCombinator.Or, Filters = filters };
        return explicitGroup == null ? keywordGroup : new ResourceSearchFilterGroup
            { Combinator = SearchCombinator.And, Groups = [explicitGroup, keywordGroup] };
    }

    /// <summary>
    /// Convert ResourceSearchDbModel to ResourceSearch domain model with pre-fetched property map
    /// </summary>
    public static ResourceSearch ToDomainModel(
        this ResourceSearchDbModel dbModel,
        Dictionary<PropertyPool, Dictionary<int, Abstractions.Models.Domain.Property>>? propertyMap)
    {
        if (dbModel.Owner != null || dbModel.DeviceIds != null ||
            dbModel.Group?.ExtractFilters().Any(filter => filter.Owner != null) == true)
            throw new ArgumentException("Device-scoped search criteria must be resolved for their owner before execution.");
        ResourceSearchFilterGroup? group = null;

        if (dbModel.Group != null && propertyMap != null)
        {
            group = dbModel.Group.ToDomainModel(propertyMap);
        }

        return new ResourceSearch
        {
            Group = group,
            Tags = dbModel.Tags,
            PageIndex = dbModel.Page,
            PageSize = dbModel.PageSize
        };
    }

    public static ResourceSearchFilterDbModel ToDbModel(this ResourceSearchFilter model)
    {
        // Use the operation-aware property type for serialization.
        // e.g., SingleChoice with In operation needs MultipleChoice value type (List<string>),
        // not SingleChoice value type (string).
        var psh = PropertySystem.Property.TryGetSearchHandler(model.Property.Type);
        var asType = psh?.SearchOperations.GetValueOrDefault(model.Operation)?.AsType ?? model.Property.Type;

        return new ResourceSearchFilterDbModel
        {
            Owner = model.Owner,
            Value = model.DbValue?.SerializeAsStandardValue(asType.GetDbValueType()),
            Operation = model.Operation,
            PropertyId = model.PropertyId,
            PropertyPool = model.PropertyPool,
            Position = model.Position,
            Disabled = model.Disabled
        };
    }

    public static ResourceSearchFilterGroupDbModel ToDbModel(this ResourceSearchFilterGroup model)
    {
        return new ResourceSearchFilterGroupDbModel
        {
            Filters = model.Filters?.Select(f => f.ToDbModel()).ToList(),
            Groups = model.Groups?.Select(g => g.ToDbModel()).ToList(),
            Combinator = model.Combinator,
            Position = model.Position,
            Disabled = model.Disabled
        };
    }

    public static bool IsValid(this ResourceSearchFilterDbModel filter)
    {
        return filter is {PropertyId: not null, PropertyPool: not null, Operation: not null};
    }

    public static ResourceSearchFilterGroup? ToDomainModel(this ResourceSearchFilterGroupDbModel group,
        Dictionary<PropertyPool, Dictionary<int, Abstractions.Models.Domain.Property>> propertyMap)
    {
        var filters = group.Filters?.Select(f =>
        {
            if (!f.IsValid())
            {
                return null;
            }

            var property = propertyMap.GetValueOrDefault(f.PropertyPool!.Value)
                ?.GetValueOrDefault(f.PropertyId!.Value);
            if (property == null)
            {
                return null;
            }

            // Use the operation-aware property type for deserialization.
            // e.g., SingleChoice with In operation stores MultipleChoice value type (List<string>).
            var psh = PropertySystem.Property.TryGetSearchHandler(property.Type);
            var asType = psh?.SearchOperations.GetValueOrDefault(f.Operation!.Value)?.AsType ?? property.Type;

            return new ResourceSearchFilter
            {
                DbValue = f.Value?.DeserializeAsStandardValue(asType.GetDbValueType()),
                Operation = f.Operation!.Value,
                Property = property,
                PropertyId = f.PropertyId!.Value,
                PropertyPool = f.PropertyPool!.Value,
                Position = f.Position,
                Disabled = f.Disabled
            };
        }).OfType<ResourceSearchFilter>().ToList();

        var groups = group.Groups?.Select(g => g.ToDomainModel(propertyMap)).OfType<ResourceSearchFilterGroup>()
            .ToList();

        if (filters?.Any() == true || groups?.Any() == true)
        {
            return new ResourceSearchFilterGroup
            {
                Combinator = group.Combinator,
                Filters = filters,
                Groups = groups,
                Position = group.Position,
                Disabled = group.Disabled

            };
        }

        return null;
    }
}