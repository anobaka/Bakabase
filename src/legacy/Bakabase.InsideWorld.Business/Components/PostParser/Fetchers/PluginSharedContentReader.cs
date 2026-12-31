using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain.Constants;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;

/// <summary>
/// Dispatches shared URL reads to active <see cref="IPluginPostParserContributor"/> plugins at priority 50
/// (strictly above <c>GenericHtmlReader</c> at 10 so generic HTML fallback never swallows plugin URLs).
/// </summary>
public sealed class PluginSharedContentReader(IPluginHostService pluginHost) : ISharedContentReader
{
    public PostParserSource? Source => null;
    public int Priority => 50;

    public bool CanRead(string reference) => ResolveContributor(reference, out _) != null;

    public async Task<PostContent> ReadAsync(string reference, CancellationToken ct)
    {
        var contributor = ResolveContributor(reference, out var uri)
                          ?? throw new InvalidOperationException($"No active plugin post parser handles '{reference}'.");

        var parsed = await contributor.FetchPostAsync(uri!, ct);
        var html = new StringBuilder();
        if (!string.IsNullOrWhiteSpace(parsed.BodyText))
        {
            html.Append("<div class=\"plugin-post-body\">")
                .Append(WebUtility.HtmlEncode(parsed.BodyText))
                .AppendLine("</div>");
        }

        var links = new List<PluginSharedLinkCandidate>();
        if (parsed.StructuredLinks != null)
        {
            links.AddRange(parsed.StructuredLinks);
        }

        foreach (var rawLink in parsed.ExtractedLinks)
        {
            if (!string.IsNullOrWhiteSpace(rawLink) &&
                links.All(l => !string.Equals(l.Url, rawLink, StringComparison.Ordinal)))
            {
                links.Add(new PluginSharedLinkCandidate(rawLink));
            }
        }

        if (links.Count > 0)
        {
            html.AppendLine("<ul class=\"plugin-post-links\">");
            foreach (var link in links)
            {
                var safeHref = WebUtility.HtmlEncode(link.Url);
                var label = WebUtility.HtmlEncode(link.Label ?? link.Url);
                html.Append("<li><a href=\"").Append(safeHref).Append("\">").Append(label).Append("</a>");
                if (!string.IsNullOrWhiteSpace(link.AccessCode))
                {
                    html.Append(" 提取码: ").Append(WebUtility.HtmlEncode(link.AccessCode));
                }

                html.AppendLine("</li>");
            }

            html.AppendLine("</ul>");
        }

        if (parsed.CandidatePasswords is { Count: > 0 })
        {
            foreach (var pw in parsed.CandidatePasswords.Where(p => !string.IsNullOrWhiteSpace(p)))
            {
                html.Append("<p>解压密码: ").Append(WebUtility.HtmlEncode(pw)).AppendLine("</p>");
            }
        }

        return new PostContent
        {
            Title = parsed.Title,
            MainHtml = html.ToString(),
            SourceUrl = reference,
            CapturedAt = DateTimeOffset.UtcNow,
            HtmlEncodingTrusted = true
        };
    }

    private IPluginPostParserContributor? ResolveContributor(string reference, out Uri? parsedUri)
    {
        parsedUri = null;
        if (string.IsNullOrWhiteSpace(reference) ||
            !Uri.TryCreate(reference.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            return null;
        }

        parsedUri = uri;
        IPluginPostParserContributor? best = null;
        var bestPriority = int.MinValue;

        foreach (var status in pluginHost.GetPluginStatuses())
        {
            if (status.State != PluginLoadState.Loaded || !status.Enabled)
            {
                continue;
            }

            var loaded = pluginHost.TryGetLoadedPlugin(status.Id);
            if (loaded?.PostParsers is not { Count: > 0 })
            {
                continue;
            }

            foreach (var candidate in loaded.PostParsers)
            {
                if (candidate.Priority > bestPriority && candidate.CanHandleUrl(uri))
                {
                    best = candidate;
                    bestPriority = candidate.Priority;
                }
            }
        }

        return best;
    }
}
