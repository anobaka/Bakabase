namespace Bakabase.Modules.Acquisition.Renaming;

public sealed record ResourceNamingPreviewInput(string RootPath, string ProviderId, bool UseAi, bool IncludeChineseTitle,
    string? TargetLanguage = null, string? NameTemplate = null);
public sealed record ResourceNamingApplyInput(string RootPath, string PlanId, IReadOnlyList<ResourceNamingSelection> Items);
public sealed record ResourceNamingSelection(string Id, string TargetName);
public sealed record ResourceNamingPreview(string PlanId, string RootPath, IReadOnlyList<ResourceNamingItem> Items);
public sealed record ResourceNamingItem(string Id, IReadOnlyList<string> Sources, string? SuggestedName,
    string? EvidenceUrl, string? Note, string Status, bool IsDirectoryRename = false, bool CanRegroup = false,
    ResourceNamingEpisodeGuide? EpisodeGuide = null);
public sealed record ResourceNamingEpisodeGuide(string SeriesTitle, int Season, int? FirstAbsoluteNumber,
    int? LastAbsoluteNumber, IReadOnlyList<ResourceNamingEpisodeMatch> Episodes);
public sealed record ResourceNamingEpisodeMatch(string Source, int Number, int? AbsoluteNumber, string Numbering, string EvidenceUrl);
public sealed record ResourceNamingRegroupInput(string RootPath, string PlanId, IReadOnlyList<string> GroupIds,
    IReadOnlyList<ResourceNamingAssignment>? Assignments = null);
public sealed record ResourceNamingAssignment(string Source, string? TargetName);
public sealed record ResourceNamingMember(string Source, string GroupId, string RelativePath);
public sealed record ResourceNamingRegroupResult(IReadOnlyList<ResourceNamingMember> Members, ResourceNamingPreview? Preview);
public sealed record ResourceNamingResult(IReadOnlyList<ResourceNamingOutcome> Items);
public sealed record ResourceNamingOutcome(string Id, bool Success, string? Message, string? BatchId = null);
