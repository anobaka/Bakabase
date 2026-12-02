using Bakabase.Modules.Comparison.Models.Domain;
using Bakabase.Abstractions.Models.Domain;

namespace Bakabase.Modules.Comparison.Models.Input;

public record ComparisonPlanCreateInputModel
{
    public string Name { get; set; } = string.Empty;
    public ResourceSearch? Search { get; set; }
    public string? SearchKeyword { get; set; }
    public List<ComparisonPreferenceWeight>? PreferenceWeights { get; set; }
    public double Threshold { get; set; } = 80;
    public List<ComparisonRuleInputModel> Rules { get; set; } = [];
}
