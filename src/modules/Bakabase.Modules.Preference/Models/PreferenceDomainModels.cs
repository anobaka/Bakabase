using Bakabase.Abstractions.Models.Domain;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Modules.Preference.Models;

public record PreferenceThresholds
{
    public decimal StronglyRecommended { get; set; } = 68m;
    public decimal Recommended { get; set; } = 50m;
    public decimal Maybe { get; set; } = 32m;

    public PreferenceTier Classify(decimal score)
    {
        if (score >= StronglyRecommended) return PreferenceTier.StronglyRecommended;
        if (score >= Recommended) return PreferenceTier.Recommended;
        if (score >= Maybe) return PreferenceTier.Maybe;
        return PreferenceTier.Low;
    }

    public decimal GetCutoff(PreferenceTier tier) => tier switch
    {
        PreferenceTier.StronglyRecommended => StronglyRecommended,
        PreferenceTier.Recommended => Recommended,
        PreferenceTier.Maybe => Maybe,
        _ => 0m,
    };
}

public record PreferenceAnchorEntry
{
    public string Key { get; set; } = string.Empty;
    public string DisplayLabel { get; set; } = string.Empty;
    public string Kind { get; set; } = "creator"; // creator | series | uploader | tag
    public bool AlwaysRecommend { get; set; } = true;
    public int PositiveCount { get; set; }
    public int NegativeCount { get; set; }
    public bool IsManual { get; set; }
}

public record PreferenceReasonItem
{
    public string Code { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public decimal Delta { get; set; }
    public string Kind { get; set; } = "feature"; // anchor | visual | property | title | inner_divergence
}

public class PreferenceModelSnapshot
{
    public string Version { get; set; } = "v1";
    public float Bias { get; set; }
    public float VisualWeight { get; set; } = 1.6f;
    public int PositiveSampleCount { get; set; }
    public int NegativeSampleCount { get; set; }
    public Dictionary<string, float> FeatureWeights { get; set; } = new(StringComparer.Ordinal);
    public Dictionary<string, string> FeatureLabels { get; set; } = new(StringComparer.Ordinal);
    public float[]? PosCentroid { get; set; }
    public float[]? NegCentroid { get; set; }
    public List<float[]> PosExemplars { get; set; } = new();
    public List<float[]> NegExemplars { get; set; } = new();
}

public class PreferenceProfile
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool Enabled { get; set; } = true;
    public int Priority { get; set; }
    public ResourceSearchFilterGroup? MembershipFilter { get; set; }
    public HashSet<string> IgnoredPropertyKeys { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public bool EnableInnerPageSampling { get; set; }
    public List<PreferenceAnchorEntry> Anchors { get; set; } = new();
    public PreferenceThresholds Thresholds { get; set; } = new();
    public PreferenceModelSnapshot Model { get; set; } = new();
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}

public class PreferenceExtractedFeatures
{
    public float[]? CoverVector { get; set; }
    public float[]? InnerVector { get; set; }
    public Dictionary<string, string> FeatureLabels { get; set; } = new(StringComparer.Ordinal);
    public List<string> Creators { get; set; } = new();
    public string? SeriesStem { get; set; }
    public string? Uploader { get; set; }
}
