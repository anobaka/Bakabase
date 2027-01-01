using Bakabase.Integrations.Creator;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Cien;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.cien";
        AttachmentClient.Register(services, id);
        const string naming = $"{{{nameof(CienNamingFields.AuthorName)}}}/[{{{nameof(CienNamingFields.ArticleId)}}}]{{{nameof(CienNamingFields.ArticleTitle)}}}/{{{nameof(CienNamingFields.FileNo)}}}{{{nameof(CienNamingFields.Extension)}}}";

        services.AddPluginDownloader<CienCreatorDownloader, CienDownloaderHelper, CienNamingFields>(
            id, ThirdPartyId.Cien, CienDownloadTaskType.Creator, naming);
        services.AddPluginDownloader<CienFollowingDownloader, CienDownloaderHelper, CienNamingFields>(
            id, ThirdPartyId.Cien, CienDownloadTaskType.Following, naming);
        services.AddPluginDownloader<CienSinglePostDownloader, CienDownloaderHelper, CienNamingFields>(
            id, ThirdPartyId.Cien, CienDownloadTaskType.SinglePost, naming);
    }
}
