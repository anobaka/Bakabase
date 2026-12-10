using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Events;
using Bakabase.InsideWorld.Business.Components.Gui;
using Microsoft.AspNetCore.SignalR;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>
/// Structured SignalR payload for key "Resource":
/// - <see cref="MediaCacheIds"/> need a full refetch AND media cache busting (cover / playable-item re-resolution).
/// - <see cref="MetadataIds"/> need a metadata refetch without busting cover/playable caches.
/// - <see cref="Patches"/> carry lightweight interaction updates (likeCount, seenInList) applied in place with zero refetch.
/// </summary>
public sealed record ResourceChangeSignal(
    int[] MetadataIds,
    int[] MediaCacheIds,
    IReadOnlyDictionary<int, ResourceChangePatch>? Patches);

/// <summary>
/// Bridges backend resource-data-change events to the web UI over SignalR so the
/// frontend entity store can apply lightweight patches or reload affected resources
/// according to the semantic scope of each change, without a full re-search.
///
/// A short aggregation window coalesces bursts — e.g. a batch cache refresh fires one
/// event per resource — into periodic pushes, while staying short enough that the grid
/// still updates incrementally as a long batch progresses.
/// </summary>
public class ResourceChangePushService : IHostedService, IDisposable
{
    private static readonly TimeSpan AggregationWindow = TimeSpan.FromMilliseconds(400);

    private readonly IResourceDataChangeEvent _resourceDataChangeEvent;
    private readonly IHubContext<WebGuiHub, IWebGuiClient> _uiHub;
    private readonly ILogger<ResourceChangePushService> _logger;

    private readonly HashSet<int> _pendingMetadataIds = new();
    private readonly HashSet<int> _pendingMediaCacheIds = new();
    private readonly Dictionary<int, ResourceChangePatch> _pendingPatches = new();
    private readonly object _lock = new();
    private Timer? _timer;

    public ResourceChangePushService(
        IResourceDataChangeEvent resourceDataChangeEvent,
        IHubContext<WebGuiHub, IWebGuiClient> uiHub,
        ILogger<ResourceChangePushService> logger)
    {
        _resourceDataChangeEvent = resourceDataChangeEvent;
        _uiHub = uiHub;
        _logger = logger;
    }

    public Task StartAsync(CancellationToken cancellationToken)
    {
        _resourceDataChangeEvent.OnResourceDataChanged += OnResourceDataChanged;
        _resourceDataChangeEvent.OnResourceCoverChanged += OnResourceCoverChanged;
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        _resourceDataChangeEvent.OnResourceDataChanged -= OnResourceDataChanged;
        _resourceDataChangeEvent.OnResourceCoverChanged -= OnResourceCoverChanged;
        FlushPending();
        return Task.CompletedTask;
    }

    private void OnResourceDataChanged(ResourceDataChangedEventArgs args)
    {
        var hasMediaCache = args.Scope.HasFlag(ResourceDataChangeScope.MediaCache);
        var hasMetadata = args.Scope.HasFlag(ResourceDataChangeScope.Metadata);
        var hasInteraction = args.Scope.HasFlag(ResourceDataChangeScope.Interaction);

        lock (_lock)
        {
            var enqueued = false;

            if (args.Patches is { Count: > 0 })
            {
                foreach (var (id, patch) in args.Patches)
                {
                    _pendingPatches[id] = _pendingPatches.TryGetValue(id, out var existing)
                        ? existing.MergeWith(patch)
                        : patch;
                    enqueued = true;
                }
            }

            foreach (var id in args.ResourceIds)
            {
                if (hasMediaCache)
                {
                    _pendingMediaCacheIds.Add(id);
                    _pendingMetadataIds.Remove(id);
                    enqueued = true;
                }
                else if (hasMetadata)
                {
                    if (!_pendingMediaCacheIds.Contains(id))
                    {
                        _pendingMetadataIds.Add(id);
                    }
                    enqueued = true;
                }
                else if (hasInteraction && (args.Patches == null || !args.Patches.ContainsKey(id)))
                {
                    // Interaction event with no explicit patch falls back to a metadata reload
                    // (without busting media cache) so nothing is silently dropped.
                    if (!_pendingMediaCacheIds.Contains(id))
                    {
                        _pendingMetadataIds.Add(id);
                    }
                    enqueued = true;
                }
            }

            if (enqueued)
            {
                _timer ??= new Timer(_ => FlushPending(), null, AggregationWindow, Timeout.InfiniteTimeSpan);
            }
        }
    }

    private void OnResourceCoverChanged(ResourceCoverChangedEventArgs args)
    {
        lock (_lock)
        {
            var enqueued = false;
            foreach (var id in args.ResourceIds)
            {
                _pendingMediaCacheIds.Add(id);
                _pendingMetadataIds.Remove(id);
                enqueued = true;
            }

            if (enqueued)
            {
                _timer ??= new Timer(_ => FlushPending(), null, AggregationWindow, Timeout.InfiniteTimeSpan);
            }
        }
    }

    internal Task FlushPendingAsync()
    {
        var signal = DequeuePending();
        return signal is null ? Task.CompletedTask : PushAsync(signal);
    }

    private void FlushPending()
    {
        var signal = DequeuePending();
        if (signal is not null)
        {
            _ = PushAsync(signal);
        }
    }

    private ResourceChangeSignal? DequeuePending()
    {
        lock (_lock)
        {
            if (_pendingMetadataIds.Count == 0 && _pendingMediaCacheIds.Count == 0 && _pendingPatches.Count == 0)
            {
                return null;
            }

            // MediaCache reload already fetches full resource payloads; omit duplicated ids from MetadataIds.
            _pendingMetadataIds.ExceptWith(_pendingMediaCacheIds);

            var metadataIds = _pendingMetadataIds.ToArray();
            var mediaCacheIds = _pendingMediaCacheIds.ToArray();
            Dictionary<int, ResourceChangePatch>? patches = _pendingPatches.Count > 0
                ? new Dictionary<int, ResourceChangePatch>(_pendingPatches)
                : null;

            _pendingMetadataIds.Clear();
            _pendingMediaCacheIds.Clear();
            _pendingPatches.Clear();

            _timer?.Dispose();
            _timer = null;

            return new ResourceChangeSignal(metadataIds, mediaCacheIds, patches);
        }
    }

    private async Task PushAsync(ResourceChangeSignal signal)
    {
        try
        {
            await _uiHub.Clients.All.GetIncrementalData("Resource", signal);
        }
        catch (Exception ex)
        {
            _logger.LogError(
                ex,
                "Failed to push resource change ({MetadataCount} metadata, {MediaCacheCount} mediaCache, {PatchCount} patches)",
                signal.MetadataIds.Length,
                signal.MediaCacheIds.Length,
                signal.Patches?.Count ?? 0);
        }
    }

    public void Dispose()
    {
        _timer?.Dispose();
    }
}
