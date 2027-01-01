using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;
using CsQuery;

namespace Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;

public class ExHentaiCookieValidator(IHttpClientFactory clients, IBakabaseLocalizer localizer,
    ThirdPartyAccessRestrictions restrictions) : ICookieValidator
{
    public CookieValidatorTarget Target => CookieValidatorTarget.ExHentai;

    public static HttpRequestMessage CreateProbe(string cookie)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, ExHentaiClient.Domain);
        request.Options.Set(ThirdPartyRequestOptions.Cookie, cookie);
        request.Options.Set(ThirdPartyRequestOptions.RequestLogKey, ExHentaiClient.Domain);
        request.Headers.Referrer = request.RequestUri;
        request.Options.Set(ThirdPartyRequestOptions.IsolateCookies, true);
        request.Options.Set(ThirdPartyRequestOptions.SkipConfiguredHeaders, true);
        return request;
    }

    public static async Task<HttpResponseMessage> SendProbeAsync(IHttpClientFactory clients, HttpRequestMessage request)
    {
        using var client = clients.CreateClient(InternalOptions.HttpClientNames.ExHentai);
        return await client.SendAsync(request);
    }

    public static async Task<bool> IsAuthenticatedAsync(HttpResponseMessage response, ThirdPartyAccessRestrictions restrictions)
    {
        var html = await response.Content.ReadAsStringAsync();
        ExHentaiAccessRestriction.ThrowIfRestricted(restrictions, response, html);
        if (!response.IsSuccessStatusCode || response.RequestMessage?.RequestUri?.Host != "exhentai.org" ||
            string.IsNullOrWhiteSpace(html))
            return false;

        // Logged-in gallery home, including an empty search result. Normal navigation
        // can link to e-hentai.org, and a denial page can also have a non-empty body.
        return new CQ(html)[".itg, #searchbox"].Any();
    }

    public async Task<BaseResponse> Validate(string cookie, string? userAgent = null, string? tlsPreset = null)
    {
        try
        {
            restrictions.ThrowIfRestricted(ThirdPartyId.ExHentai);
            using var request = CreateProbe(cookie);
            using var response = await SendProbeAsync(clients, request);
            return await IsAuthenticatedAsync(response, restrictions)
                ? BaseResponseBuilder.Ok
                : BaseResponseBuilder.BuildBadRequest(localizer["ExHentai_CookieUnverified"]);
        }
        catch (ThirdPartyAccessRestrictedException ex)
        {
            return BaseResponseBuilder.BuildBadRequest(localizer["ThirdParty_AccessRestrictedUntil",
                ex.Restriction.Source, ex.Restriction.RetryAt.ToUniversalTime().ToString("u")]);
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException)
        {
            return BaseResponseBuilder.BuildBadRequest(localizer["ExHentai_CookieUnverified"]);
        }
    }
}
