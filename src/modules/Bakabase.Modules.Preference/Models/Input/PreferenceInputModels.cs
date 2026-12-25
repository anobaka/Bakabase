using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Search.Models.Db;

namespace Bakabase.Modules.Preference.Models.Input;

public class PreferenceProfilePatchInputModel
{
    public string? Name { get; set; }
    public bool? Enabled { get; set; }
    public int? Priority { get; set; }
    public bool UpdateMembershipFilter { get; set; }
    public ResourceSearchFilterGroupDbModel? MembershipFilter { get; set; }
    public List<string>? IgnoredProperties { get; set; }
    public bool? EnableInnerPageSampling { get; set; }
    public List<PreferenceAnchorEntry>? Anchors { get; set; }
}

public class PreferenceFeedbackInputModel
{
    public int? ResourceId { get; set; }
    public string? ExternalTargetKey { get; set; }
    public string? TargetTitle { get; set; }
    public int? ProfileId { get; set; }
    public PreferenceFeedbackVerdict Verdict { get; set; }
    public bool IgnoreCoverStyle { get; set; }
    public string? Uploader { get; set; }
    public List<string>? Tags { get; set; }
    public Dictionary<string, List<string>>? Properties { get; set; }
    public string? CoverDataOrPath { get; set; }
}

public class PreferenceRevokeTargetInputModel
{
    public int? ResourceId { get; set; }
    public string? ExternalTargetKey { get; set; }
}

public class PreferenceCandidateInputModel
{
    public string Key { get; set; } = string.Empty;
    public string? Title { get; set; }
    public string? Uploader { get; set; }
    public string? CoverDataOrPath { get; set; }
    public List<string>? Tags { get; set; }
    public Dictionary<string, List<string>>? Properties { get; set; }
}

public class PreferenceBatchEvaluateInputModel
{
    public int? ProfileId { get; set; }
    public PreferenceTier TargetTier { get; set; } = PreferenceTier.Maybe;
    public List<PreferenceCandidateInputModel> Candidates { get; set; } = new();
}
