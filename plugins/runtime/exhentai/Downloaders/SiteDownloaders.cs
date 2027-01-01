using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;

public static class SiteDownloaders
{
    public static void Register(IServiceCollection services)
    {
        const string id = "bakabase.exhentai";
        const string naming = $"[{{{nameof(ExHentaiNamingFields.Category)}}}] {{{nameof(ExHentaiNamingFields.RawName)}}} [g{{{nameof(ExHentaiNamingFields.GalleryId)}}}]/{{{nameof(ExHentaiNamingFields.PageTitle)}}}{{{nameof(ExHentaiNamingFields.Extension)}}}";

        services.AddPluginDownloader<ExHentaiSingleWorkDownloader, ExHentaiDownloaderHelper, ExHentaiNamingFields>(
            id, ThirdPartyId.ExHentai, ExHentaiDownloadTaskType.SingleWork, naming);
        services.AddPluginDownloader<ExHentaiWatchedDownloader, ExHentaiDownloaderHelper, ExHentaiNamingFields>(
            id, ThirdPartyId.ExHentai, ExHentaiDownloadTaskType.Watched, naming);
        services.AddPluginDownloader<ExHentaiListDownloader, ExHentaiDownloaderHelper, ExHentaiNamingFields>(
            id, ThirdPartyId.ExHentai, ExHentaiDownloadTaskType.List, naming);
        services.AddSingleton<IDownloadTaskPrecheck, ExHentaiDownloadTaskPrecheck>();
        services.AddSingleton<IDownloadTargetMatcher, GalleryDownloadTargetMatcher>();
    }
}
