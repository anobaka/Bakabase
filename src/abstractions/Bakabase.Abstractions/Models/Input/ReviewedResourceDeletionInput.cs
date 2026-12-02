namespace Bakabase.Abstractions.Models.Input;

public record ReviewedResourceDeletionInput : BulkDeleteResourcesInputModel
{
    public ResourceDeletionComparisonGroup[]? ComparisonGroups { get; init; }
    public string? Revision { get; init; }
}

public record ResourceDeletionComparisonGroup(int PlanId, int GroupId, int KeeperResourceId, int[] ResourceIds);
