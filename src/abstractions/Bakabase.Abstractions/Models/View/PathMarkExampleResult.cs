namespace Bakabase.Abstractions.Models.View;

public record PathMarkExampleResult(int CreatedCount, int SkippedCount, bool PreviewChanged);

public record PathMarkExamplePreview(PathMarkExampleMatch[] Matches, bool LayerRuleExists, string Revision);
public record PathMarkExampleMatch(string Path, bool DirectExists, int[] ExistingSourceIds);
