using Bakabase.Modules.Comparison.Models.Domain;
using Bakabase.Abstractions.Models.Domain;

namespace Bakabase.Modules.Comparison.Models.Input;

public record ComparisonPlanPatchInputModel
{
    public string? Name { get; set; }
    public ResourceSearch? Search { get; set; }
    public string? SearchKeyword { get; set; }
    public List<ComparisonPreferenceWeight>? PreferenceWeights { get; set; }
    public double? Threshold { get; set; }
    public List<ComparisonRuleInputModel>? Rules { get; set; }
}
