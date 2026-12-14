using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Property.Abstractions.Components;
using Bakabase.TestKit.Utils;
using Bootstrap.Components.Configuration.Abstractions;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Tests;

[TestClass]
public sealed class ResourceProfileScopePriorityTests
{
    [DataTestMethod]
    [DataRow("partial", PropertyValueScope.Manual)]
    [DataRow("explicit", PropertyValueScope.Synchronization)]
    [DataRow("default", PropertyValueScope.Manual)]
    public async Task LoadedValueOrderMatchesOriginalGlobalScopeResolution(string configuration,
        PropertyValueScope expectedFirst)
    {
        var services = await TestServiceBuilder.BuildServiceProvider();
        services.GetRequiredService<IBOptionsManager<ResourceOptions>>().Value.PropertyValueScopePriority =
            configuration switch
            {
                "partial" => [PropertyValueScope.Synchronization],
                "explicit" => [PropertyValueScope.Synchronization, PropertyValueScope.Manual],
                _ => []
            };
        var resourceId = (await services.GetRequiredService<IPlaceholderResourceService>()
            .CreateByTitle("Manual title")).ResourceId;
        await services.GetRequiredService<IReservedPropertyValueService>().Add(new ReservedPropertyValue
            {ResourceId = resourceId, Scope = (int)PropertyValueScope.Synchronization, Name = "Synced title"});

        var resource = (await services.GetRequiredService<IResourceService>()
            .Get(resourceId, ResourceAdditionalItem.Properties))!;
        var values = resource.Properties![(int)PropertyPool.Reserved][(int)ReservedProperty.Name].Values!;
        Assert.AreEqual((int)expectedFirst, values[0].Scope,
            "Owner-sorted metadata must preserve the original UI rule, including inserting omitted Manual first.");
        Assert.AreEqual(services.GetRequiredService<IPropertyValueScopeResolver>()
            .Resolve(resource, PropertyPool.Reserved, (int)ReservedProperty.Name)!.BizValue, values[0].BizValue);
    }

