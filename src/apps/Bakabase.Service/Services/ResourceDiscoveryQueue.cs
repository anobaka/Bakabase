using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Service.Services;

/// <summary>
/// A newly visible batch goes ahead of earlier viewports, keeping the card order within the batch.
/// Service an older request regularly so a scrolling client cannot starve another viewer.
/// </summary>
internal sealed class ResourceDiscoveryQueue
{
    // Two normal workers. Only allow a third job for a local cover when both are slow.
    internal const int MaxWorkers = 3;
    private const int SlowRequestMs = 250;
    private readonly Lane _localCovers = new();
    private readonly Lane _other = new();
    private readonly Dictionary<DiscoveryRequest, LinkedListNode<DiscoveryRequest>> _pending = new();
    private readonly Dictionary<DiscoveryRequest, long> _running = new();
    private TaskCompletionSource? _changed;

    private sealed class Lane
    {
        public readonly LinkedList<DiscoveryRequest> Items = new();
        public int RecentCount;
    }

    private static bool IsLocalCover(DiscoveryRequest request) =>
        request is {DataType: ResourceDataType.Cover, Origin: DataOrigin.FileSystem};

    public void Enqueue(IEnumerable<DiscoveryRequest> requests)
    {
        lock (_pending)
        {
            foreach (var item in requests.Reverse())
            {
                var request = item.PromoteOnly ? item with {PromoteOnly = false} : item;
                if (_running.ContainsKey(request)) continue;
                var lane = IsLocalCover(request) ? _localCovers : _other;
                if (_pending.Remove(request, out var node)) lane.Items.Remove(node);
                else if (item.PromoteOnly) continue;
                _pending.Add(request, lane.Items.AddFirst(request));
            }
            WakeWorkers();
        }
    }

    public async ValueTask<DiscoveryRequest> TakeAsync(CancellationToken ct)
    {
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            Task wait;
            lock (_pending)
            {
                var busy = _running.Count >= MaxWorkers - 1;
                if (_pending.Count == 0 || _running.Count >= MaxWorkers ||
                    (busy && _localCovers.Items.Count == 0))
                {
                    _changed ??= new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                    wait = _changed.Task.WaitAsync(ct);
                }
                else
                {
                    var now = Environment.TickCount64;
                    var remaining = busy ? SlowRequestMs - (now - _running.Values.Max()) : 0;
                    if (remaining <= 0)
                    {
                        // The later, full-details response may enqueue an entire page of playback
                        // requests. Keep one worker on local covers when both kinds have work.
                        var local = _localCovers.Items.Count > 0 &&
                                    (busy || _other.Items.Count == 0 || !_running.Keys.Any(IsLocalCover));
                        return Start(local ? _localCovers : _other, now);
                    }
                    wait = Task.Delay((int)remaining, ct);
                }
            }
            await wait;
        }
    }

    private DiscoveryRequest Start(Lane lane, long now)
    {
        var oldest = lane.RecentCount >= 7;
        var node = (oldest ? lane.Items.Last : lane.Items.First)!;
        lane.Items.Remove(node);
        _pending.Remove(node.Value);
        _running.Add(node.Value, now);
        lane.RecentCount = oldest || lane.Items.Count == 0 ? 0 : lane.RecentCount + 1;
        return node.Value;
    }

    public void Complete(DiscoveryRequest request)
    {
        lock (_pending)
        {
            _running.Remove(request);
            if (_pending.Count > 0) WakeWorkers();
        }
    }

    private void WakeWorkers()
    {
        _changed?.TrySetResult();
        _changed = null;
    }
}
