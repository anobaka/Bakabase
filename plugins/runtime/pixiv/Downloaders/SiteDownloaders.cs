using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Pixiv;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.pixiv";
        const string naming = $"{{{nameof(PixivNamingFields.UserName)}}}/[{{{nameof(PixivNamingFields.IllustrationId)}}}]{{{nameof(PixivNamingFields.IllustrationTitle)}}}_{{{nameof(PixivNamingFields.PageNo)}}}{{{nameof(PixivNamingFields.Extension)}}}";

        services.AddPluginDownloader<PixivSearchDownloader, PixivDownloaderHelper, PixivNamingFields>(
            id, ThirdPartyId.Pixiv, PixivDownloadTaskType.Search, naming);
        services.AddPluginDownloader<PixivRankingDownloader, PixivDownloaderHelper, PixivNamingFields>(
            id, ThirdPartyId.Pixiv, PixivDownloadTaskType.Ranking, naming);
        services.AddPluginDownloader<PixivFollowingDownloader, PixivDownloaderHelper, PixivNamingFields>(
            id, ThirdPartyId.Pixiv, PixivDownloadTaskType.Following, naming);
    }
}
