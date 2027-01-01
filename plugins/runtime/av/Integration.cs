using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.Modules.ThirdParty.ThirdParties.Airav;
using Bakabase.Modules.ThirdParty.ThirdParties.Av;
using Bakabase.Modules.ThirdParty.ThirdParties.Avsex;
using Bakabase.Modules.ThirdParty.ThirdParties.Avsox;
using Bakabase.Modules.ThirdParty.ThirdParties.CNMDB;
using Bakabase.Modules.ThirdParty.ThirdParties.DMM;
using Bakabase.Modules.ThirdParty.ThirdParties.Dahlia;
using Bakabase.Modules.ThirdParty.ThirdParties.FC2;
using Bakabase.Modules.ThirdParty.ThirdParties.Faleno;
using Bakabase.Modules.ThirdParty.ThirdParties.Fantastica;
using Bakabase.Modules.ThirdParty.ThirdParties.Fc2hub;
using Bakabase.Modules.ThirdParty.ThirdParties.Freejavbt;
using Bakabase.Modules.ThirdParty.ThirdParties.GetchuDl;
using Bakabase.Modules.ThirdParty.ThirdParties.Iqqtv;
using Bakabase.Modules.ThirdParty.ThirdParties.Jav321;
using Bakabase.Modules.ThirdParty.ThirdParties.Javbus;
using Bakabase.Modules.ThirdParty.ThirdParties.Javday;
using Bakabase.Modules.ThirdParty.ThirdParties.Javdb;
using Bakabase.Modules.ThirdParty.ThirdParties.Javlibrary;
using Bakabase.Modules.ThirdParty.ThirdParties.Lulubar;
using Bakabase.Modules.ThirdParty.ThirdParties.Mmtv;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Bakabase.Integrations.av;

public static class Integration
{
    public static void Register(IServiceCollection services)
    {
        services.TryAddSingleton<AiravClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<AiravClient>());
        services.TryAddSingleton<AvsexClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<AvsexClient>());
        services.TryAddSingleton<AvsoxClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<AvsoxClient>());
        services.TryAddSingleton<CNMDBClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<CNMDBClient>());
        services.TryAddSingleton<FC2Client>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<FC2Client>());
        services.TryAddSingleton<DahliaClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<DahliaClient>());
        services.TryAddSingleton<DmmClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<DmmClient>());
        services.TryAddSingleton<FalenoClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<FalenoClient>());
        services.TryAddSingleton<FantasticaClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<FantasticaClient>());
        services.TryAddSingleton<Fc2hubClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<Fc2hubClient>());
        services.TryAddSingleton<FreejavbtClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<FreejavbtClient>());
        services.TryAddSingleton<GetchuDlClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<GetchuDlClient>());
        services.TryAddSingleton<IqqtvClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<IqqtvClient>());
        services.TryAddSingleton<Jav321Client>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<Jav321Client>());
        services.TryAddSingleton<JavbusClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<JavbusClient>());
        services.TryAddSingleton<JavdayClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<JavdayClient>());
        services.TryAddSingleton<JavdbClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<JavdbClient>());
        services.TryAddSingleton<JavlibraryClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<JavlibraryClient>());
        services.TryAddSingleton<LulubarClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<LulubarClient>());
        services.TryAddSingleton<MmtvClient>();
        services.AddSingleton<IAvClient>(sp => sp.GetRequiredService<MmtvClient>());
        services.TryAddSingleton<IAvSourceOptionsProvider, Bakabase.InsideWorld.Business.Components.Configurations.AvSourceOptionsProvider>();
        services.AddScoped<Bakabase.Modules.Enhancer.Abstractions.Components.IEnhancer, Bakabase.Modules.Enhancer.Components.Enhancers.Av.AvEnhancer>();
    }
}
