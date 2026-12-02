namespace Bakabase.Abstractions.Models.View;

/// <summary>Actions: record, file, directory, keep, missing, or locked. Keep reasons are localized by the client.</summary>
public record ResourceDeletionReviewItem(int Id, string? Path, string Action, string? Reason = null);
public record ResourceDeletionReview(string Revision, List<ResourceDeletionReviewItem> Items, bool SelectionChanged = false);
public record ResourceDeletionOutcome(int[] DeletedIds, int[] FailedIds, bool ReviewChanged, bool SelectionChanged = false, string[]? RecoveryPaths = null);
