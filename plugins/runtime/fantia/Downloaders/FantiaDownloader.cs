using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Integrations.Creator;
using System.Text.RegularExpressions;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fantia;

internal sealed class FantiaCreatorDownloader(IServiceProvider services) : AbstractFantiaDownloader(services)
{
    public override FantiaDownloadTaskType EnumTaskType => FantiaDownloadTaskType.Creator;
}

internal sealed class FantiaFollowingDownloader(IServiceProvider services) : AbstractFantiaDownloader(services)
{
    public override FantiaDownloadTaskType EnumTaskType => FantiaDownloadTaskType.Following;
}

internal sealed class FantiaSinglePostDownloader(IServiceProvider services) : AbstractFantiaDownloader(services)
{
    public override FantiaDownloadTaskType EnumTaskType => FantiaDownloadTaskType.SinglePost;
}

internal abstract class AbstractFantiaDownloader(IServiceProvider services)
    : CreatorDownloads<FantiaDownloadTaskType, FantiaNamingFields>(services)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.Fantia;
    protected override Uri Origin { get; } = new("https://fantia.jp/");

    protected override Uri Entry(string key) => EnumTaskType switch
    {
        FantiaDownloadTaskType.Creator => new Uri(Origin, $"/fanclubs/{Id(key)}/posts"),
        FantiaDownloadTaskType.Following => new Uri(Origin, "/mypage/posts"),
        _ => SinglePost(key)
    };

    protected override string? PostId(Uri url) =>
        Regex.Match(url.AbsolutePath, @"^/posts/([0-9]+)/?$") is { Success: true } match ? match.Groups[1].Value : null;

    protected override bool IsMediaHost(string host) =>
        host.EndsWith(".fantia.jp", StringComparison.OrdinalIgnoreCase);
}
