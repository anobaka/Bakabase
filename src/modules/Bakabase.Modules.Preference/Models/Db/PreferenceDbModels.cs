using System.ComponentModel.DataAnnotations;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Modules.Preference.Models.Db;

public record PreferenceProfileDbModel
{
    [Key] public int Id { get; set; }
    public string Name { get; set; } = null!;
    public bool Enabled { get; set; } = true;
    public int Priority { get; set; }

    /// <summary>JSON: <see cref="Bakabase.Modules.Search.Models.Db.ResourceSearchFilterGroupDbModel"/>.</summary>
    public string? MembershipFilterJson { get; set; }

    /// <summary>JSON: List of "Pool:PropertyId" strings excluded from training and scoring.</summary>
    public string? IgnoredPropertiesJson { get; set; }

    /// <summary>Whether background feature extraction samples inner images in addition to the cover.</summary>
    public bool EnableInnerPageSampling { get; set; }

    /// <summary>JSON: List of <see cref="PreferenceAnchorEntry"/> (auto-promoted &amp; manual creators/series).</summary>
    public string? AnchorsJson { get; set; }

    /// <summary>JSON: <see cref="PreferenceThresholds"/> calibrated via out-of-fold positive quantiles.</summary>
    public string? ThresholdsJson { get; set; }

    /// <summary>JSON: <see cref="PreferenceModelSnapshot"/> linear weights &amp; visual memory bank.</summary>
    public string? ModelSnapshotJson { get; set; }

    public DateTime CreatedAt { get; set; } = DateTime.Now;
    public DateTime? UpdatedAt { get; set; }
}

public record ResourcePreferenceScoreDbModel
{
    public int ResourceId { get; set; }
    public int ProfileId { get; set; }
    public decimal Score { get; set; }
    public PreferenceTier Tier { get; set; } = PreferenceTier.Maybe;
    public bool InnerDivergence { get; set; }
    public string? ReasonsJson { get; set; }
    public string ModelVersion { get; set; } = string.Empty;
    public DateTime EvaluatedAt { get; set; } = DateTime.Now;
}

public record ResourcePreferenceFeatureCacheDbModel
{
    [Key] public int ResourceId { get; set; }
    public string ContentSignature { get; set; } = string.Empty;
    public byte[]? CoverVectorBlob { get; set; }
    public byte[]? InnerVectorBlob { get; set; }
    public string? ExtractedTokensJson { get; set; }
    public DateTime ExtractedAt { get; set; } = DateTime.Now;
}

public record PreferenceFeedbackDbModel
{
    [Key] public int Id { get; set; }
    public int? ProfileId { get; set; }
    public int? ResourceId { get; set; }
    public string? ExternalTargetKey { get; set; }
    public string? TargetTitle { get; set; }
    public PreferenceFeedbackVerdict Verdict { get; set; }
    public bool IgnoreCoverStyle { get; set; }
    public bool Revoked { get; set; }
    public string? SnapshotFeaturesJson { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.Now;
    public DateTime? RevokedAt { get; set; }
}
