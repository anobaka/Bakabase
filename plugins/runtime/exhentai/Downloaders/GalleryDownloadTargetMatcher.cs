using System;
using System.Text.RegularExpressions;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;

public sealed partial class GalleryDownloadTargetMatcher : IDownloadTargetMatcher
{
    public DownloadTarget? Match(Uri link, string original)
    {
        // Preserve the exact token and query, but never recognize a URL embedded in
        // another site's redirect query or a hostname with a matching prefix.
        if (!GalleryHost().IsMatch(link.Host)) return null;
        var type = GalleryPath().IsMatch(link.AbsolutePath)
            ? ExHentaiDownloadTaskType.SingleWork
            : ExHentaiDownloadTaskType.List;
        return new DownloadTarget(ThirdPartyId.ExHentai, (int)type, original);
    }

    [GeneratedRegex(@"^/g/\d+/[a-f0-9]+/?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex GalleryPath();

    [GeneratedRegex(@"^(?:www\.)?(?:e-|ex)hentai\.org$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex GalleryHost();
}
