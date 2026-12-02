using Bakabase.Modules.Comparison.Models.Domain;
using System;
using System.Collections.Generic;
using Bakabase.Modules.Comparison.Models.View;

namespace Bakabase.Service.Models.View;

public record ComparisonPlanViewModel
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public ResourceSearchViewModel? Search { get; set; }
    public List<ComparisonPreferenceWeight> PreferenceWeights { get; set; } = ComparisonPreferenceWeight.Defaults();
    public double Threshold { get; set; }
    public List<ComparisonRuleViewModel> Rules { get; set; } = [];
    public DateTime CreatedAt { get; set; }
    public DateTime? LastRunAt { get; set; }
    public int? ResultGroupCount { get; set; }
}
