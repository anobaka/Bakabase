using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using DomainResource = Bakabase.Abstractions.Models.Domain.Resource;

namespace Bakabase.InsideWorld.Business.Components.Providers.Cover;

/// <summary>
/// Returns covers explicitly set via ReservedProperty.Cover (user-set or enhancer-set).
/// Does NOT fall back to custom Attachment properties to avoid overriding
/// higher-accuracy providers (Steam, DLsite, local file discovery).
/// </summary>
public class ManualCoverProvider(IPropertyValueScopeResolver scopeResolver) : ICoverProvider
{
    public DataOrigin Origin => DataOrigin.Manual;
    public int Priority => 0;

    public bool AppliesTo(DomainResource resource) => true;

    public DataStatus GetStatus(DomainResource resource) => DataStatus.Ready;

    public Task<List<string>?> GetCoversAsync(DomainResource resource, CancellationToken ct) =>
        Task.FromResult(SelectCovers(resource, scopeResolver));

    internal static List<string>? SelectCovers(DomainResource resource, IPropertyValueScopeResolver resolver)
    {
        const int coverId = (int)ResourceProperty.Cover;
        var values = resource.Properties?.GetValueOrDefault((int)PropertyPool.Reserved)
            ?.GetValueOrDefault(coverId)?.Values;
        if (values == null || !values.Any(v => v.Value is List<string> { Count: > 0 })) return null;

        // Missing files count as empty here, so try the next allowed scope even for a non-empty list.
        var priority = resolver.GetPriority(resource, PropertyPool.Reserved, coverId);
        return CoverPathSelection.FirstAvailable(priority.Select(scope =>
            values.FirstOrDefault(v => v.Scope == (int)scope)?.Value as List<string>));
    }

    public Task InvalidateAsync(int resourceId)
    {
        return Task.CompletedTask;
    }
}
