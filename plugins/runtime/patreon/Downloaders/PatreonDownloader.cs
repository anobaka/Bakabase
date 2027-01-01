using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Integrations.Creator;
using System.Text.RegularExpressions;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Patreon;

internal sealed class PatreonCreatorDownloader(IServiceProvider services) : AbstractPatreonDownloader(services)
{
    public override PatreonDownloadTaskType EnumTaskType => PatreonDownloadTaskType.Creator;
}

internal sealed class PatreonFollowingDownloader(IServiceProvider services) : AbstractPatreonDownloader(services)
{
    public override PatreonDownloadTaskType EnumTaskType => PatreonDownloadTaskType.Following;
}

internal sealed class PatreonSinglePostDownloader(IServiceProvider services) : AbstractPatreonDownloader(services)
{
    public override PatreonDownloadTaskType EnumTaskType => PatreonDownloadTaskType.SinglePost;
}

internal abstract class AbstractPatreonDownloader(IServiceProvider services)
    : CreatorDownloads<PatreonDownloadTaskType, PatreonNamingFields>(services)
{
    public override ThirdPartyId ThirdPartyId => ThirdPartyId.Patreon;
    protected override Uri Origin { get; } = new("https://www.patreon.com/");

    protected override Uri Entry(string key) => EnumTaskType switch
    {
        PatreonDownloadTaskType.Creator => new Uri(Origin, $"/{Id(key)}/posts"),
        PatreonDownloadTaskType.Following => new Uri(Origin, "/home"),
        _ => SinglePost(key)
    };

    protected override string? PostId(Uri url) =>
        Regex.Match(url.AbsolutePath, @"^/posts/(?:[^/]+-)?([0-9]+)/?$") is { Success: true } match ? match.Groups[1].Value : null;

    protected override bool IsMediaHost(string host) =>
        host.EndsWith(".patreonusercontent.com", StringComparison.OrdinalIgnoreCase);
}
