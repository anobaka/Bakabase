using Bakabase.InsideWorld.Models.Constants;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.Vndb;

namespace Bakabase.Service.Components.IdentityLookups;

public class VndbIdentityLookup(VndbClient client) : IExternalIdentityLookup
{
    public ThirdPartyId ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.Vndb;

    public async Task<ExternalIdentityDetail?> Lookup(string sourceKey, CancellationToken ct)
    {
        var vn = await client.GetAsync(sourceKey, ct);

        return vn == null
            ? null
            : new ExternalIdentityDetail(sourceKey, vn.DisplayName,
                vn.Image?.Url is { } cover ? [cover] : null);
    }
}
