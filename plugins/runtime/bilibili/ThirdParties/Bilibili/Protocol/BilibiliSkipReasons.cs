namespace Bakabase.Modules.ThirdParty.ThirdParties.Bilibili.Protocol;

public static class BilibiliSkipReasons
{
    /// <summary>
    /// Reasons that hold only for the account asking. An expired or revoked login produces them as well (an
    /// anonymous answer), so such a skip is recorded only after the login has been confirmed.
    /// </summary>
    public static bool DependsOnLogin(BilibiliSkipReason reason) => reason is BilibiliSkipReason.SupporterOnly
        or BilibiliSkipReason.SupporterOnlyPreview or BilibiliSkipReason.PgcMemberOrPaid
        or BilibiliSkipReason.PreviewOnly or BilibiliSkipReason.PgcEpisodeNotSupported
        or BilibiliSkipReason.AccessDenied;
}
