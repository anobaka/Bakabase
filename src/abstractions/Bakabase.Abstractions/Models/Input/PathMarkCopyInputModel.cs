using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.Input;

public record PathMarkCopyInputModel(PathMarkCopyItem[] Items, bool PreviewOnly, string? Revision = null,
    bool ConfirmConflicts = false);

// A saved set has no dependency on the original mark. A live copy must match its source snapshot.
public record PathMarkCopyItem(string TargetPath, PathMarkType Type, string ConfigJson, int Priority,
    int? ExpiresInSeconds = null, int? SourceId = null, string? SourcePath = null);
