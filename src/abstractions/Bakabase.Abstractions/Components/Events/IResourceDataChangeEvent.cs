using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace Bakabase.Abstractions.Components.Events;

/// <summary>
/// Semantic scope of a resource data change, used by UI push bridges to distinguish
/// lightweight field patches, metadata reloads, and media-cache invalidation.
/// </summary>
[Flags]
public enum ResourceDataChangeScope
{
    None = 0,

    /// <summary>
    /// Routine user interaction updates (e.g. like count, seen-in-list) that can be
    /// applied as lightweight client patches without refetching full resource payloads
    /// or busting cover/playable caches.
    /// </summary>
    Interaction = 1 << 0,

    /// <summary>
    /// Resource metadata, property values, mappings, collections, path, tags, or status
    /// changes that require refetching resource data without busting media caches.
    /// </summary>
    Metadata = 1 << 1,

    /// <summary>
    /// Cover or playable-item cache rebuild/invalidation that requires busting client
    /// thumbnail caches and re-resolving playable items.
    /// </summary>
    MediaCache = 1 << 2,

    All = Interaction | Metadata | MediaCache,
}

/// <summary>
/// Lightweight field patch carried by <see cref="ResourceDataChangedEventArgs"/> so
/// subscribed clients can update hot interaction fields in place without an HTTP round-trip.
/// </summary>
public sealed record ResourceChangePatch(
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? LikeCount = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? SeenInList = null)
{
    public ResourceChangePatch MergeWith(ResourceChangePatch newer) => new(
        LikeCount: newer.LikeCount ?? LikeCount,
        SeenInList: newer.SeenInList ?? SeenInList);
}

/// <summary>
/// 资源数据变更事件
/// </summary>
public interface IResourceDataChangeEvent
{
    /// <summary>
    /// 资源数据变更时触发，通知订阅者更新索引
    /// </summary>
    event Action<ResourceDataChangedEventArgs>? OnResourceDataChanged;

    /// <summary>
    /// 资源被删除时触发
    /// </summary>
    event Action<ResourceRemovedEventArgs>? OnResourceRemoved;

    /// <summary>
    /// 资源封面变更时触发，通知订阅者清除封面缓存
    /// </summary>
    event Action<ResourceCoverChangedEventArgs>? OnResourceCoverChanged;
}

/// <summary>
/// 资源数据变更事件发布者接口
/// </summary>
public interface IResourceDataChangeEventPublisher
{
    /// <summary>
    /// 发布资源数据变更事件（单个资源）
    /// </summary>
    void PublishResourceChanged(
        int resourceId,
        ResourceDataChangeScope scope = ResourceDataChangeScope.Metadata,
        ResourceChangePatch? patch = null);

    /// <summary>
    /// 发布资源数据变更事件（多个资源）
    /// </summary>
    void PublishResourcesChanged(
        IEnumerable<int> resourceIds,
        bool showIndexNotification = true,
        ResourceDataChangeScope scope = ResourceDataChangeScope.Metadata,
        IReadOnlyDictionary<int, ResourceChangePatch>? patches = null);

    /// <summary>
    /// 发布资源删除事件（单个资源）
    /// </summary>
    void PublishResourceRemoved(int resourceId);

    /// <summary>
    /// 发布资源删除事件（多个资源）
    /// </summary>
    void PublishResourcesRemoved(IEnumerable<int> resourceIds);

    /// <summary>
    /// 发布资源封面变更事件（多个资源）
    /// </summary>
    void PublishResourceCoverChanged(IEnumerable<int> resourceIds);
}

/// <summary>
/// 资源数据变更事件参数
/// </summary>
public class ResourceDataChangedEventArgs : EventArgs
{
    public required IReadOnlyCollection<int> ResourceIds { get; init; }
    public bool ShowIndexNotification { get; init; } = true;
    public ResourceDataChangeScope Scope { get; init; } = ResourceDataChangeScope.Metadata;
    public IReadOnlyDictionary<int, ResourceChangePatch>? Patches { get; init; }
}

/// <summary>
/// 资源删除事件参数
/// </summary>
public class ResourceRemovedEventArgs : EventArgs
{
    public required IReadOnlyCollection<int> ResourceIds { get; init; }
}

/// <summary>
/// 资源封面变更事件参数
/// </summary>
public class ResourceCoverChangedEventArgs : EventArgs
{
    public required IReadOnlyCollection<int> ResourceIds { get; init; }
}
