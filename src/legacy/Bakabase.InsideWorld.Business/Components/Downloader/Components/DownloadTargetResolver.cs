using System;
using System.Collections.Generic;
using System.Diagnostics.CodeAnalysis;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components;

public record DownloadTarget(ThirdPartyId ThirdPartyId, int TaskType, string Key);

/// <summary>Each runtime adapter recognizes its own links. No transport or credentials are needed.</summary>
public interface IDownloadTargetMatcher
{
    DownloadTarget? Match(Uri link, string original);
}

public sealed class DownloadTargetResolver(IEnumerable<IDownloadTargetMatcher> matchers, IDownloaderFactory factory)
{
    public bool TryResolve(string? url, [NotNullWhen(true)] out DownloadTarget? target)
    {
        target = null;
        if (string.IsNullOrWhiteSpace(url)) return false;
        var original = url.Trim();
        if (!Uri.TryCreate(original, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttps && uri.Scheme != Uri.UriSchemeHttp)) return false;

        foreach (var matcher in matchers)
        {
            var candidate = matcher.Match(uri, original);
            if (candidate == null || !factory.IsAvailable(candidate.ThirdPartyId, candidate.TaskType)) continue;
            target = candidate;
            return true;
        }
        return false;
    }
}
