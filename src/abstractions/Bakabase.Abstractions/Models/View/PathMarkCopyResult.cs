namespace Bakabase.Abstractions.Models.View;

public record PathMarkCopyRow(string Status);
public record PathMarkCopyResult(PathMarkCopyRow[] Rows, string Revision, bool PreviewChanged, int CreatedCount);
