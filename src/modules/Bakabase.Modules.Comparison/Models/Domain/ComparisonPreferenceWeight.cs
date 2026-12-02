using System.ComponentModel.DataAnnotations;

namespace Bakabase.Modules.Comparison.Models.Domain;

public enum ComparisonPreferenceDimension
{
    MetadataCoverage = 1,
    Size = 2
}

public record ComparisonPreferenceWeight(ComparisonPreferenceDimension Dimension, [property: Range(0, 100)] int Weight)
{
    public static List<ComparisonPreferenceWeight> Defaults() =>
        [new(ComparisonPreferenceDimension.MetadataCoverage, 1), new(ComparisonPreferenceDimension.Size, 0)];

    public static void Validate(IReadOnlyList<ComparisonPreferenceWeight> weights)
    {
        if (weights.Count == 0 || weights.Any(w => w == null || !Enum.IsDefined(w.Dimension) || w.Weight < 0 || w.Weight > 100) ||
            !weights.Any(w => w.Weight > 0) ||
            weights.Select(w => w.Dimension).Distinct().Count() != weights.Count)
            throw new ArgumentException("Provide distinct comparison dimensions with weights from 0 to 100 and at least one positive weight.");
    }
}
