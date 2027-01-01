using Bakabase.Integrations.Creator;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Patreon;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.patreon";
        AttachmentClient.Register(services, id);
        const string naming = $"{{{nameof(PatreonNamingFields.CreatorName)}}}/[{{{nameof(PatreonNamingFields.PostId)}}}]{{{nameof(PatreonNamingFields.PostTitle)}}}_{{{nameof(PatreonNamingFields.FileNo)}}}{{{nameof(PatreonNamingFields.Extension)}}}";

        services.AddPluginDownloader<PatreonCreatorDownloader, PatreonDownloaderHelper, PatreonNamingFields>(
            id, ThirdPartyId.Patreon, PatreonDownloadTaskType.Creator, naming);
        services.AddPluginDownloader<PatreonFollowingDownloader, PatreonDownloaderHelper, PatreonNamingFields>(
            id, ThirdPartyId.Patreon, PatreonDownloadTaskType.Following, naming);
        services.AddPluginDownloader<PatreonSinglePostDownloader, PatreonDownloaderHelper, PatreonNamingFields>(
            id, ThirdPartyId.Patreon, PatreonDownloadTaskType.SinglePost, naming);
    }
}
