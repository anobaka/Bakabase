using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain;
using Bakabase.InsideWorld.Business.Components.PostParser.Models.Domain.Constants;
namespace Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;

/// <summary>
/// Pays for a locked part of shared content. Separate from reading because the two happen at
/// different moments and under different authority: reading is free and automatic, paying is a
/// decision with a limit attached.
/// </summary>
public interface ISharedContentPurchaser
{
    PostParserSource Source { get; }
    bool IsAvailable => true;
    string AccountKey => Source.ToString();

    Task BuyAsync(string lockUrl, CancellationToken ct);
}

/// <summary>
/// Which locks may be paid for without asking. A lock with no stated price is never one of them:
/// an unknown price used to compare as zero and buy itself.
/// </summary>
public static class SharedContentLockExtensions
{
    public static IEnumerable<SharedContentLock> Unbought(this IEnumerable<SharedContentLock> locks) =>
        locks.Where(l => !l.IsBought && !string.IsNullOrEmpty(l.Url));

    public static bool IsWithin(this SharedContentLock lockedContent, decimal limit) =>
        lockedContent.Price is { } price && price <= limit;
}
