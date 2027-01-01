using Bakabase.Abstractions.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Platform;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Subscription.Abstractions.Components;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Service.Components.Subscription.Providers.Platform;

/// <summary>Every gallery in the ExHentai favourites.</summary>
public class ExHentaiFavoritesProvider(IServiceScopeFactory scopes) : PlatformHoldingProvider(scopes)
{
    public override string Kind => "exhentai.favorites";
    public override string DisplayName => "ExHentai Favorites";
    public override ThirdPartyId? ThirdPartyId => Bakabase.InsideWorld.Models.Constants.ThirdPartyId.ExHentai;
}
