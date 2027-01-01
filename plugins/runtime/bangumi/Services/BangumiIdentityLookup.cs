using Bakabase.InsideWorld.Models.Constants;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.Bangumi;

namespace Bakabase.Service.Components.IdentityLookups;

public class BangumiIdentityLookup(BangumiClient client) : IExternalIdentityLookup
{
    public ThirdPartyId ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.Bangumi;

    public async Task<ExternalIdentityDetail?> Lookup(string sourceKey, CancellationToken ct)
    {
        var detail = await client.ParseDetail($"https://bgm.tv/subject/{sourceKey}");
        return detail == null
            ? null
            : new ExternalIdentityDetail(sourceKey, detail.Name,
                string.IsNullOrEmpty(detail.CoverUrl) ? null : [detail.CoverUrl]);
    }
}
