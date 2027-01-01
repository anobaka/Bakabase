using Bakabase.InsideWorld.Models.Constants;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.Steam;

namespace Bakabase.Service.Components.IdentityLookups;

public class SteamIdentityLookup(SteamClient client) : IExternalIdentityLookup
{
    public ThirdPartyId ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.Steam;

    public async Task<ExternalIdentityDetail?> Lookup(string sourceKey, CancellationToken ct)
    {
        if (!int.TryParse(sourceKey, out var appId))
        {
            return null;
        }

        var details = await client.GetAppDetails(appId, ct: ct);
        return details == null
            ? null
            : new ExternalIdentityDetail(sourceKey, details.Name,
                string.IsNullOrEmpty(details.HeaderImage) ? null : [details.HeaderImage]);
    }
}