    [TestMethod]
    public async Task GlobalPropertyOrderAppliesAcrossResourcesAndResetLeavesUnrelatedRulesUntouched()
    {
        var services = await TestServiceBuilder.BuildServiceProvider();
        var options = services.GetRequiredService<IBOptionsManager<ResourceOptions>>().Value;
        var placeholders = services.GetRequiredService<IPlaceholderResourceService>();
        var values = services.GetRequiredService<IReservedPropertyValueService>();
        var first = (await placeholders.CreateByTitle("First")).ResourceId;
        var second = (await placeholders.CreateByTitle("Second")).ResourceId;
        foreach (var id in new[] {first, second})
            await values.Add(new ReservedPropertyValue
                {ResourceId = id, Scope = (int)PropertyValueScope.Bangumi, Name = $"Site {id}"});
        var resources = services.GetRequiredService<IResourceService>();
        const int nameId = (int)ReservedProperty.Name;
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.Reserved, PropertyId = nameId,
            Priorities = [new() {Scope = PropertyValueScope.Bangumi, FallbackOnEmpty = true}]});
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.Custom, PropertyId = nameId,
            Priorities = [new() {Scope = PropertyValueScope.Manual}]});
        var loaded = await resources.GetByKeys([first, second], ResourceAdditionalItem.Properties);
        Assert.AreEqual(2, loaded.Count);
        foreach (var resource in loaded)
        {
            Assert.AreEqual($"Site {resource.Id}",
                resource.Properties![(int)PropertyPool.Reserved][nameId].Values![0].BizValue);
            Assert.IsNull(resource.ScopePreferences);
        }
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.Reserved, PropertyId = nameId, Priorities = []});
        Assert.AreEqual("First", (await resources.Get(first, ResourceAdditionalItem.Properties))!
            .Properties![(int)PropertyPool.Reserved][nameId].Values![0].BizValue);
        Assert.IsTrue(options.PropertyScopePriorities.ContainsKey(ResourceOptions.ScopeKey(PropertyPool.Custom, nameId)));
    }

    [TestMethod]
    public async Task ResourceDefaultIsIsolatedAndResetKeepsIndividualRules()
    {
        var services = await TestServiceBuilder.BuildServiceProvider();
        var resources = services.GetRequiredService<IResourceService>();
        var placeholders = services.GetRequiredService<IPlaceholderResourceService>();
        var first = (await placeholders.CreateByTitle("First")).ResourceId;
        var other = (await placeholders.CreateByTitle("Other")).ResourceId;
        var values = services.GetRequiredService<IReservedPropertyValueService>();
        foreach (var id in new[] {first, other})
            await values.Add(new ReservedPropertyValue
                {ResourceId = id, Scope = (int)PropertyValueScope.Bangumi, Name = "From Bangumi"});
        var preferences = services.GetRequiredService<IPropertyValueScopePreferenceService>();
        await preferences.Upsert(new PropertyValueScopePreference
        {
            ResourceId = first, PropertyPool = PropertyPool.Reserved, PropertyId = (int)ReservedProperty.Rating,
            Priorities = [new() {Scope = PropertyValueScope.Manual}]
        });
        await preferences.Upsert(new PropertyValueScopePreference
        {
            ResourceId = first, PropertyPool = PropertyPool.All, PropertyId = 0,
            Priorities = [new() {Scope = PropertyValueScope.Bangumi, FallbackOnEmpty = true}]
        });

        async Task<object?> FirstName(int id) => (await resources.Get(id, ResourceAdditionalItem.Properties))!
            .Properties![(int)PropertyPool.Reserved][(int)ReservedProperty.Name].Values![0].BizValue;
        Assert.AreEqual("From Bangumi", await FirstName(first));
        Assert.AreEqual("Other", await FirstName(other));
        await preferences.Delete(first, PropertyPool.All, 0);
        Assert.AreEqual("First", await FirstName(first));
        Assert.AreEqual((int)ReservedProperty.Rating, (await preferences.GetByResourceIds([first])).Single().PropertyId);
    }

    [TestMethod]
    public async Task LoadedProfileOrderFallsBackToNormalizedGlobalOrder()
    {
        var services = await TestServiceBuilder.BuildServiceProvider();
        services.GetRequiredService<IBOptionsManager<ResourceOptions>>().Value.PropertyValueScopePriority =
            [PropertyValueScope.Synchronization, PropertyValueScope.Manual];
        var resourceId = (await services.GetRequiredService<IPlaceholderResourceService>()
            .CreateByTitle("Manual title")).ResourceId;
        var reserved = services.GetRequiredService<IReservedPropertyValueService>();
        await reserved.Add(new ReservedPropertyValue
            {ResourceId = resourceId, Scope = (int)PropertyValueScope.Synchronization, Name = "Synced title"});
        await reserved.Add(new ReservedPropertyValue
            {ResourceId = resourceId, Scope = (int)PropertyValueScope.Av, Name = ""});
        await services.GetRequiredService<IResourceProfileService>().Add("Empty preferred scope", "{}", null,
            null, null, null, new ResourceProfilePropertyOptions
            {
                Properties = [new()
                    {Pool = PropertyPool.Reserved, Id = (int)ReservedProperty.Name, ScopePriority = [PropertyValueScope.Av]}]
            }, 10);
        await services.GetRequiredService<IResourceProfileIndexService>().RebuildAsync(null, CancellationToken.None);

        var resource = (await services.GetRequiredService<IResourceService>()
            .Get(resourceId, ResourceAdditionalItem.Properties))!;
        var values = resource.Properties![(int)PropertyPool.Reserved][(int)ReservedProperty.Name].Values!;
        CollectionAssert.AreEqual(new[]
        {
            (int)PropertyValueScope.Av, (int)PropertyValueScope.Synchronization, (int)PropertyValueScope.Manual
        }, values.Select(v => v.Scope).ToArray());
        Assert.AreEqual("Synced title", services.GetRequiredService<IPropertyValueScopeResolver>()
            .Resolve(resource, PropertyPool.Reserved, (int)ReservedProperty.Name)!.BizValue,
            "An empty profile scope falls back to the owner's global priority, not insertion order.");
    }

    [TestMethod]
    public async Task LoadedPropertiesCarryOnlyTheirEffectiveProfilesScopeOrderWithoutFakingResourceOverrides()
    {
        var services = await TestServiceBuilder.BuildServiceProvider();
        var resourceId = (await services.GetRequiredService<IPlaceholderResourceService>()
            .CreateByTitle("Manual title")).ResourceId;
        await services.GetRequiredService<IReservedPropertyValueService>().Add(new ReservedPropertyValue
            {ResourceId = resourceId, Scope = (int)PropertyValueScope.Av, Name = "Profile title"});
        var profiles = services.GetRequiredService<IResourceProfileService>();
        var nameTemplate = "{" + services.GetRequiredService<IPropertyLocalizer>().BuiltinPropertyName(ResourceProperty.Name) + "}";
        await profiles.Add("Low priority", "{}", nameTemplate, null, null, null,
            new ResourceProfilePropertyOptions
            {
                Properties =
                [new() {Pool = PropertyPool.Reserved, Id = (int)ReservedProperty.Name, ScopePriority = [PropertyValueScope.Manual]},
                    new() {Pool = PropertyPool.Reserved, Id = (int)ReservedProperty.Introduction, ScopePriority = [PropertyValueScope.Av]}]
            }, 10);
        await profiles.Add("High priority", "{}", null, null, null, null,
            new ResourceProfilePropertyOptions
            {
                Properties =
                [new() {Pool = PropertyPool.Reserved, Id = (int)ReservedProperty.Name, ScopePriority = [PropertyValueScope.Av]},
                    // The same numeric ID in a different pool must not affect the reserved property.
                    new() {Pool = PropertyPool.Custom, Id = (int)ReservedProperty.Rating, ScopePriority = [PropertyValueScope.Av]}]
            }, 20);
        await services.GetRequiredService<IResourceProfileIndexService>().RebuildAsync(null, CancellationToken.None);

        var resources = services.GetRequiredService<IResourceService>();
        var resource = (await resources.Get(resourceId, ResourceAdditionalItem.DisplayName))!;
        var reserved = resource.Properties![(int)PropertyPool.Reserved];
        CollectionAssert.AreEqual(new[] {PropertyValueScope.Av}, reserved[(int)ReservedProperty.Name].ProfileScopePriority);
        Assert.IsNull(reserved[(int)ReservedProperty.Rating].ProfileScopePriority);
        Assert.IsNull(reserved[(int)ReservedProperty.Introduction].ProfileScopePriority,
            "A lower priority profile's property block must not be merged into the selected block.");
        Assert.IsFalse(resource.ScopePreferences?.Any() == true);
        Assert.AreEqual("Profile title", resource.DisplayName,
            "Display-name templates must use the same profile scope priority as the property display.");

        var preferences = services.GetRequiredService<IPropertyValueScopePreferenceService>();
        await preferences.Upsert(new PropertyValueScopePreference
        {
            ResourceId = resourceId, PropertyPool = PropertyPool.Reserved, PropertyId = (int)ReservedProperty.Name,
            Priorities = [new() {Scope = PropertyValueScope.Manual, FallbackOnEmpty = false}]
        });
        var overridden = (await resources.Get(resourceId, ResourceAdditionalItem.DisplayName))!;
        Assert.AreEqual("Manual title", overridden.DisplayName);
        CollectionAssert.AreEqual(new[] {PropertyValueScope.Av},
            overridden.Properties![(int)PropertyPool.Reserved][(int)ReservedProperty.Name].ProfileScopePriority);
        Assert.AreEqual(1, overridden.ScopePreferences!.Count);
        Assert.AreEqual(PropertyValueScope.Manual, overridden.ScopePreferences[0].Priorities!.Single().Scope);
        Assert.IsFalse(overridden.ScopePreferences[0].Priorities!.Single().FallbackOnEmpty);

        await preferences.Delete(resourceId, PropertyPool.Reserved, (int)ReservedProperty.Name);
        var reset = (await resources.Get(resourceId, ResourceAdditionalItem.DisplayName))!;
        Assert.AreEqual("Profile title", reset.DisplayName);
        Assert.IsFalse(reset.ScopePreferences?.Any() == true);
    }
}
