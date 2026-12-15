using System.Collections.Generic;
using System.Linq;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.TestKit.Implementations;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class PropertyValueScopeResolverTests
{
    private const int PropId = 7;

    private static PropertyValueScopeResolver MakeResolver(params PropertyValueScope[] globalPriority) =>
        new(new TestBOptions<ResourceOptions>(new ResourceOptions { PropertyValueScopePriority = globalPriority }));

    private static Resource MakeResource(
        IEnumerable<(PropertyValueScope Scope, object? Value)> values,
        PropertyValueScopePreference? preference = null,
        PropertyValueScope[]? profilePriority = null)
    {
        var propertyValues = values
            .Select(v => new Resource.Property.PropertyValue((int)v.Scope, v.Value, v.Value, v.Value))
            .ToList();
        return new Resource
        {
            Id = 1,
            Properties = new Dictionary<int, Dictionary<int, Resource.Property>>
            {
                [(int)PropertyPool.Reserved] = new()
                {
                    [PropId] = new Resource.Property("p", PropertyType.SingleLineText, propertyValues)
                        {ProfileScopePriority = profilePriority}
                }
            },
            ScopePreferences = preference == null ? null : [preference]
        };
    }

    private static PropertyValueScopePreference Preference(
        params (PropertyValueScope Scope, bool FallbackOnEmpty)[] priorities) =>
        new()
        {
            ResourceId = 1,
            PropertyPool = PropertyPool.Reserved,
            PropertyId = PropId,
            Priorities = priorities
                .Select(p => new PropertyValueScopePriority { Scope = p.Scope, FallbackOnEmpty = p.FallbackOnEmpty })
                .ToArray()
        };

    private static object? Resolve(PropertyValueScopeResolver resolver, Resource resource) =>
        resolver.Resolve(resource, PropertyPool.Reserved, PropId)?.BizValue;

    [TestMethod]
    public void SkipsEmptyHigherPriorityScope_GlobalPriorityUnconfigured()
    {
        // The reported bug: a Manual row (e.g. from editing Rating) holds an empty Name, while an
        // enhancer populated the Av scope. Manual sorts first by default but must be skipped.
        var resolver = MakeResolver();
        var resource = MakeResource([
            (PropertyValueScope.Manual, null),
            (PropertyValueScope.Av, "Real Name")
        ]);
        Assert.AreEqual("Real Name", Resolve(resolver, resource));
    }

    [TestMethod]
    public void ConfiguredGlobalPriorityIsRespected()
    {
        var resolver = MakeResolver(PropertyValueScope.Av, PropertyValueScope.Manual);
        var resource = MakeResource([
            (PropertyValueScope.Manual, "Manual Name"),
            (PropertyValueScope.Av, "Av Name")
        ]);
        Assert.AreEqual("Av Name", Resolve(resolver, resource));
    }

    [TestMethod]
    public void PreferenceOverridesGlobalPriority()
    {
        var resolver = MakeResolver(); // default: Manual first
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Manual Name"), (PropertyValueScope.Av, "Av Name")],
            Preference((PropertyValueScope.Av, true)));
        Assert.AreEqual("Av Name", Resolve(resolver, resource));
    }

    [TestMethod]
    public void ProfilePriorityOverridesGlobalWithoutCreatingAResourcePreference()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Manual"), (PropertyValueScope.Av, "Profile")],
            profilePriority: [PropertyValueScope.Av]);
        Assert.AreEqual("Profile", Resolve(MakeResolver(PropertyValueScope.Manual, PropertyValueScope.Av), resource));
        Assert.IsNull(resource.ScopePreferences);
    }

    [TestMethod]
    public void EmptyProfileScopeFallsThroughToRemainingGlobalOrder()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Av, " "), (PropertyValueScope.Manual, "Manual"),
                (PropertyValueScope.Synchronization, "Synchronized")],
            profilePriority: [PropertyValueScope.Av]);
        Assert.AreEqual("Synchronized", Resolve(MakeResolver(PropertyValueScope.Synchronization,
            PropertyValueScope.Manual, PropertyValueScope.Av), resource));
    }

    [TestMethod]
    public void EmptyProfilePriorityPreservesGlobalResolution()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Manual"), (PropertyValueScope.Av, "Global")],
            profilePriority: []);
        Assert.AreEqual("Global", Resolve(MakeResolver(PropertyValueScope.Av, PropertyValueScope.Manual), resource));
    }

    [TestMethod]
    public void ResourcePreferenceOverridesProfileAndResetRestoresProfile()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Resource"), (PropertyValueScope.Av, "Profile")],
            Preference((PropertyValueScope.Manual, true)), [PropertyValueScope.Av]);
        var resolver = MakeResolver(PropertyValueScope.Av, PropertyValueScope.Manual);
        Assert.AreEqual("Resource", Resolve(resolver, resource));
        resource.ScopePreferences = [Preference()];
        Assert.AreEqual("Profile", Resolve(resolver, resource));
    }

    [TestMethod]
    public void ResourceOrderAppliesAcrossPoolsAndPropertyOverridesRemainIndependent()
    {
        var resolver = MakeResolver(PropertyValueScope.Manual, PropertyValueScope.Av);
        var order = Preference((PropertyValueScope.Synchronization, true));
        order.PropertyPool = PropertyPool.All;
        order.PropertyId = 0;
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Manual"), (PropertyValueScope.Av, "Profile"),
                (PropertyValueScope.Synchronization, "Resource")], order, [PropertyValueScope.Av]);
        resource.Properties![(int)PropertyPool.Custom] = new()
        {
            [PropId] = new Resource.Property("Custom", PropertyType.Boolean,
                [new((int)PropertyValueScope.Manual, true, true, true),
                    new((int)PropertyValueScope.Synchronization, false, false, false)])
        };

        Assert.AreEqual("Resource", Resolve(resolver, resource));
        Assert.AreEqual(false, resolver.Resolve(resource, PropertyPool.Custom, PropId)?.BizValue);
        resource.ScopePreferences = [order, Preference((PropertyValueScope.Manual, false))];
        Assert.AreEqual("Manual", Resolve(resolver, resource));
        Assert.AreEqual(false, resolver.Resolve(resource, PropertyPool.Custom, PropId)?.BizValue);
        resource.ScopePreferences = [Preference((PropertyValueScope.Bangumi, false)), order];
        Assert.IsNull(Resolve(resolver, resource));
        resource.ScopePreferences = [Preference(), order];
        Assert.AreEqual("Resource", Resolve(resolver, resource));
        order.Priorities![0].Scope = PropertyValueScope.Bangumi;
        Assert.IsNull(Resolve(resolver, resource), "An excluded source cannot be reintroduced by the profile.");
        Assert.IsNull(resolver.Resolve(resource, PropertyPool.Custom, PropId));
        resource.ScopePreferences = [new() {PropertyPool = PropertyPool.All, PropertyId = 0,
            Priorities = order.Priorities, AppendUnlistedScopes = true}];
        Assert.AreEqual("Profile", Resolve(resolver, resource));
        Assert.AreEqual(true, resolver.Resolve(resource, PropertyPool.Custom, PropId)?.BizValue);
    }

    [TestMethod]
    public void GlobalAndResourceOrdersHonorExclusionsCutoffsAndReset()
    {
        var options = new ResourceOptions();
        var resolver = new PropertyValueScopeResolver(new TestBOptions<ResourceOptions>(options));
        var resource = MakeResource([(PropertyValueScope.Manual, "Manual"), (PropertyValueScope.Av, "Site")]);
        var rule = Preference((PropertyValueScope.Synchronization, false), (PropertyValueScope.Av, true));
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.All, PropertyId = 0, Priorities = rule.Priorities});
        Assert.IsNull(Resolve(resolver, resource));
        rule.Priorities![0].FallbackOnEmpty = true;
        Assert.AreEqual("Site", Resolve(resolver, resource));
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.Reserved, PropertyId = (int)ReservedProperty.Name,
            Priorities = [new() {Scope = PropertyValueScope.Manual}]});
        options.SetGlobalOrder([PropertyValueScope.Manual, PropertyValueScope.Av]);
        Assert.AreEqual("Manual", Resolve(resolver, resource));
        Assert.AreEqual(1, options.PropertyScopePriorities.Count);
        rule.PropertyPool = PropertyPool.All;
        rule.PropertyId = 0;
        resource.ScopePreferences = [rule];
        Assert.AreEqual("Site", Resolve(resolver, resource));
        rule.Priorities[0].FallbackOnEmpty = false;
        Assert.IsNull(Resolve(resolver, resource));
    }

    [TestMethod]
    public void GlobalPropertyIsPoolSpecificAndRespectsTheProfileAndBothResourceOverrides()
    {
        var options = new ResourceOptions();
        var resolver = new PropertyValueScopeResolver(new TestBOptions<ResourceOptions>(options));
        var resource = MakeResource([(PropertyValueScope.Manual, "Local"), (PropertyValueScope.Av, "Global property"),
            (PropertyValueScope.Synchronization, "Profile")]);
        var name = resource.Properties![(int)PropertyPool.Reserved][PropId];
        resource.Properties[(int)PropertyPool.Custom] = new() {[PropId] = name with {}};
        options.SetPropertyOrder(new()
        {
            PropertyPool = PropertyPool.Custom, PropertyId = PropId,
            Priorities = [new() {Scope = PropertyValueScope.Av, FallbackOnEmpty = true}]
        });
        var custom = resource.Properties[(int)PropertyPool.Custom][PropId];
        object? CustomValue() => resolver.Resolve(resource, PropertyPool.Custom, PropId)?.BizValue;
        Assert.AreEqual("Global property", CustomValue());
        Assert.AreEqual("Local", Resolve(resolver, resource));
        custom.ProfileScopePriority = [PropertyValueScope.Synchronization];
        Assert.AreEqual("Profile", CustomValue());
        resource.ScopePreferences =
        [
            new() {ResourceId = 1, PropertyPool = PropertyPool.All, PropertyId = 0,
                Priorities = [new() {Scope = PropertyValueScope.Manual, FallbackOnEmpty = true}]}
        ];
        Assert.AreEqual("Local", CustomValue());
        resource.ScopePreferences.Add(new()
        {
            ResourceId = 1, PropertyPool = PropertyPool.Custom, PropertyId = PropId,
            Priorities = [new() {Scope = PropertyValueScope.Bangumi, FallbackOnEmpty = false}]
        });
        Assert.IsNull(CustomValue());
        resource.ScopePreferences = null;
        custom.ProfileScopePriority = null;
        options.SetPropertyOrder(new()
        {
            PropertyPool = PropertyPool.Custom, PropertyId = PropId,
            Priorities = [new() {Scope = PropertyValueScope.Bangumi, FallbackOnEmpty = false},
                new() {Scope = PropertyValueScope.Av}]
        });
        Assert.IsNull(CustomValue());
        options.SetPropertyOrder(new() {PropertyPool = PropertyPool.Custom, PropertyId = PropId, Priorities = []});
        Assert.AreEqual("Local", CustomValue());
    }

    [TestMethod]
    public void ResourceCutoffStillBlocksProfileAndGlobalFallback()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, ""), (PropertyValueScope.Av, "Profile")],
            Preference((PropertyValueScope.Manual, false), (PropertyValueScope.Av, true)),
            [PropertyValueScope.Av]);
        Assert.IsNull(Resolve(MakeResolver(PropertyValueScope.Av, PropertyValueScope.Manual), resource));
    }

    [TestMethod]
    public void ResourceFallbackIsLimitedToItsOwnConfiguredChain()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, null), (PropertyValueScope.Synchronization, "Resource fallback"),
                (PropertyValueScope.Av, "Profile")],
            Preference((PropertyValueScope.Manual, true), (PropertyValueScope.Synchronization, true)),
            [PropertyValueScope.Av]);
        var resolver = MakeResolver(PropertyValueScope.Av);
        Assert.AreEqual("Resource fallback", Resolve(resolver, resource));
        resource.ScopePreferences = [Preference((PropertyValueScope.Manual, true))];
        Assert.IsNull(Resolve(resolver, resource));
    }

    [TestMethod]
    public void ProfileScopeOrderBelongsOnlyToItsProperty()
    {
        var resource = MakeResource(
            [(PropertyValueScope.Manual, "Manual"), (PropertyValueScope.Av, "Profile")],
            profilePriority: [PropertyValueScope.Av]);
        resource.Properties![(int)PropertyPool.Custom] = new()
        {
            [PropId] = new Resource.Property("Other pool", PropertyType.SingleLineText,
                [new((int)PropertyValueScope.Manual, "Other manual", "Other manual", "Other manual"),
                    new((int)PropertyValueScope.Av, "Other AV", "Other AV", "Other AV")])
        };
        var resolver = MakeResolver(PropertyValueScope.Manual, PropertyValueScope.Av);
        Assert.AreEqual("Profile", Resolve(resolver, resource));
        Assert.AreEqual("Other manual", resolver.Resolve(resource, PropertyPool.Custom, PropId)?.BizValue);
    }

    [TestMethod]
    public void FallbackOnEmptyFalse_StopsAtEmptyScope()
    {
        var resolver = MakeResolver();
        var resource = MakeResource(
            [(PropertyValueScope.Manual, null), (PropertyValueScope.Av, "Av Name")],
            Preference((PropertyValueScope.Manual, false)));
        // The chain stops at the empty Manual scope rather than falling through to Av.
        Assert.IsNull(Resolve(resolver, resource));
    }

    [TestMethod]
    public void EmptyStringAndEmptyListAreSkipped_ZeroIsKept()
    {
        var resolver = MakeResolver();
        Assert.IsNull(Resolve(resolver, MakeResource([(PropertyValueScope.Manual, "  ")])));
        Assert.IsNull(Resolve(resolver, MakeResource([(PropertyValueScope.Manual, new List<string>())])));
        Assert.AreEqual(0m, Resolve(resolver, MakeResource([(PropertyValueScope.Manual, 0m)])));
    }

    [TestMethod]
    public void AllScopesEmpty_ReturnsNull()
    {
        var resolver = MakeResolver();
        var resource = MakeResource([
            (PropertyValueScope.Manual, null),
            (PropertyValueScope.Av, "")
        ]);
        Assert.IsNull(Resolve(resolver, resource));
    }

    [TestMethod]
    public void PropertyAbsent_ReturnsNull()
    {
        var resolver = MakeResolver();
        Assert.IsNull(resolver.Resolve(new Resource { Id = 1 }, PropertyPool.Reserved, PropId)?.BizValue);
    }
}
