using System;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Events;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Models.Db;
using Bakabase.Modules.Acquisition.Abstractions.Models.Db;
using Bakabase.Modules.Collection.Abstractions.Models.Db;
using Bakabase.Modules.Property.Abstractions.Models.Db;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>Metadata-only deletions whose caller validates current ownership in the same write transaction.</summary>
public static class ResourceRecordCleanup
{
    public static async Task DeleteWithinTransaction(BakabaseDbContext db, int[] ids, CancellationToken ct)
    {
        if (ids.Length == 0) return;
        if (db.Database.CurrentTransaction == null)
            throw new InvalidOperationException("A verified resource deletion requires a transaction.");

        await db.CustomPropertyValues.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.ReservedPropertyValues.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.ResourceSourceLinks.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.ResourceExternalIdentities.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.PropertyValueScopePreferences.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.PropertyMarkEffects.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.MediaLibraryResourceMappings.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.AcquisitionLeads.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.CollectionResourceMappings.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await db.ResourceMatchSuggestions.Where(x => ids.Contains(x.ResourceId) || ids.Contains(x.CandidateResourceId)).ExecuteDeleteAsync(ct);
        await db.Set<AcquisitionTaskDbModel>().Where(x => x.ResourceId.HasValue && ids.Contains(x.ResourceId.Value)).ExecuteDeleteAsync(ct);
        await db.ResourceCaches.Where(x => ids.Contains(x.ResourceId)).ExecuteDeleteAsync(ct);
        await Bakabase.Modules.Comparison.Services.ComparisonResultCleanup.RemoveResourcesAsync(db, ids, ct);
        await db.ResourcesV2.Where(x => ids.Contains(x.Id)).ExecuteDeleteAsync(ct);
    }

    public static void PublishCommitted(IServiceProvider services, int[] ids)
    {
        if (ids.Length == 0) return;
        var cache = services.GetRequiredService<GlobalCacheVault>();
        foreach (var type in new[] {
            typeof(CustomPropertyValueDbModel), typeof(ReservedPropertyValue), typeof(ResourceSourceLinkDbModel),
            typeof(ResourceExternalIdentityDbModel), typeof(PropertyValueScopePreferenceDbModel), typeof(PropertyMarkEffectDbModel),
            typeof(MediaLibraryResourceMappingDbModel), typeof(AcquisitionLeadDbModel), typeof(CollectionResourceMappingDbModel),
            typeof(ResourceMatchSuggestionDbModel), typeof(AcquisitionTaskDbModel), typeof(ResourceCacheDbModel), typeof(ResourceDbModel)
        }) cache.TryRemove(type.FullName!, out _);
        if (services.GetRequiredService<IResourceService>() is ResourceService resources)
            foreach (var id in ids) resources.TryDeleteLocalCoverThumbnail(id);
        services.GetRequiredService<IResourceDataChangeEventPublisher>().PublishResourcesRemoved(ids);
    }
}
