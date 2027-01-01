using Bakabase.InsideWorld.Models.Constants;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;

namespace Bakabase.Service.Components.IdentityLookups;

public class DLsiteIdentityLookup(DLsiteClient client) : IExternalIdentityLookup
{
    public ThirdPartyId ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.DLsite;

    public async Task<ExternalIdentityDetail?> Lookup(string sourceKey, CancellationToken ct)
    {
        var detail = await client.ParseWorkDetailById(sourceKey, ct);
        return detail == null
            ? null
            : new ExternalIdentityDetail(sourceKey, detail.Name,
                detail.CoverUrls == null ? null : [..detail.CoverUrls]);
    }
}
