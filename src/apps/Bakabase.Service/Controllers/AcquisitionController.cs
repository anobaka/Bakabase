using Bakabase.Abstractions.Components.FileSystem;
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain;
using Bakabase.Modules.Acquisition.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Acquisition.Abstractions.Services;
using Bakabase.Modules.Acquisition.Components;
using Bakabase.Modules.Acquisition.Models.Input;
using Bakabase.Service.Components.Acquisition;
using Bakabase.Service.Models.View;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;
using Bakabase.Service.Components.Acquisition.Planning;
using Microsoft.AspNetCore.Http;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Swashbuckle.AspNetCore.Annotations;
using Bakabase.Service.Components.Federation;

namespace Bakabase.Service.Controllers;

[ApiController]
[Route("~/acquisition")]
public class AcquisitionController(
    IAcquisitionService service,
    IAcquisitionLeadService leads,
    Bakabase.Abstractions.Services.IPlaceholderResourceService placeholders,
    Components.Acquisition.AcquisitionInboxService inbox,
    Components.Acquisition.AcquisitionSetupService setup,
    IBOptionsManager<Bakabase.Modules.Acquisition.Models.Domain.AcquisitionOptions> options,
    AcquisitionDownloadContinuationService? continuation = null)
    : ControllerBase
{
    [HttpGet("throughput"), RemoteAccessible]
    [SwaggerOperation(OperationId = "GetAcquisitionThroughput")]
    public SingletonResponse<AcquisitionThroughputView> GetThroughput(
        [FromServices] AcquisitionThroughputHistory history, [FromQuery] bool includeHistory = false) =>
        new(history.Get(includeHistory));

    /// <summary>
    /// Known routes for resources without local files. Availability and ownership are not probed.
    /// Filters: all, withSources, withoutSources, unsupported. This only reads server data; it
    /// takes no filesystem path and does not launch the acquisition's user-side actions.
    /// </summary>
    [HttpGet("candidates")]
    [SwaggerOperation(OperationId = "SearchAcquisitionCandidates")]
    [RemoteAccessible]
    public async Task<SingletonResponse<AcquisitionCandidatePageViewModel>> SearchCandidates(
        [FromServices] AcquisitionCandidateService candidates,
        [FromQuery] string? keyword = null, [FromQuery] int page = 1, [FromQuery] int pageSize = 24,
        [FromQuery] string filter = "all")
    {
        try
        {
            return new(await candidates.SearchAsync(keyword, page, pageSize, filter,
                HttpContext.RequestAborted));
        }
        catch (ArgumentException ex)
        {
            return SingletonResponseBuilder<AcquisitionCandidatePageViewModel>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// The same known routes and workflows as the overview, for one resource. Local resources and
    /// missing IDs return an empty page; platform accounts and remote links are never probed.
    /// </summary>
    [HttpGet("candidates/{resourceId:int}")]
    [SwaggerOperation(OperationId = "GetAcquisitionCandidate")]
    [RemoteAccessible]
    public async Task<SingletonResponse<AcquisitionCandidatePageViewModel>> GetCandidate(int resourceId,
        [FromServices] AcquisitionCandidateService candidates) =>
        new(await candidates.GetAsync(resourceId, HttpContext.RequestAborted));

    /// <summary>
    /// Start from a link and nothing else. The link is resolved to a resource — matched against one
    /// that already exists, or created — and then acquired the ordinary way. This is what the
    /// browser script calls, and it is the shortest path from "I found this" to "it is coming".
    /// </summary>
    [HttpPost("from-url")]
    [SwaggerOperation(OperationId = "CreateAcquisitionFromUrl")]
    public async Task<SingletonResponse<AcquisitionTask>> CreateFromUrl(
        [FromBody] AcquisitionFromUrlInputModel model)
    {
        try
        {
            var placeholder = await placeholders.CreateOrMatchBySharedUrl(model.Url);
            var lead = await leads.FindByValue(AcquisitionLeadKind.SharedPage, model.Url);

            var task = await service.CreateAsync(placeholder.ResourceId, AcquisitionLeadKind.SharedPage,
                model.Url, lead?.Id, model.RecipeDefinitionId, model.CollectionId);

            return new SingletonResponse<AcquisitionTask>(task);
        }
        catch (InvalidOperationException e)
        {
            return SingletonResponseBuilder<AcquisitionTask>.BuildBadRequest(e.Message);
        }
    }

    /// <summary>
    /// Reads a list of things to get without creating anything.
    /// <para>
    /// A spreadsheet is read wrongly more often than it fails to be read, so the preview's whole
    /// job is letting the user see what was understood before any of it is committed to.
    /// </para>
    /// </summary>
    [HttpPost("shared-list/preview")]
    [SwaggerOperation(OperationId = "PreviewSharedList")]
    public async Task<ListResponse<SharedListPreviewRow>> PreviewSharedList(IFormFile file,
        [FromServices] SharedListImportService importer)
    {
        await using var content = file.OpenReadStream();

        try
        {
            return new ListResponse<SharedListPreviewRow>(
                await importer.PreviewAsync(content, file.FileName));
        }
        catch (FormatException ex)
        {
            return ListResponseBuilder<SharedListPreviewRow>.BuildBadRequest(ex.Message);
        }
    }

    /// <summary>
    /// Turns the rows the user confirmed into resources, and optionally starts getting them.
    /// The rows are sent back rather than the file: what is imported is what was on screen.
    /// </summary>
    [HttpPost("shared-list/import")]
    [SwaggerOperation(OperationId = "ImportSharedList")]
    public async Task<SingletonResponse<SharedListImportResult>> ImportSharedList(
        [FromBody] SharedListImportInputModel model,
        [FromServices] SharedListImportService importer)
    {
        var rows = model.Rows
            .Where(r => !string.IsNullOrWhiteSpace(r.Title) || !string.IsNullOrWhiteSpace(r.Url))
            .Select(r => new SharedListRow(r.Title, r.Url, r.Password, r.LineNumber))
            .ToList();

        if (rows.Count == 0)
        {
            return new SingletonResponse<SharedListImportResult>(
                new SharedListImportResult(0, 0, 0, []));
        }

        return new SingletonResponse<SharedListImportResult>(
            await importer.ImportAsync(rows, model.CollectionId, model.StartAcquiring));
    }

    [HttpPost]
    [OwnerOnlyAcquisition]
    [SwaggerOperation(OperationId = "CreateAcquisition")]
    public async Task<SingletonResponse<AcquisitionTask>> Create([FromBody] AcquisitionCreationInputModel model)
    {
        AcquisitionLeadKind kind;
        string value;

        if (model.AcquisitionLeadId is { } leadId)
        {
            var lead = await leads.Get(leadId);

            if (lead == null)
            {
                return SingletonResponseBuilder<AcquisitionTask>.BuildBadRequest(
                    $"Lead #{leadId} no longer exists.");
            }

            (kind, value) = (lead.Kind, lead.Value);
        }
        else if (model.LeadKind is { } k && !string.IsNullOrWhiteSpace(model.LeadValue))
        {
            (kind, value) = (k, model.LeadValue);
        }
        else
        {
            return SingletonResponseBuilder<AcquisitionTask>.BuildBadRequest(
                "Say where to get it from: either a stored lead, or a kind and a value.");
        }

        try
        {
            var task = await service.CreateAsync(model.ResourceId, kind, value, model.AcquisitionLeadId,
                model.RecipeDefinitionId, model.CollectionId);

            return new SingletonResponse<AcquisitionTask>(task);
        }
        catch (InvalidOperationException e)
        {
            // Already has files, already being acquired, no such recipe — all things the user can
            // act on, none of them a server fault.
            return SingletonResponseBuilder<AcquisitionTask>.BuildBadRequest(e.Message);
        }
    }

    [HttpGet]
    [SwaggerOperation(OperationId = "SearchAcquisitions")]
    [RemoteAccessible]
    public async Task<ListResponse<AcquisitionTask>> Search([FromQuery] AcquisitionStatus? status,
        [FromQuery] int? resourceId) =>
        new(await service.SearchAsync(status, resourceId));

    [HttpGet("{id:int}")]
    [SwaggerOperation(OperationId = "GetAcquisition")]
    [RemoteAccessible]
    public async Task<SingletonResponse<AcquisitionTask?>> Get(int id) =>
        new(await service.GetAsync(id));

    [HttpPost("{id:int}/resume")]
    [SwaggerOperation(OperationId = "ResumeAcquisition")]
    public async Task<BaseResponse> Resume(int id, [FromBody] AcquisitionResumeInputModel model)
    {
        try
        {
            await service.ResumeAsync(id, model.SignalJson);
            if (continuation != null && (await service.GetAsync(id))?.WorkflowRunId is { } runId)
                await continuation.SetBackgroundTaskIntentAsync("workflow.run." + runId, AcquisitionDownloadContinuationService.Automatic);
        }
        catch (InvalidOperationException e)
        {
            return BaseResponseBuilder.BuildBadRequest(e.Message);
        }

        return BaseResponseBuilder.Ok;
    }

    [HttpPost("{id:int}/retry")]
    [SwaggerOperation(OperationId = "RetryAcquisition")]
    public async Task<SingletonResponse<AcquisitionTask>> Retry(int id)
    {
        try
        {
            var task = await service.RetryAsync(id);
            if (continuation != null && task.WorkflowRunId is { } runId)
                await continuation.SetBackgroundTaskIntentAsync("workflow.run." + runId, AcquisitionDownloadContinuationService.Automatic);
            return new SingletonResponse<AcquisitionTask>(task);
        }
        catch (InvalidOperationException e)
        {
            return SingletonResponseBuilder<AcquisitionTask>.BuildBadRequest(e.Message);
        }
    }

    [HttpPost("{id:int}/cancel")]
    [SwaggerOperation(OperationId = "CancelAcquisition")]
    [RemoteAccessible]
    public async Task<BaseResponse> Cancel(int id, [FromServices] AcquisitionRuntimeOverviewService runtime,
        [FromQuery] int? expectedRunId = null, [FromQuery] int? expectedRevision = null)
    {
        try
        {
            if (expectedRunId == null && expectedRevision == null)
                await service.CancelAsync(id);
            else
            {
                if (expectedRunId is not > 0 || expectedRevision is not >= 0)
                    return BaseResponseBuilder.BuildBadRequest("PLAN_VERSION_CONFLICT");
                await service.CancelWaitingAsync(id, expectedRunId.Value, expectedRevision.Value, async ct =>
                    (await runtime.GetAsync([id], ct)).SingleOrDefault() is {CanStopWaitingRun: true} current &&
                    current.WorkflowRunId == expectedRunId && current.PlanRevision == expectedRevision);
            }
        }
        catch (InvalidOperationException e)
        {
            return BaseResponseBuilder.BuildBadRequest(e.Message);
        }

        return BaseResponseBuilder.Ok;
    }

    /// <summary>
    /// What is sitting in the inbox, and what each waiting acquisition makes of it. The scores are
    /// the watcher's own reasoning, shown so a user can see why it did or did not claim something.
    /// </summary>
    [HttpGet("inbox")]
    [SwaggerOperation(OperationId = "GetAcquisitionInbox")]
    public async Task<ListResponse<Components.Acquisition.InboxCandidate>> GetInbox() =>
        new(await inbox.ListAsync());

    /// <summary>
    /// Undoes a claim the watcher got wrong: the files go back to the inbox and the acquisition
    /// stops, so they are free for whichever one actually wanted them.
    /// </summary>
    [HttpPost("{id:int}/unclaim")]
    [SwaggerOperation(OperationId = "UnclaimAcquisitionFiles")]
    public async Task<BaseResponse> Unclaim(int id)
    {
        try
        {
            await inbox.UnclaimAsync(id);
        }
        catch (InvalidOperationException e)
        {
            return BaseResponseBuilder.BuildBadRequest(e.Message);
        }

        return BaseResponseBuilder.Ok;
    }

    [HttpGet("options")]
    [SwaggerOperation(OperationId = "GetAcquisitionOptions")]
    public SingletonResponse<Bakabase.Modules.Acquisition.Models.Domain.AcquisitionOptions> GetOptions() =>
        new(options.Value);

    [HttpPut("options")]
    [SwaggerOperation(OperationId = "PutAcquisitionOptions")]
    public async Task<BaseResponse> PutOptions(
        [FromBody] Bakabase.Modules.Acquisition.Models.Domain.AcquisitionOptions model,
        [FromServices] IUserStoragePolicy storagePolicy,
        [FromServices] IMediaPathGuard pathGuard)
    {
        try
        {
            AcquisitionOutputDirectoryResolver.ValidateConfiguredRoot(model.DownloadRootDirectory, storagePolicy);
            model.DownloadRootDirectory = string.IsNullOrWhiteSpace(model.DownloadRootDirectory)
                ? null : Path.GetFullPath(model.DownloadRootDirectory);
            AcquisitionDeliveryDirectoryResolver.ValidateSettings(new AcquisitionDeliverySettings
            {
                RootDirectory = model.DeliveryRootDirectory ?? "",
                DirectoryTemplate = model.DeliveryDirectoryTemplate,
                PartDirectoryTemplate = model.DeliveryPartDirectoryTemplate,
                ContentLayout = model.DeliveryContentLayout ?? throw new ArgumentException("DELIVERY_CONTENT_LAYOUT_INVALID")
            });
            Bakabase.Modules.Workflow.Artifacts.ArtifactStoragePolicies.Validate(model.StoragePolicy);
            Components.FileProcessing.FileProcessingWorkspaceResolver.ValidateConfiguredRoot(model.StoragePolicy.ProcessingWorkspaceDirectory, storagePolicy);
            model.ProcessingWorkspaceDirectory = model.StoragePolicy.ProcessingWorkspaceDirectory;
            Components.FileProcessing.FileProcessingWorkspaceResolver.ValidateConfiguredRoot(model.ProcessingWorkspaceDirectory, storagePolicy);
            foreach (var path in new[] {model.InboxDirectory, model.LibraryRootDirectory, model.DownloadRootDirectory, model.DeliveryRootDirectory, model.ProcessingWorkspaceDirectory, model.StoragePolicy?.ProcessingWorkspaceDirectory})
                if (!string.IsNullOrWhiteSpace(path))
                {
                    storagePolicy.EnsurePathAllowed(path);
                    await GuardSettingsDirectory(path, pathGuard);
                }
            // Older full-options clients omit the independently adjustable global switch.
            await setup.ReplaceOptionsAsync(model, HttpContext.RequestAborted);
            return BaseResponseBuilder.Ok;
        }
        catch (Exception error) when (error is ArgumentException or IOException or UnauthorizedAccessException)
        {
            return BaseResponseBuilder.BuildBadRequest(error.Message);
        }
    }

    /// <summary>
    /// Everything the first-run wizard asked for, applied at once — including the one path mark a
    /// user of this pipeline should never have to learn about.
    /// </summary>
    [HttpPost("setup")]
    [SwaggerOperation(OperationId = "SetUpAcquisition")]
    public async Task<SingletonResponse<Components.Acquisition.AcquisitionSetupResult>> SetUp(
        [FromBody] Components.Acquisition.AcquisitionSetupInputModel model,
        [FromServices] IMediaPathGuard pathGuard)
    {
        try
        {
            foreach (var path in new[] {model.InboxDirectory, model.LibraryRootDirectory, model.DownloadRootDirectory, model.DeliveryRootDirectory, model.ProcessingWorkspaceDirectory, model.StoragePolicy?.ProcessingWorkspaceDirectory})
                if (!string.IsNullOrWhiteSpace(path)) await GuardSettingsDirectory(path, pathGuard);
            return new SingletonResponse<Components.Acquisition.AcquisitionSetupResult>(
                await setup.ApplyAsync(model));
        }
        catch (Exception e) when (e is ArgumentException or IOException or UnauthorizedAccessException)
        {
            return SingletonResponseBuilder<Components.Acquisition.AcquisitionSetupResult>
                .BuildBadRequest(e.Message);
        }
    }

    private async Task GuardSettingsDirectory(string path, IMediaPathGuard pathGuard)
    {
        var remote = HttpContext.GetRemoteAccessContext();
        if (remote is {IsUnrestricted: true} or {IsPaired: true}) return;
        if (!await pathGuard.IsServableAsync(path, HttpContext.RequestAborted))
            throw new UnauthorizedAccessException("This directory is outside the media libraries Bakabase serves.");
    }

    [HttpGet("recipes")]
    [SwaggerOperation(OperationId = "GetAcquisitionRecipes")]
    public async Task<ListResponse<AcquisitionRecipeSummary>> GetRecipes() =>
        new(await service.GetRecipesAsync());

    /// <summary>Previews bounded AI processing of stopped tasks using their current local files.</summary>
    [HttpPost("adaptive-processing/preview")]
    [SwaggerOperation(OperationId = "PreviewAcquisitionAdaptiveProcessingMigration")]
    public async Task<SingletonResponse<AcquisitionAdaptiveMigrationPreview>> PreviewAdaptiveProcessingMigration(
        [FromBody] AcquisitionAdaptiveMigrationInput input,
        [FromServices] AcquisitionAdaptiveMigrationService migration)
    {
        try { return new(await migration.PreviewAsync(input, HttpContext.RequestAborted)); }
        catch (ArgumentException e) { return SingletonResponseBuilder<AcquisitionAdaptiveMigrationPreview>.BuildBadRequest(e.Message); }
    }

    /// <summary>
    /// Creates local processing attempts from unambiguous current task directories. Older
    /// assessment-only runs retain their bounded legacy continuation when no new input is
    /// selected. No download or transfer is created by a local processing attempt.
    /// </summary>
    [HttpPost("adaptive-processing/apply")]
    [SwaggerOperation(OperationId = "ApplyAcquisitionAdaptiveProcessingMigration")]
    public async Task<SingletonResponse<AcquisitionAdaptiveMigrationResult>> ApplyAdaptiveProcessingMigration(
        [FromBody] AcquisitionAdaptiveMigrationApplyInput input,
        [FromServices] AcquisitionAdaptiveMigrationService migration)
    {
        try
        {
            return new(await migration.ApplyAsync(input.PreviewToken, input.TaskIds, HttpContext.RequestAborted));
        }
        catch (ArgumentException e) { return SingletonResponseBuilder<AcquisitionAdaptiveMigrationResult>.BuildBadRequest(e.Message); }
    }
}

/// <param name="Rows">The rows as the user confirmed them, edits and all.</param>
/// <param name="CollectionId">Put them all in this collection, when there is one.</param>
/// <param name="StartAcquiring">Start getting the ones that have a link.</param>
public record SharedListImportInputModel
{
    public List<SharedListImportRow> Rows { get; set; } = [];
    public int? CollectionId { get; set; }
    public bool StartAcquiring { get; set; }
}

/// <summary>One row, as the preview showed it and the user possibly corrected it.</summary>
public record SharedListImportRow
{
    public string? Title { get; set; }
    public string? Url { get; set; }
    public string? Password { get; set; }
    public int LineNumber { get; set; }
}

public sealed record AcquisitionAdaptiveMigrationApplyInput(string PreviewToken,
    IReadOnlyList<int>? TaskIds = null);
