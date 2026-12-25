using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Preference.Models.Db;
using Bakabase.Modules.Search.Models.Db;

namespace Bakabase.Modules.Preference.Models.View;

public class PreferenceProfileViewModel
{
    public int Id { get; set; }
    public string Name { get; set; } = string.Empty;
    public bool Enabled { get; set; }
    public int Priority { get; set; }
    public ResourceSearchFilterGroupDbModel? MembershipFilter { get; set; }
    public List<string> IgnoredProperties { get; set; } = new();
    public bool EnableInnerPageSampling { get; set; }
    public List<PreferenceAnchorEntry> Anchors { get; set; } = new();
    public PreferenceThresholds Thresholds { get; set; } = new();
    public int PositiveSampleCount { get; set; }
    public int NegativeSampleCount { get; set; }
    public int? LastMatchedResourceCount { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    public static PreferenceProfileViewModel From(PreferenceProfileDbModel db, int? lastMatchedResourceCount = null)
    {
        var model = string.IsNullOrEmpty(db.ModelSnapshotJson)
            ? null
            : JsonSerializer.Deserialize<PreferenceModelSnapshot>(db.ModelSnapshotJson, JsonOptions);

        return new PreferenceProfileViewModel
        {
            Id = db.Id,
            Name = db.Name,
            Enabled = db.Enabled,
            Priority = db.Priority,
            MembershipFilter = string.IsNullOrEmpty(db.MembershipFilterJson)
                ? null
                : JsonSerializer.Deserialize<ResourceSearchFilterGroupDbModel>(db.MembershipFilterJson, JsonOptions),
            IgnoredProperties = string.IsNullOrEmpty(db.IgnoredPropertiesJson)
                ? new()
                : JsonSerializer.Deserialize<List<string>>(db.IgnoredPropertiesJson, JsonOptions) ?? new(),
            EnableInnerPageSampling = db.EnableInnerPageSampling,
            Anchors = string.IsNullOrEmpty(db.AnchorsJson)
                ? new()
                : JsonSerializer.Deserialize<List<PreferenceAnchorEntry>>(db.AnchorsJson, JsonOptions) ?? new(),
            Thresholds = string.IsNullOrEmpty(db.ThresholdsJson)
                ? new()
                : JsonSerializer.Deserialize<PreferenceThresholds>(db.ThresholdsJson, JsonOptions) ?? new(),
            PositiveSampleCount = model?.PositiveSampleCount ?? 0,
            NegativeSampleCount = model?.NegativeSampleCount ?? 0,
            LastMatchedResourceCount = lastMatchedResourceCount,
            CreatedAt = db.CreatedAt,
            UpdatedAt = db.UpdatedAt,
        };
    }
}

public class ResourcePreferenceDiagnosisViewModel
{
    public int ProfileId { get; set; }
    public string ProfileName { get; set; } = string.Empty;
    public bool ProfileEnabled { get; set; }
    public int Priority { get; set; }
    public decimal Score { get; set; }
    public PreferenceTier Tier { get; set; }
    public bool InnerDivergence { get; set; }
    public PreferenceThresholds Thresholds { get; set; } = new();
    public PreferenceFeedbackVerdict? FeedbackVerdict { get; set; }
    public bool IgnoreCoverStyle { get; set; }
    public List<PreferenceReasonItem> Reasons { get; set; } = new();
    public DateTime EvaluatedAt { get; set; }
}

public class SimilarResourceItemViewModel
{
    public int ResourceId { get; set; }
    public decimal? PreferenceScore { get; set; }
    public PreferenceTier? PreferenceTier { get; set; }
    public decimal Similarity { get; set; }
    public string RelationHint { get; set; } = string.Empty;
}

public class PreferenceFeedbackViewModel
{
    public int Id { get; set; }
    public int? ProfileId { get; set; }
    public int? ResourceId { get; set; }
    public string? ExternalTargetKey { get; set; }
    public string? TargetTitle { get; set; }
    public PreferenceFeedbackVerdict Verdict { get; set; }
    public bool IgnoreCoverStyle { get; set; }
    public bool Revoked { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime? RevokedAt { get; set; }
}

public class PreferenceCandidateResultViewModel
{
    public string Key { get; set; } = string.Empty;
    public decimal Score { get; set; }
    public PreferenceTier Tier { get; set; }
    public decimal Threshold { get; set; }
    public decimal MarginToThreshold { get; set; }
    public bool Recommended { get; set; }
    public bool Borderline { get; set; }
    public bool Liked { get; set; }
    public bool Dismissed { get; set; }
    public List<PreferenceReasonItem> Reasons { get; set; } = new();
}

public class PreferenceBatchEvaluateResponseViewModel
{
    public int? ProfileId { get; set; }
    public string? ProfileName { get; set; }
    public PreferenceThresholds Thresholds { get; set; } = new();
    public decimal ActiveThreshold { get; set; }
    public int RecommendedCount { get; set; }
    public int BorderlineCount { get; set; }
    public List<PreferenceCandidateResultViewModel> Results { get; set; } = new();
}
