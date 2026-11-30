namespace Bakabase.Abstractions.Models.Input;

public record ResourceMarkChangePreviewRequest(string? ConfigJson);
public record ResourceMarkChangeRequest(string Revision, string ConfigJson, int Priority, int? ExpiresInSeconds, int[]? RemoveResourceIds);
public record RetiredResourceRecord(int Id, string Path, bool Protected);
public record ResourceMarkChangePreview(string Revision, IReadOnlyList<RetiredResourceRecord> Retired, bool CoverageKnown);
