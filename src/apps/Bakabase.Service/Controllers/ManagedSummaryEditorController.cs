using System;
using System.ComponentModel.DataAnnotations;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.CollectionMemo;
using Bakabase.InsideWorld.Business.Components.CollectionMemo.Models.Input;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Acquisition.Planning;
using Bakabase.Service.Components.Federation;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

public sealed class ManagedDraftTitleInput
{
    [Required, Range(0, int.MaxValue)] public int? ExpectedRevision { get; set; }
    [Required, MaxLength(512)] public string Title { get; set; } = null!;
}

public sealed class ManagedMemoNameInput : CollectionMemoTargetInputModel
{
    [Required] public string ExpectedName { get; set; } = null!;
}

public class ManagedMemoRangeInput : CollectionMemoRangeInputModel
{
    [Required] public string ExpectedName { get; set; } = null!;
    public string? ExpectedGlobalStartAt { get; set; }
}

public sealed class ManagedMemoRangeEditInput : ManagedMemoRangeInput
{
    [Range(1, int.MaxValue)] public int RangeId { get; set; }
    [Required] public CollectionMemoRangeInputModel ExpectedRange { get; set; } = null!;
}

/// <summary>Owner-side edits of synchronized content. Only an explicitly paired manager signs these requests.</summary>
[ApiController]
[Route("management/library/summary-edits")]
[RequestSizeLimit(ManagedLibraryOperations.MaximumRequestBytes)]
public sealed class ManagedSummaryEditorController(AcquisitionPlanService plans, CollectionMemoService memos) : Controller
{
    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (!ManagedSummaryEdits.HasEditProof(HttpContext))
        {
            context.Result = StatusCode(403, new {code = "ManagementPairingRequired"});
            return;
        }
        // The global epoch filter checks the current value. Require its presence here as
        // well, including when an older manager calls this route directly.
        if (!NodeRequestSignature.IsIdentifier(Request.Query["managedLibraryEpoch"].ToString()) ||
            Request.Query["managedEditorVersion"].ToString() != ManagedSummaryEdits.ServerVersion)
        {
            context.Result = Conflict(new {code = "ManagedSummaryVersionMismatch"});
            return;
        }
        var executed = await next();
        if (executed.Exception is CollectionMemoChangedException)
        {
            executed.ExceptionHandled = true;
            executed.Result = Changed();
        }
    }

    private ConflictObjectResult Changed() => Conflict(new {code = "ManagedSummaryChanged",
        message = "This item changed on its source device. Refresh before editing again."});

    [HttpPut("acquisition/{id:int}/title")]
    [SwaggerOperation(OperationId = "RenameManagedAcquisitionDraft")]
    public async Task<IActionResult> RenameDraft(int id, [FromBody] ManagedDraftTitleInput input, CancellationToken ct) =>
        await plans.RenameDraftAsync(id, input.Title, input.ExpectedRevision!.Value, ct) ? Ok(new {code = 0}) : Changed();

    [HttpPut("memos/{id:int}/name")]
    [SwaggerOperation(OperationId = "RenameManagedMemoTarget")]
    public async Task<IActionResult> RenameMemo(int id, [FromBody] ManagedMemoNameInput input) =>
        Ok(await memos.UpdateTarget(id, input, input.ExpectedName));

    [HttpPost("memos/{id:int}/ranges")]
    [SwaggerOperation(OperationId = "AddManagedMemoRange")]
    public async Task<IActionResult> AddRange(int id, [FromBody] ManagedMemoRangeInput input) =>
        Ok(await memos.CreateRange(id, input, input.ExpectedName, input.ExpectedGlobalStartAt));

    [HttpPut("memos/{id:int}/ranges")]
    [SwaggerOperation(OperationId = "EditManagedMemoRange")]
    public async Task<IActionResult> EditRange(int id, [FromBody] ManagedMemoRangeEditInput input) =>
        Ok(await memos.UpdateRange(id, input.RangeId, input, input.ExpectedName, input.ExpectedRange, input.ExpectedGlobalStartAt));
}
