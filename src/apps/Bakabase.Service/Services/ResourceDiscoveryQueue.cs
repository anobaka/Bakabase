using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace Bakabase.Service.Services;

/// <summary>
/// A newly visible batch goes ahead of earlier viewports, keeping the card order within the batch.
/// Service an older request regularly so a scrolling client cannot starve another viewer.
/// </summary>
internal sealed class ResourceDiscoveryQueue
{
    private readonly LinkedList<DiscoveryRequest> _queue = new();
    private readonly Dictionary<DiscoveryRequest, LinkedListNode<DiscoveryRequest>> _pending = new();
    private readonly Dictionary<int, DiscoveryRequest> _running = new();
    private TaskCompletionSource? _changed;
    private int _recentCount;

    public void Enqueue(IEnumerable<DiscoveryRequest> requests)
    {
        lock (_queue)
        {
            foreach (var request in requests.Reverse())
            {
                if (_running.GetValueOrDefault(request.ResourceId) == request) continue;
                if (_pending.Remove(request, out var node)) _queue.Remove(node);
                _pending.Add(request, _queue.AddFirst(request));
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
            lock (_queue)
            {
                var oldest = _recentCount >= 7;
                var node = oldest ? _queue.Last : _queue.First;
                // Cover and playable file providers update the same resource cache row.
                while (node != null && _running.ContainsKey(node.Value.ResourceId))
                    node = oldest ? node.Previous : node.Next;
                if (node != null)
                {
                    _queue.Remove(node);
                    _pending.Remove(node.Value);
                    _running.Add(node.Value.ResourceId, node.Value);
                    _recentCount = oldest || _queue.Count == 0 ? 0 : _recentCount + 1;
                    return node.Value;
                }

                _changed ??= new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
                wait = _changed.Task;
            }
            await wait.WaitAsync(ct);
        }
    }

    public void Complete(DiscoveryRequest request)
    {
        lock (_queue)
        {
            _running.Remove(request.ResourceId);
            if (_queue.Count != 0) WakeWorkers();
        }
    }

    private void WakeWorkers()
    {
        _changed?.TrySetResult();
        _changed = null;
    }
}
