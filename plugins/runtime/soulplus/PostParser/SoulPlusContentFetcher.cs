using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain.Constants;
using Bakabase.Modules.ThirdParty.Helpers;
using Bakabase.Modules.ThirdParty.ThirdParties.SoulPlus;
using CsQuery;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;

public static class SiteReaders
{
    public static void Register(IServiceCollection services)
    {
        services.AddScoped<ISharedContentReader, SoulPlusContentFetcher>();
        services.AddScoped<ISharedContentPurchaser, SoulPlusPurchaser>();
    }
}

public class SoulPlusContentFetcher(SoulPlusClient spClient, IPluginHostService? host = null) : ISharedContentReader
{
    public PostParserSource? Source => PostParserSource.SoulPlus;

    /// <summary>It knows the site's markup; anything general should lose to it.</summary>
    public int Priority => 100;

    public bool CanRead(string reference) => PackageIntegrationCatalog.IsEnabled(GetType().Assembly, host) &&
        SoulPlusPostParser.IsSupportedUrl(reference);

    public async Task<PostContent> ReadAsync(string reference, CancellationToken ct)
    {
        // Reading no longer buys anything. What is locked comes back described, and whoever asked
        // for the content decides whether to spend — see ISharedContentPurchaser.
        if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, host))
            throw new InvalidOperationException("The post reader has been disabled.");
        var post = await spClient.GetPostAsync(reference, ct);

        var cq = new CQ(post.Html);
        var mainContent = HtmlContentSnapshot.Capture(cq["#read_tpc"]);
        var commentContents = cq[".tpc_content>.f14:not(#read_tpc)"]
            .Select(c => HtmlContentSnapshot.Capture(c.Cq()))
            .ToList();

        return new PostContent
        {
            Title = post.Title,
            MainHtml = mainContent,
            CommentHtmlList = commentContents,
            Comments = post.Comments.Select(c => new Bakabase.Modules.PostParser.Models.Domain.PostComment
            {
                Id = c.Id, Floor = c.Floor, Author = c.Author, PostedAt = c.PostedAt, Html = c.Html
            }).ToList(),
            SourceUrl = post.SourceUrl ?? reference,
            CapturedAt = DateTimeOffset.UtcNow,
            Scope = "firstPage",
            HtmlEncodingTrusted = true,
            Balance = post.Balance,
            CurrencyCode = "SP", CurrencyName = "SP币", SourceEvidenceFingerprint = post.EvidenceFingerprint,
            ReaderEvidence = post.ReaderEvidence is { } evidence ? new()
            {
                ReaderId = "soulplus-sale-v1", SourceIdentity = evidence.SourceIdentity,
                ContentFingerprint = evidence.ContentFingerprint, OutsideSlotsDigest = evidence.OutsideSlotsDigest,
                Slots = evidence.Slots.Select(slot => new Bakabase.Modules.PostParser.Models.Domain.PostContentEvidenceSlot
                {
                    BlockId = slot.BlockId, OwnerId = slot.OwnerId, Floor = slot.Floor,
                    CanonicalTargetId = slot.CanonicalTargetId, PurchaseTargetId = slot.PurchaseTargetId,
                    IsReadable = slot.IsReadable, Price = slot.Price,
                    CurrencyCode = "SP", MetadataDigest = slot.MetadataDigest, ContentDigest = slot.ContentDigest
                }).ToList()
            } : null,
            Locks = post.LockedContents?
                .Select(l => new SharedContentLock(l.Url, l.Price, l.IsBought) {Id = l.Id, Floor = l.Floor,
                    BlockId = l.BlockId, PurchaseTargetId = l.PurchaseTargetId, ContextText = l.ContextText,
                    CurrencyCode = "SP", CurrencyName = "SP币"})
                .ToList() ?? []
        };
    }
}

public class SoulPlusPurchaser(SoulPlusClient spClient, IPluginHostService? host = null) : ISharedContentPurchaser
{
    public PostParserSource Source => PostParserSource.SoulPlus;
    public string AccountKey => $"SoulPlus:{spClient.PurchaseAccountKey}";

    public bool IsAvailable => PackageIntegrationCatalog.IsEnabled(GetType().Assembly, host);

    public Task BuyAsync(string lockUrl, CancellationToken ct) => IsAvailable
        ? spClient.BuyLockedContent(lockUrl, ct)
        : throw new InvalidOperationException("The source was disabled. No purchase was attempted.");
}
