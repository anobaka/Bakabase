using Bakabase.Integrations.Creator;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fantia;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.fantia";
        AttachmentClient.Register(services, id);
        const string naming = $"{{{nameof(FantiaNamingFields.FanclubName)}}}/[{{{nameof(FantiaNamingFields.PostId)}}}]{{{nameof(FantiaNamingFields.PostTitle)}}}/{{{nameof(FantiaNamingFields.FileNo)}}}{{{nameof(FantiaNamingFields.Extension)}}}";

        services.AddPluginDownloader<FantiaCreatorDownloader, FantiaDownloaderHelper, FantiaNamingFields>(
            id, ThirdPartyId.Fantia, FantiaDownloadTaskType.Creator, naming);
        services.AddPluginDownloader<FantiaFollowingDownloader, FantiaDownloaderHelper, FantiaNamingFields>(
            id, ThirdPartyId.Fantia, FantiaDownloadTaskType.Following, naming);
        services.AddPluginDownloader<FantiaSinglePostDownloader, FantiaDownloaderHelper, FantiaNamingFields>(
            id, ThirdPartyId.Fantia, FantiaDownloadTaskType.SinglePost, naming);
    }
}
