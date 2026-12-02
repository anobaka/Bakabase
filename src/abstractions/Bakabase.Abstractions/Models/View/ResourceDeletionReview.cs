namespace Bakabase.Abstractions.Models.View;

/// <summary>Actions: record, file, directory, keep, missing, or locked. Keep reasons are localized by the client.</summary>
public record ResourceDeletionReviewItem(int Id, string? Path, string Action, string? Reason = null);
/// <summary>A disk preview also authorizes the record-only projection of the same rows and locks.</summary>
public record ResourceDeletionReview(string Revision, List<ResourceDeletionReviewItem> Items,
    bool SelectionChanged = false, string? RecordOnlyRevision = null);
public record ResourceDeletionOutcome(int[] DeletedIds, int[] FailedIds, bool ReviewChanged, bool SelectionChanged = false, string[]? RecoveryPaths = null);
