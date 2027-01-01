using System.Text.RegularExpressions;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Downloader.Cloud;
using Bakabase.Service.Components.DownloadIntents;
using Bootstrap.Components.Configuration.Abstractions;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Integrations.exhentai;

public sealed class GalleryDownloadMethod : ISiteDownloadMethod
{
    public ThirdPartyId Site => ThirdPartyId.ExHentai;
    public DownloadMethodDescriptor Descriptor { get; } =
        new("site.exHentai", "exHentai", "ExHentai downloader", "site", [], "exHentai");

    public bool Matches(Uri uri) =>
        uri.Scheme is "http" or "https" && uri.IsDefaultPort && uri.UserInfo.Length == 0 &&
        uri.IdnHost is "e-hentai.org" or "exhentai.org" &&
        Regex.IsMatch(uri.AbsolutePath, @"^/g/[1-9][0-9]*/[a-zA-Z0-9]+/?$");

    public DownloadRequirement? CheckAccount(IServiceProvider services) =>
        string.IsNullOrWhiteSpace(services.GetRequiredService<IBOptions<ExHentaiOptions>>().Value.Cookie)
            ? new("SITE_ACCOUNT_REQUIRED", "account", "Configure the ExHentai account in third-party settings.",
                AccountProvider: Descriptor.AccountProvider, Actions: ["configure", "checkAgain"])
            : null;

    public DownloadTaskAddInputModel CreateTask(CloudSource source, string? title, string directory) => new()
    {
        ThirdPartyId = Site,
        Type = (int)ExHentaiDownloadTaskType.SingleWork,
        Keys = [source.Url],
        Names = [title ?? source.ProviderId],
        DownloadPath = directory,
        // The calling workflow owns output handling and needs actual files, not a torrent.
        Options = """{"downloadMode":1,"preferTorrent":false,"downloadResultWorkflowId":null}""",
        AutoRetry = false
    };
}
