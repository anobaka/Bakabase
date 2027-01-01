using Bakabase.Abstractions.Helpers;
using Bakabase.Modules.ThirdParty.Helpers;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite.Models;
using CsQuery;

namespace Bakabase.Modules.ThirdParty.ThirdParties.DLsite;

internal static class DLsiteWorkPageParser
{
    internal static DLsiteProductDetail? Parse(string html, string workId)
    {
        var page = new CQ(html);
        // Region notices retain the work's title but replace its metadata and gallery with site branding.
        if (page[".p-restricted, [data-component='work-restricted-message']"].Length > 0) return null;
        var name = page["#work_name"].First().Text().Trim();
        if (name.Length == 0) return null;

        // The technical requirements and reviews have their own sections on the new page.
        // Only the work description contains c-productContent.
        var intro = page[".c-productInfo__inner:has(.c-productContent), .work_parts_container"].FirstOrDefault();
        var covers = page["#work_visual .key-visual-slider img, .product-slider-data > [data-src]"]
            .Select(image => ImageUrl(image.GetAttribute("data-src") ?? image.GetAttribute("src")))
            .OfType<string>()
            .Distinct()
            .ToArray();
        if (covers.Length == 0 &&
            ImageUrl(page["meta[property='og:image']"].Attr("content")) is { } mainImage &&
            Path.GetFileName(new Uri(mainImage).AbsolutePath).StartsWith(workId + "_img_", StringComparison.OrdinalIgnoreCase))
        {
            covers = [mainImage];
        }

        return new DLsiteProductDetail
        {
            Name = name,
            Introduction = intro == null ? null : StringHelpers.MinifyHtml(
                HtmlContentSnapshot.Capture(intro.Cq(), OutputFormatters.HtmlEncodingMinimum)),
            CoverUrls = covers.Length > 0 ? covers : null,
            PropertiesOnTheRightSideOfCover = ReadProperties(page)
        };
    }

    internal static string? ImageUrl(string? value)
    {
        value = value?.Trim();
        if (string.IsNullOrEmpty(value)) return null;
        if (value.StartsWith("//", StringComparison.Ordinal)) value = "https:" + value;
        return Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme is "https" or "http"
            ? uri.AbsoluteUri
            : null;
    }

    private static Dictionary<string, List<string>> ReadProperties(CQ page)
    {
        var properties = new Dictionary<string, List<string>>();
        foreach (var row in page[".c-productInfoPc .c-productInfo__item, .c-productInfoPc__list .c-productInfo__item, #work_maker tr, #work_outline tr"])
        {
            var cells = row.Cq().Children();
            var key = cells.Filter("dt, th").Text().Trim();
            var cell = cells.Filter("dd, td").FirstOrDefault();
            if (key.Length == 0 || cell == null) continue;

            foreach (var value in PropertyValues(cell))
            {
                if (!properties.TryGetValue(key, out var values)) properties[key] = values = [];
                if (!values.Contains(value)) values.Add(value);
            }
        }

        return properties;
    }

    // A cell may mix linked tags, plain labels, and unlinked text inside layout wrappers.
    private static IEnumerable<string> PropertyValues(IDomObject node)
    {
        if (node.NodeType == NodeType.TEXT_NODE)
        {
            var text = node.NodeValue.Trim();
            // A free-text format or edition may follow a tag as " / description".
            if (text.StartsWith("/ ", StringComparison.Ordinal)) text = text[1..].TrimStart();
            if (text.Length > 0 && text != "/") yield return text;
            yield break;
        }

        if (node.NodeType != NodeType.ELEMENT_NODE || node.Cq().Is("button, [class*='btn_follow'], [aria-hidden='true']"))
            yield break;

        if (node.NodeName == "A")
        {
            var link = node.Cq().Text().Trim();
            if (link.Length > 0) yield return link;
            yield break;
        }

        foreach (var value in node.ChildNodes.SelectMany(PropertyValues)) yield return value;
    }
}
