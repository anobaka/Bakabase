using Bakabase.InsideWorld.Models.Constants;
using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;

namespace Bakabase.Service.Components.IdentityLookups;

public class ExHentaiIdentityLookup(ExHentaiClient client) : IExternalIdentityLookup
{
    public ThirdPartyId ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.ExHentai;

    public async Task<ExternalIdentityDetail?> Lookup(string sourceKey, CancellationToken ct)
    {
        // A gallery is addressed by both its number and its token, which is how the source key is
        // stored; either half alone cannot be fetched.
        var parts = sourceKey.Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length != 2)
        {
            return null;
        }

        var gallery = await client.GetGalleryMetadata($"https://exhentai.org/g/{parts[0]}/{parts[1]}/", ct);
        return gallery == null
            ? null
            : new ExternalIdentityDetail(sourceKey, gallery.Name,
                string.IsNullOrEmpty(gallery.CoverUrl) ? null : [gallery.CoverUrl]);
    }
}
