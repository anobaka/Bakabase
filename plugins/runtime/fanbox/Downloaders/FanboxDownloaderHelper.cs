using Bakabase.Abstractions.Components.FileSystem;
using System.Net.Http;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Models.Constants;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Models.ResponseModels;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fanbox;

public class FanboxDownloaderHelper(
    IBOptionsManager<FanboxOptions> optionsManager,
    IDownloaderLocalizer localizer,
    HttpClient httpClient, IUserStoragePolicy storagePolicy, IBOptions<DownloaderGlobalOptions> globalOptions) : AbstractDownloaderHelper<FanboxOptions>(optionsManager, localizer, httpClient, storagePolicy, globalOptions)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.Fanbox;

    protected override string? CookieValidationUrl => "https://api.fanbox.cc/plan.listCreator?userId=official";

    protected override async Task<bool> IsCookieValidResponse(HttpResponseMessage response)
    {
        if (!response.IsSuccessStatusCode)
            return false;

        try
        {
            var content = await response.Content.ReadAsStringAsync();
            return content.Contains("\"error\":null") || !content.Contains("\"error\":");
        }
        catch
        {
            return false;
        }
    }

    protected override async Task<BaseResponse> ValidateSpecificRequirementsAsync(DownloadTaskAddInputModel model)
    {
        if (model.Type == (int)FanboxDownloadTaskType.Following && model.Keys is not { Count: > 0 })
            model.Keys = ["following"];
        return ValidateKeysRequired(model);
    }
}
