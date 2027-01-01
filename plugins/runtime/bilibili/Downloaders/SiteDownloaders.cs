using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Bilibili;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.bilibili";
        const string naming = $"{{{nameof(BilibiliNamingFields.UploaderName)}}}/[{{{nameof(BilibiliNamingFields.BvId)}}}]{{{nameof(BilibiliNamingFields.PostTitle)}}}/{{{nameof(BilibiliNamingFields.PartNo)}}}.{{{nameof(BilibiliNamingFields.PartName)}}}.{{{nameof(BilibiliNamingFields.QualityName)}}}{{{nameof(BilibiliNamingFields.Extension)}}}";

        services.AddPluginDownloader<BilibiliDownloader, BilibiliDownloaderHelper, BilibiliNamingFields>(
            id, ThirdPartyId.Bilibili, BilibiliDownloadTaskType.Favorites, naming);
    }
}
