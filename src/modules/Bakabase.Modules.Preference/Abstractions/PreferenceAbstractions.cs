using Bakabase.Modules.Preference.Models.Db;
using Bakabase.Modules.Preference.Models.Input;
using Bakabase.Modules.Preference.Models.View;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.Modules.Preference.Abstractions;

public interface IPreferenceDbContext
{
    DbSet<PreferenceProfileDbModel> PreferenceProfiles { get; set; }
    DbSet<ResourcePreferenceScoreDbModel> ResourcePreferenceScores { get; set; }
    DbSet<ResourcePreferenceFeatureCacheDbModel> ResourcePreferenceFeatureCaches { get; set; }
    DbSet<PreferenceFeedbackDbModel> PreferenceFeedbacks { get; set; }
}

public interface IPreferenceCacheWarmer
{
    Task WarmAsync(CancellationToken ct = default);
}

public interface IPreferenceService
{
    Task<PreferenceProfileDbModel?> GetDbModel(int id);
    Task<List<PreferenceProfileDbModel>> GetAllDbModels();
    Task<PreferenceProfileDbModel> Add(string? name = null);
    Task Patch(int id, PreferenceProfilePatchInputModel model);
    Task Delete(int id);
    Task Duplicate(int id);
    Task ClearAllCaches();
    Task RunNow();
    Task RunScoring(Func<int, string?, Task>? progress, CancellationToken ct = default);
    Task<List<ResourcePreferenceDiagnosisViewModel>> GetDiagnosisForResource(int resourceId, CancellationToken ct = default);
    Task<List<SimilarResourceItemViewModel>> GetSimilarResources(int resourceId, int count = 12, CancellationToken ct = default);
    Task<PreferenceFeedbackViewModel> RecordFeedback(PreferenceFeedbackInputModel input, CancellationToken ct = default);
    Task<bool> RevokeFeedbackById(int feedbackId, CancellationToken ct = default);
    Task<bool> RevokeFeedbackByTarget(PreferenceRevokeTargetInputModel input, CancellationToken ct = default);
    Task<List<PreferenceFeedbackViewModel>> GetRecentFeedbacks(int limit = 50, bool includeRevoked = false, CancellationToken ct = default);
    Task<PreferenceBatchEvaluateResponseViewModel> EvaluateBatch(PreferenceBatchEvaluateInputModel input, CancellationToken ct = default);
}
