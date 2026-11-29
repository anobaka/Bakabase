using System.Collections.Generic;
using Bakabase.Service.Components.Federation;

namespace Bakabase.Service.Models.View;

/// <summary>Bounded homepage data. Counts describe stored records, without scanning files or evaluating rules.</summary>
public record DashboardResourceOverviewViewModel
{
    internal const int MediaLibraryLimit = 6;
    public int TotalResourceCount { get; init; }
    /// <summary>Resources with a nonempty path on their owner, independent of current file availability.</summary>
    public int LocalResourceCount { get; init; }
    /// <summary>Resources without a local path, whether or not an acquisition source is known.</summary>
    public int PendingResourceCount { get; init; }
    public int CollectionCount { get; init; }
    public int MediaLibraryCount { get; init; }
    /// <summary>Added since Monday midnight in the server's local timezone, up to this snapshot.</summary>
    public int ThisWeekAddedCount { get; init; }
    /// <summary>At most six libraries, ordered by distinct existing resource count, including empty libraries.</summary>
    public List<DashboardMediaLibraryViewModel> MediaLibraries { get; init; } = [];
}

public record DashboardOverviewViewModel : DashboardResourceOverviewViewModel
{
    public DashboardOverviewViewModel() { }
    internal DashboardOverviewViewModel(DashboardResourceOverviewViewModel local) : base(local) { }
    public List<DashboardSourceOverviewViewModel> Sources { get; init; } = [];
    public DashboardWorkflowsViewModel Workflows { get; init; } = new();
}

public record DashboardSourceOverviewViewModel(ManagedLibrarySource Source, DashboardResourceOverviewViewModel? Overview);

public record DashboardMediaLibraryViewModel
{
    public int Id { get; init; }
    public string Name { get; init; } = string.Empty;
    public int ResourceCount { get; init; }
}

public record DashboardWorkflowsViewModel
{
    /// <summary>Pending and running workflow executions, including executions owned by other modules.</summary>
    public int RunningCount { get; init; }
    public int WaitingCount { get; init; }
    /// <summary>Failed or interrupted executions completed in the last seven days; falls back to StartedAt for legacy rows.</summary>
    public int FailedRecentlyCount { get; init; }
}
