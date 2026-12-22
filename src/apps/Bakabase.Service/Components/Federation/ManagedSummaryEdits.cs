using System;
using System.Linq;
using Bakabase.Modules.Federation.Security;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Service.Components.RemoteAccess;
using Bakabase.Service.Components.ServerData;
using Microsoft.AspNetCore.Http;
using Newtonsoft.Json.Linq;

namespace Bakabase.Service.Components.Federation;

internal static class ManagedSummaryEdits
{
    internal const string OwnerPath = ManagedSummaryEditProof.OwnerPath;
    internal static string ServerVersion => ServerAppDataImport.RunningVersion.ToString();

    internal static bool IsEdit(string operation) => operation is
        "renameAcquisitionDraft" or "renameMemoTarget" or "addMemoRange" or "editMemoRange";

    internal static bool IsSignedManagementPath(HttpRequest request) =>
        (request.Path.Equals(new PathString("/management/library/info")) ||
         request.Path.StartsWithSegments(ManagedLibraryOperations.PathMarksPath) ||
         request.Path.StartsWithSegments(OwnerPath)) &&
        RemoteRequestSignature.TryParseHeader(request.Headers.Authorization.ToString()) != null;

    internal static bool IsPairedManager(HttpContext context) =>
        context.GetRemoteAccessContext() is {IsPaired: true} && IsSignedManagementPath(context.Request);

    internal static bool HasEditProof(HttpContext context)
    {
        if (!IsPairedManager(context) || context.Request.ContentLength is not (> 0 and <= RemoteRequestSignature.MaxHashedBodyBytes))
            return false;
        var key = RemoteRequestSignature.FromBase64Url(context.GetRemoteAccessContext()!.Device!.Key);
        return ManagedSummaryEditProof.Verify(key, context.Request.Headers.Authorization.ToString(),
            context.Request.Headers[ManagedSummaryEditProof.Header].ToString());
    }

    internal static void Validate(ManagedLibraryRequest request)
    {
        static FederationAccessException Invalid() =>
            new("InvalidManagedOperation", 400, "Provide only the editable fields and their original values.");
        if (request.Ids != null || request.Query is {Count: > 0}) throw Invalid();
        if (request.Operation == "summaryEditCapability")
        {
            if (request.Id != null || request.Body != null) throw Invalid();
            return;
        }
        if (request.Id is not > 0 || request.Body is not JObject body) throw Invalid();
        string[] allowed = request.Operation switch
        {
            "renameAcquisitionDraft" => ["expectedRevision", "title"],
            "renameMemoTarget" => ["expectedName", "name"],
            "addMemoRange" => ["expectedName", "startAt", "endAt", "url", "note", "expectedGlobalStartAt"],
            "editMemoRange" => ["expectedName", "startAt", "endAt", "url", "note", "expectedGlobalStartAt", "rangeId", "expectedRange"],
            _ => throw Invalid()
        };
        if (body.Properties().Any(p => !allowed.Contains(p.Name))) throw Invalid();
        if (request.Operation == "editMemoRange" &&
            (body["expectedRange"] is not JObject range || range.Properties().Any(p => p.Name is not ("startAt" or "endAt" or "url" or "note"))))
            throw Invalid();
    }
}
