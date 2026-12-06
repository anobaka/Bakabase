using Bakabase.Abstractions.Helpers;
using Bakabase.Modules.ThirdParty.Helpers;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite.Models;
using CsQuery;

namespace Bakabase.Modules.ThirdParty.ThirdParties.DLsite;

internal static class ComipoWorkPageParser
{
    internal static DLsiteProductDetail? Parse(string html, string workId)
    {
        var page = new CQ(html);
        var heading = page["h1"].First();
        if (heading.Length == 0) return null;

        var cover = DLsiteWorkPageParser.ImageUrl(page["meta[property='og:image']"].Attr("content")) ??
                    DLsiteWorkPageParser.ImageUrl(page[".image-main img.image"].First().Attr("src"));
        if (!IsRequestedWork(page, workId, cover)) return null;

        // The heading also contains a button for finding similarly named works.
        var name = heading.Attr("aria-label")?.Trim();
        if (string.IsNullOrEmpty(name))
        {
            heading.Find("button").Remove();
            name = heading.Text().Trim();
        }
        if (name.Length == 0) return null;

        // The Open Graph description advertises the store. The work's full synopsis is rendered here.
        var introduction = string.Join("\n", page[".c-productContent"]
            .Select(section => HtmlContentSnapshot.Capture(section.Cq(), OutputFormatters.HtmlEncodingMinimum)));
        return new DLsiteProductDetail
        {
            Name = name,
            Introduction = StringHelpers.MinifyHtml(introduction),
            CoverUrls = cover == null ? null : [cover],
            PropertiesOnTheRightSideOfCover = ReadProperties(page)
        };
    }

    private static bool IsRequestedWork(CQ page, string workId, string? cover)
    {
        // The series list marks its current volume separately from the other recommended volumes.
        var current = page["a[aria-current='page'][href^='/product/']"].First().Attr("href");
        if (!string.IsNullOrEmpty(current))
            return string.Equals(current, $"/product/{workId}", StringComparison.OrdinalIgnoreCase);

        var trialId = page["a[productid][data-ga4-ref='play-trial-read-link']"].First().Attr("productid");
        if (!string.IsNullOrEmpty(trialId))
            return string.Equals(trialId, workId, StringComparison.OrdinalIgnoreCase);

        return cover != null && Path.GetFileName(new Uri(cover).AbsolutePath)
            .StartsWith($"{workId}_img_", StringComparison.OrdinalIgnoreCase);
    }

    private static Dictionary<string, List<string>> ReadProperties(CQ page)
    {
        var properties = new Dictionary<string, List<string>>();
        foreach (var term in page["dl.c-productInfo__box > dt"])
        {
            var key = term.Cq().Text().Trim();
            var definition = term.NextElementSibling;
            if (key.Length == 0 || definition?.NodeName != "DD") continue;

            var cell = definition.Cq();
            var links = cell.Find("a");
            var items = links.Length > 0 ? links : cell.Children();
            var values = items.Length > 0
                ? items.Select(item => item.Cq().Text().Trim())
                : [cell.Text().Trim()];
            foreach (var value in values.Where(value => value.Length > 0))
            {
                if (!properties.TryGetValue(key, out var existing)) properties[key] = existing = [];
                if (!existing.Contains(value)) existing.Add(value);
            }
        }
        return properties;
    }
}
