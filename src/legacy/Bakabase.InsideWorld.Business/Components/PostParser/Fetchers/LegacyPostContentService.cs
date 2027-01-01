using System;
using System.Collections.Generic;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.PostParser.Models.Domain;
using Bakabase.Modules.PostParser.Services;
using LegacyPostContent = Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain.PostContent;

namespace Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;

/// <summary>Adapts existing platform readers to the task-independent post parsing capability.</summary>
public class LegacyPostContentService(IEnumerable<ISharedContentReader> readers, IPluginHostService? plugins = null) : IPostContentService
{
    private readonly List<ISharedContentReader> _readers = readers.OrderByDescending(r => r.Priority).ToList();

    public bool CanRead(string reference, string? sourceHint = null) => Resolve(reference, sourceHint) != null;

    public async Task<PostContent> ReadAsync(string reference, string? sourceHint = null,
        CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        var reader = Resolve(reference, sourceHint)
                     ?? throw new NotSupportedException("No installed post reader supports this link or text.");
        var isUrl = Uri.TryCreate(reference.Trim(), UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https";
        var content = await reader.ReadAsync(isUrl ? reference.Trim() : reference, ct);
        return ToContent(content, reader.Source?.ToString());
    }

    public static PostContent ToContent(LegacyPostContent content, string? sourceHint = null) => new()
    {
        Title = content.Title ?? "",
        MainHtml = content.MainHtml ?? "",
        CommentHtmlList = content.CommentHtmlList?.ToList() ?? [],
        Comments = content.Comments?.ToList() ?? [],
        Locks = content.Locks?.Select(l => new PostContentLock(l.Url, l.Price, l.IsBought) {Id = l.Id, Floor = l.Floor,
            BlockId = l.BlockId, PurchaseTargetId = l.PurchaseTargetId, ContextText = l.ContextText,
            CurrencyCode = l.CurrencyCode, CurrencyName = l.CurrencyName}).ToList() ?? [],
        SourceUrl = content.SourceUrl,
        CapturedAt = content.CapturedAt,
        Scope = content.Scope,
        HtmlEncodingTrusted = content.HtmlEncodingTrusted,
        Balance = content.Balance,
        CurrencyCode = content.CurrencyCode, CurrencyName = content.CurrencyName,
        SourceEvidenceFingerprint = content.SourceEvidenceFingerprint,
        ReaderEvidence = content.ReaderEvidence,
        SourceHint = sourceHint
    };

    private ISharedContentReader? Resolve(string reference, string? sourceHint)
    {
        if (string.IsNullOrWhiteSpace(reference)) return null;
        if (!string.IsNullOrWhiteSpace(sourceHint))
            return _readers.FirstOrDefault(r => PackageIntegrationCatalog.IsEnabled(r.GetType().Assembly, plugins) && r.Source != null &&
                string.Equals(r.Source.ToString(), sourceHint.Trim(), StringComparison.OrdinalIgnoreCase));
        return _readers.FirstOrDefault(r => PackageIntegrationCatalog.IsEnabled(r.GetType().Assembly, plugins) && r.CanRead(reference.Trim()));
    }
}
