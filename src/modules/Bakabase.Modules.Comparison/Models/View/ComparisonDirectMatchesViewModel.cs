namespace Bakabase.Modules.Comparison.Models.View;

public record ComparisonDirectMatchViewModel(int ResourceId, double TotalScore);

public record ComparisonDirectMatchesViewModel(int GroupId, int KeeperResourceId, List<ComparisonDirectMatchViewModel> Matches);
