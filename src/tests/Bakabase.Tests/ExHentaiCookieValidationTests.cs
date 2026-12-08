using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Bakabase.TestKit.Implementations;

namespace Bakabase.Tests;

[TestClass]
public class ExHentaiCookieValidationTests
{
    [TestMethod]
    [DataRow("<html><body><div class='itg'></div><a href='https://e-hentai.org/'>Help</a></body></html>", true)]
    [DataRow("<html><body>Please log in to access ExHentai.</body></html>", false)]
    [DataRow("", false)]
    public async Task RequiresSignedInGalleryPage(string body, bool authenticated)
    {
        var factory = new ProbeFactory(body);
        var validator = new ExHentaiCookieValidator(factory, new TestBakabaseLocalizer(), new());
        var result = await validator.Validate("session=test");
        Assert.AreEqual(authenticated, result.Code == 0);
        Assert.AreEqual(1, factory.Requests);
    }

    [TestMethod]
    public async Task TemporaryRestrictionIsSharedAndFurtherValidationsStayLocal()
    {
        var factory = new ProbeFactory("Your IP address has been temporarily banned for excessive pageloads. The ban expires in 16 minutes and 38 seconds.");
        var restrictions = new ThirdPartyAccessRestrictions();
        var validator = new ExHentaiCookieValidator(factory, new TestBakabaseLocalizer(), restrictions);
        Assert.AreEqual("ThirdParty_AccessRestrictedUntil", (await validator.Validate("session=test")).Message);
        Assert.IsNotNull(restrictions.Get(ThirdPartyId.ExHentai));
        Assert.AreEqual("ThirdParty_AccessRestrictedUntil", (await validator.Validate("session=test")).Message);
        Assert.AreEqual(1, factory.Requests);
    }

    private sealed class ProbeFactory(string body) : HttpMessageHandler, IHttpClientFactory
    {
        public int Requests { get; private set; }

        public HttpClient CreateClient(string name)
        {
            Assert.AreEqual(InternalOptions.HttpClientNames.ExHentai, name);
            return new HttpClient(this, disposeHandler: false);
        }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests++;
            Assert.IsFalse(request.Headers.Contains("Cookie"));
            Assert.IsTrue(request.Options.TryGetValue(ThirdPartyRequestOptions.Cookie, out var cookie));
            Assert.AreEqual("session=test", cookie);
            Assert.IsTrue(request.Options.TryGetValue(ThirdPartyRequestOptions.IsolateCookies, out var isolated) && isolated);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
                {RequestMessage = request, Content = new StringContent(body)});
        }
    }
}
