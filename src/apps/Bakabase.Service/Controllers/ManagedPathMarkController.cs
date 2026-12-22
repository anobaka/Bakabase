using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Federation;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers;

public sealed record ManagedPathMarkPage(string LibraryEpoch, PathMark[] Marks, int? NextAfterId);
public sealed record ManagedPathMarkStatus(string LibraryEpoch, int Id, string Path, bool? Exists);

/// <summary>Live owner reads for paired managers. Never accept a caller-supplied filesystem path.</summary>
[ApiController]
[Route(ManagedLibraryOperations.PathMarksPath)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ManagedPathMarkController(BakabaseDbContext db, IPathMarkService marks,
    IUserStoragePolicy storage) : Controller
{
    public override async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
    {
        if (!ManagedSummaryEdits.IsPairedManager(HttpContext))
        {
            context.Result = StatusCode(403, new {code = "ManagementPairingRequired"});
            return;
        }
        // ManagedLibraryEpochFilter compares the supplied epoch with the current library.
        if (!NodeRequestSignature.IsIdentifier(Request.Query["managedLibraryEpoch"].ToString()))
        {
            context.Result = Conflict(new {code = "LibraryEpochChanged"});
            return;
        }
        await next();
    }

    [HttpGet]
    [SwaggerOperation(OperationId = "GetOwnedPathMarks")]
    [ProducesResponseType(typeof(SingletonResponse<ManagedPathMarkPage>), 200)]
    public async Task<IActionResult> Read([FromQuery] string managedLibraryEpoch, CancellationToken ct,
        [FromQuery] int afterId = 0, [FromQuery] int limit = ManagedLibraryOperations.MaximumPageSize)
    {
        if (afterId < 0 || limit is < 1 or > ManagedLibraryOperations.MaximumPageSize)
            return BadRequest(new {code = "InvalidManagedOperation"});

        // Bound enrichment to the requested page. Listing saved rules must never stat remote mounts.
        var ids = await db.PathMarks.AsNoTracking()
            .Where(m => !m.IsDeleted && m.SyncStatus != PathMarkSyncStatus.PendingDelete && m.Id > afterId)
            .OrderBy(m => m.Id).Select(m => m.Id).Take(limit + 1).ToArrayAsync(ct);
        var page = ids.Take(limit).ToHashSet();
        var rows = await marks.GetAll(m => page.Contains(m.Id) && !m.IsDeleted &&
            m.SyncStatus != PathMarkSyncStatus.PendingDelete, PathMarkAdditionalItem.Property | PathMarkAdditionalItem.MediaLibrary);
        ct.ThrowIfCancellationRequested();
        foreach (var mark in rows)
        {
            // Only labels belong here. Library settings and property options may be large or private.
            if (mark.Property is { } property) mark.Property = new Property(property.Pool, property.Id, property.Type, property.Name);
            mark.MediaLibraries = mark.MediaLibraries?.Select(library => new MediaLibraryV2
                {Id = library.Id, Name = library.Name, Color = library.Color}).ToList();
            mark.MediaLibrary = mark.MediaLibraries?.FirstOrDefault();
        }
        return Ok(new SingletonResponse<ManagedPathMarkPage>(new ManagedPathMarkPage(managedLibraryEpoch,
            rows.OrderBy(m => m.Id).ToArray(), ids.Length > limit ? ids[limit - 1] : null)));
    }

    [HttpGet("{id:int}/status")]
    [SwaggerOperation(OperationId = "GetOwnedPathMarkStatus")]
    [ProducesResponseType(typeof(SingletonResponse<ManagedPathMarkStatus>), 200)]
    public async Task<IActionResult> Status(int id, [FromQuery] string managedLibraryEpoch, CancellationToken ct)
    {
        var path = await db.PathMarks.AsNoTracking()
            .Where(m => m.Id == id && !m.IsDeleted && m.SyncStatus != PathMarkSyncStatus.PendingDelete)
            .Select(m => m.Path).SingleOrDefaultAsync(ct);
        if (path == null) return Conflict(new {code = "PathMarkChanged"});
        return Ok(new SingletonResponse<ManagedPathMarkStatus>(new ManagedPathMarkStatus(
            managedLibraryEpoch, id, path, Exists(path))));
    }

    private bool? Exists(string path)
    {
        try
        {
            if (!Path.IsPathFullyQualified(path) || !storage.IsPathAllowed(path)) return null;
            System.IO.File.GetAttributes(path);
            return true;
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException) { return false; }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            return null;
        }
    }
}
