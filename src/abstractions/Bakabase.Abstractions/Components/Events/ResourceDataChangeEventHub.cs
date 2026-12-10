namespace Bakabase.Abstractions.Components.Events;

/// <summary>
/// 资源数据变更事件中心，负责事件的发布和订阅
/// </summary>
public class ResourceDataChangeEventHub : IResourceDataChangeEvent, IResourceDataChangeEventPublisher
{
    public event Action<ResourceDataChangedEventArgs>? OnResourceDataChanged;
    public event Action<ResourceRemovedEventArgs>? OnResourceRemoved;
    public event Action<ResourceCoverChangedEventArgs>? OnResourceCoverChanged;

    public void PublishResourceChanged(
        int resourceId,
        ResourceDataChangeScope scope = ResourceDataChangeScope.Metadata,
        ResourceChangePatch? patch = null)
    {
        OnResourceDataChanged?.Invoke(new ResourceDataChangedEventArgs
        {
            ResourceIds = [resourceId],
            Scope = scope,
            Patches = patch is null ? null : new Dictionary<int, ResourceChangePatch> { [resourceId] = patch },
        });
    }

    public void PublishResourcesChanged(
        IEnumerable<int> resourceIds,
        bool showIndexNotification = true,
        ResourceDataChangeScope scope = ResourceDataChangeScope.Metadata,
        IReadOnlyDictionary<int, ResourceChangePatch>? patches = null)
    {
        var ids = resourceIds as IReadOnlyCollection<int> ?? resourceIds.ToList();
        if (ids.Count > 0)
        {
            OnResourceDataChanged?.Invoke(new ResourceDataChangedEventArgs
            {
                ResourceIds = ids,
                ShowIndexNotification = showIndexNotification,
                Scope = scope,
                Patches = patches,
            });
        }
    }

    public void PublishResourceRemoved(int resourceId)
    {
        OnResourceRemoved?.Invoke(new ResourceRemovedEventArgs
        {
            ResourceIds = [resourceId]
        });
    }

    public void PublishResourcesRemoved(IEnumerable<int> resourceIds)
    {
        var ids = resourceIds as IReadOnlyCollection<int> ?? resourceIds.ToList();
        if (ids.Count > 0)
        {
            OnResourceRemoved?.Invoke(new ResourceRemovedEventArgs
            {
                ResourceIds = ids
            });
        }
    }

    public void PublishResourceCoverChanged(IEnumerable<int> resourceIds)
    {
        var ids = resourceIds as IReadOnlyCollection<int> ?? resourceIds.ToList();
        if (ids.Count > 0)
        {
            OnResourceCoverChanged?.Invoke(new ResourceCoverChangedEventArgs
            {
                ResourceIds = ids
            });
        }
    }
}
