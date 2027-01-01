using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Integrations.Creator;
using System.Text.RegularExpressions;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Cien;

internal sealed class CienCreatorDownloader(IServiceProvider services) : AbstractCienDownloader(services)
{
    public override CienDownloadTaskType EnumTaskType => CienDownloadTaskType.Creator;
}

internal sealed class CienFollowingDownloader(IServiceProvider services) : AbstractCienDownloader(services)
{
    public override CienDownloadTaskType EnumTaskType => CienDownloadTaskType.Following;
}

internal sealed class CienSinglePostDownloader(IServiceProvider services) : AbstractCienDownloader(services)
{
    public override CienDownloadTaskType EnumTaskType => CienDownloadTaskType.SinglePost;
}

internal abstract class AbstractCienDownloader(IServiceProvider services)
    : CreatorDownloads<CienDownloadTaskType, CienNamingFields>(services)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.Cien;
    protected override Uri Origin { get; } = new("https://ci-en.dlsite.com/");

    protected override Uri Entry(string key) => EnumTaskType switch
    {
        CienDownloadTaskType.Creator => new Uri(Origin, $"/creator/{Id(key)}/article"),
        CienDownloadTaskType.Following => new Uri(Origin, "/mypage"),
        _ => SinglePost(key, null)
    };

    protected override string? PostId(Uri url) =>
        Regex.Match(url.AbsolutePath, @"^/creator/[0-9]+/article/([0-9]+)/?$") is { Success: true } match ? match.Groups[1].Value : null;

    protected override bool IsMediaHost(string host) =>
        host.EndsWith(".ci-en.net", StringComparison.OrdinalIgnoreCase);
}
