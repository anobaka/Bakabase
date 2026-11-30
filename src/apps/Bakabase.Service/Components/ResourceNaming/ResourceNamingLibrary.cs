using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.Service.Components.ResourceNaming;

public sealed class ResourceNamingLibrary(BakabaseDbContext db, IResourceMoveService moves,
    IEnumerable<IServableRootProvider> rootProviders) : IResourceNamingLibrary
{
    public async Task<IReadOnlyCollection<string>> GetRootPathsAsync(CancellationToken ct)
    {
        // For mutations a failed provider must fail the operation; the read-only serving cache may omit failed providers.
        var roots = new HashSet<string>(StringComparer.Ordinal);
        foreach (var provider in rootProviders) roots.UnionWith(await provider.GetRootsAsync(ct));
        return roots;
    }

    public async Task<IReadOnlyList<ResourceNamingBinding>> GetBindingsAsync(CancellationToken ct) =>
        await db.ResourcesV2.AsNoTracking().Where(r => r.Path != null && r.Path != "")
            .Select(r => new ResourceNamingBinding(r.Id, r.Path!)).ToListAsync(ct);

    public async Task<string> QueueRenameAsync(int id, string expectedSource, string destinationParent, string name, string requestId)
    {
        var result = await moves.RenameDirectory(id, expectedSource, destinationParent, name, requestId);
        return result.Data?.BatchId ?? throw new InvalidOperationException(result.Message ?? "RN_MANAGED");
    }
}
