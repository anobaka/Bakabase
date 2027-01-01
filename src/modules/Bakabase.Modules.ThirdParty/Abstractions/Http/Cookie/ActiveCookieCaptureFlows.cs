namespace Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;

/// <summary>The local desktop supplies only its own active login flows to a relay.</summary>
public sealed record ActiveCookieCaptureFlows(Func<IEnumerable<ICookieCaptureFlow>> Current);
