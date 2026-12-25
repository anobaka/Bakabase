using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Components;
using Bakabase.Modules.Preference.Models.Input;
using Bakabase.Modules.Preference.Models.View;
using Bakabase.Service.Components.RemoteAccess;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

[Route("preference")]
public class PreferenceController(
    IPreferenceService service,
    PreferenceMembershipCountCache membershipCounts) : Controller
{
    [HttpGet("profiles")]
    [SwaggerOperation(OperationId = "GetAllPreferenceProfiles")]
    [RemoteAccessible]
    public async Task<ListResponse<PreferenceProfileViewModel>> GetAll()
    {
        var dbs = await service.GetAllDbModels();
        return new ListResponse<PreferenceProfileViewModel>(
            dbs.Select(db => PreferenceProfileViewModel.From(db, membershipCounts.Get(db.Id))));
    }

    [HttpGet("profiles/{id:int}")]
    [SwaggerOperation(OperationId = "GetPreferenceProfile")]
    [RemoteAccessible]
    public async Task<SingletonResponse<PreferenceProfileViewModel?>> Get(int id)
    {
        var db = await service.GetDbModel(id);
        return new SingletonResponse<PreferenceProfileViewModel?>(
            db is null ? null : PreferenceProfileViewModel.From(db, membershipCounts.Get(db.Id)));
    }

    [HttpPost("profiles")]
    [SwaggerOperation(OperationId = "AddPreferenceProfile")]
    public async Task<SingletonResponse<PreferenceProfileViewModel>> Add()
    {
        var db = await service.Add();
        return new SingletonResponse<PreferenceProfileViewModel>(PreferenceProfileViewModel.From(db));
    }

    [HttpPatch("profiles/{id:int}")]
    [SwaggerOperation(OperationId = "PatchPreferenceProfile")]
    public async Task<BaseResponse> Patch(int id, [FromBody] PreferenceProfilePatchInputModel model)
    {
        await service.Patch(id, model);
        return BaseResponseBuilder.Ok;
    }

    [HttpDelete("profiles/{id:int}")]
    [SwaggerOperation(OperationId = "DeletePreferenceProfile")]
    public async Task<BaseResponse> Delete(int id)
    {
        await service.Delete(id);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("profiles/{id:int}/duplicate")]
    [SwaggerOperation(OperationId = "DuplicatePreferenceProfile")]
    public async Task<BaseResponse> Duplicate(int id)
    {
        await service.Duplicate(id);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("clear-all-caches")]
    [SwaggerOperation(OperationId = "ClearAllPreferenceCaches")]
    public async Task<BaseResponse> ClearAllCaches()
    {
        await service.ClearAllCaches();
        await service.RunNow();
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("run")]
    [SwaggerOperation(OperationId = "RunPreferenceScoringNow")]
    public async Task<BaseResponse> RunNow()
    {
        await service.RunNow();
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("resource/{resourceId:int}/diagnosis")]
    [SwaggerOperation(OperationId = "GetPreferenceDiagnosisForResource")]
    [RemoteAccessible]
    public async Task<ListResponse<ResourcePreferenceDiagnosisViewModel>> Diagnosis(
        int resourceId,
        CancellationToken ct)
    {
        var rows = await service.GetDiagnosisForResource(resourceId, ct);
        return new ListResponse<ResourcePreferenceDiagnosisViewModel>(rows);
    }

    [HttpGet("resource/{resourceId:int}/similar")]
    [SwaggerOperation(OperationId = "GetSimilarResourcesForResource")]
    [RemoteAccessible]
    public async Task<ListResponse<SimilarResourceItemViewModel>> Similar(
        int resourceId,
        [FromQuery] int count = 12,
        CancellationToken ct = default)
    {
        var items = await service.GetSimilarResources(resourceId, count, ct);
        return new ListResponse<SimilarResourceItemViewModel>(items);
    }

    [HttpPost("feedback")]
    [SwaggerOperation(OperationId = "RecordPreferenceFeedback")]
    [RemoteAccessible]
    public async Task<SingletonResponse<PreferenceFeedbackViewModel>> RecordFeedback(
        [FromBody] PreferenceFeedbackInputModel model,
        CancellationToken ct)
    {
        var saved = await service.RecordFeedback(model, ct);
        return new SingletonResponse<PreferenceFeedbackViewModel>(saved);
    }

    [HttpPost("feedback/{feedbackId:int}/revoke")]
    [SwaggerOperation(OperationId = "RevokePreferenceFeedbackById")]
    [RemoteAccessible]
    public async Task<BaseResponse> RevokeFeedbackById(int feedbackId, CancellationToken ct)
    {
        await service.RevokeFeedbackById(feedbackId, ct);
        return BaseResponseBuilder.Ok;
    }

    [HttpPost("feedback/revoke-target")]
    [SwaggerOperation(OperationId = "RevokePreferenceFeedbackByTarget")]
    [RemoteAccessible]
    public async Task<BaseResponse> RevokeFeedbackByTarget(
        [FromBody] PreferenceRevokeTargetInputModel model,
        CancellationToken ct)
    {
        await service.RevokeFeedbackByTarget(model, ct);
        return BaseResponseBuilder.Ok;
    }

    [HttpGet("feedbacks")]
    [SwaggerOperation(OperationId = "GetRecentPreferenceFeedbacks")]
    [RemoteAccessible]
    public async Task<ListResponse<PreferenceFeedbackViewModel>> GetRecentFeedbacks(
        [FromQuery] int limit = 50,
        [FromQuery] bool includeRevoked = false,
        CancellationToken ct = default)
    {
        var list = await service.GetRecentFeedbacks(limit, includeRevoked, ct);
        return new ListResponse<PreferenceFeedbackViewModel>(list);
    }

    [HttpPost("evaluate-batch")]
    [SwaggerOperation(OperationId = "EvaluatePreferenceBatch")]
    [RemoteAccessible]
    public async Task<SingletonResponse<PreferenceBatchEvaluateResponseViewModel>> EvaluateBatch(
        [FromBody] PreferenceBatchEvaluateInputModel model,
        CancellationToken ct)
    {
        var res = await service.EvaluateBatch(model, ct);
        return new SingletonResponse<PreferenceBatchEvaluateResponseViewModel>(res);
    }
}
