namespace Bakabase.Modules.Comparison.Models.View;

public record ComparisonResultGroupMemberViewModel
{
    public int Id { get; set; }
    public int GroupId { get; set; }
    public int ResourceId { get; set; }
    public long? SizeBytes { get; set; }
    public double? PreferenceScore { get; set; }
    public bool IsSuggestedPrimary { get; set; }
}
