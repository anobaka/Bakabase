using Bakabase.Abstractions.Exceptions;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.PluginHost.Abstractions.Services;

namespace Bakabase.Modules.Enhancer.Components;

internal record EnhancerDescriptors : IEnhancerDescriptors
{
    private readonly Dictionary<int, IEnhancerDescriptor> _staticDescriptors;
    private readonly HashSet<int> _staticIds;
    private readonly IPluginHostService? _pluginHost;
    private readonly IProviderSlotRegistry? _slotRegistry;

    public EnhancerDescriptors(
        IEnhancerDescriptor[] descriptors,
        IEnhancerLocalizer localizer,
        IPluginHostService? pluginHost = null,
        IProviderSlotRegistry? slotRegistry = null)
    {
        _staticDescriptors = descriptors.ToDictionary(d => d.Id, d => d);
        _staticIds = _staticDescriptors.Keys.ToHashSet();
        _pluginHost = pluginHost;
        _slotRegistry = slotRegistry;
    }

    public IEnhancerDescriptor[] Descriptors
    {
        get
        {
            var dynamicDescriptors = PluginEnhancerBridge.BuildPluginDescriptors(_staticIds, _pluginHost, _slotRegistry);
            return dynamicDescriptors.Count == 0
                ? _staticDescriptors.Values.ToArray()
                : _staticDescriptors.Values.Concat(dynamicDescriptors).ToArray();
        }
    }

    public IEnhancerDescriptor? TryGet(int enhancerId) =>
        _staticDescriptors.TryGetValue(enhancerId, out var descriptor)
            ? descriptor
            : PluginEnhancerBridge.TryGetPluginDescriptor(enhancerId, _pluginHost, _slotRegistry);

    public IEnhancerDescriptor this[int enhancerId]
    {
        get
        {
            var descriptor = TryGet(enhancerId);
            return descriptor ?? throw new DevException($"{nameof(EnhancerDescriptor)} for {enhancerId} is not found");
        }
    }
}