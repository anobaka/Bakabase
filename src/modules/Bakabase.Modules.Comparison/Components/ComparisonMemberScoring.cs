using Bakabase.Abstractions.Models.Domain;
using Bakabase.Modules.Comparison.Models.Domain;

namespace Bakabase.Modules.Comparison.Components;

internal static class ComparisonMemberScoring
{
    private static bool HasValue(object? value) => value switch
    {
        null => false,
        string text => !string.IsNullOrWhiteSpace(text),
        System.Collections.ICollection items => items.Count > 0,
        _ => true
    };

    internal static Dictionary<int, double> Score(IReadOnlyList<int> members, IReadOnlyDictionary<int, Resource> resources,
        IReadOnlyDictionary<int, long?> sizes, IReadOnlyList<ComparisonPreferenceWeight> weights)
    {
        var totals = members.ToDictionary(id => id, _ => 0d);
        var totalWeight = 0;
        foreach (var rule in weights.Where(rule => rule.Weight > 0))
        {
            double? Value(int id) => rule.Dimension switch
            {
                ComparisonPreferenceDimension.MetadataCoverage => resources[id].Properties?.Values.Sum(pool =>
                    pool.Values.Count(property => property.Values?.Any(v => HasValue(v.BizValue)) == true)) ?? 0,
                ComparisonPreferenceDimension.Size => sizes[id],
                _ => throw new ArgumentOutOfRangeException(nameof(rule.Dimension))
            };

            var values = members.ToDictionary(id => id, Value);
            // Apply the same dimensions to every member. An offline entry must not be ranked as a zero-byte file.
            if (values.Values.Any(value => value == null)) continue;
            var maximum = values.Values.Max()!.Value;
            if (maximum == 0) continue;

            totalWeight += rule.Weight;
            foreach (var (id, value) in values)
                totals[id] += rule.Weight * (value!.Value / maximum);
        }
        if (totalWeight > 0)
            foreach (var id in members) totals[id] = totals[id] * 100 / totalWeight;
        return totals;
    }
}
