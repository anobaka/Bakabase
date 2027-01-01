using Bakabase.Integrations.Creator;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fanbox;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.fanbox";
        AttachmentClient.Register(services, id);
        const string naming = $"{{{nameof(FanboxNamingFields.CreatorName)}}}/[{{{nameof(FanboxNamingFields.PostId)}}}]{{{nameof(FanboxNamingFields.PostTitle)}}}/{{{nameof(FanboxNamingFields.FileNo)}}}{{{nameof(FanboxNamingFields.Extension)}}}";

        services.AddPluginDownloader<FanboxCreatorDownloader, FanboxDownloaderHelper, FanboxNamingFields>(
            id, ThirdPartyId.Fanbox, FanboxDownloadTaskType.Creator, naming);
        services.AddPluginDownloader<FanboxFollowingDownloader, FanboxDownloaderHelper, FanboxNamingFields>(
            id, ThirdPartyId.Fanbox, FanboxDownloadTaskType.Following, naming);
        services.AddPluginDownloader<FanboxSinglePostDownloader, FanboxDownloaderHelper, FanboxNamingFields>(
            id, ThirdPartyId.Fanbox, FanboxDownloadTaskType.SinglePost, naming);
    }
}
