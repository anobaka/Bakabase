namespace Bakabase.Abstractions.Models.View;

/// <summary>Actions: record, file, directory, keep, missing, or locked. Keep reasons are localized by the client.</summary>
public record ResourceDeletionReviewItem(int Id, string? Path, string Action, string? Reason = null);
/// <summary>Both intentions are bound to the selected database records. Neither requires a directory inventory.</summary>
public record ResourceDeletionReview(string Revision, List<ResourceDeletionReviewItem> Items,
    bool SelectionChanged = false, string? RecordOnlyRevision = null, string? DirectFileRevision = null);
public record ResourceDeletionOutcome(int[] DeletedIds, int[] FailedIds, bool ReviewChanged, bool SelectionChanged = false, string[]? RecoveryPaths = null, ResourceDeletionReviewItem[]? KeptFiles = null);
