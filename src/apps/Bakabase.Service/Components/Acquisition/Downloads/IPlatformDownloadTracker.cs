using System.Threading;
using System.Threading.Tasks;

namespace Bakabase.Service.Components.Acquisition.Downloads;

/// <summary>Observes queued work started by a platform. Null means the platform does not own this task.</summary>
public interface IPlatformDownloadTracker
{
    const string ResultKind = "downloadResult.kind";
    Task StopAbandonedAsync(CancellationToken ct);
    Task<bool?> IsReadyAsync(int taskId, int resourceId, CancellationToken ct);
}
