using System.Net;
using System.Net.Http.Headers;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;
using Microsoft.Extensions.Logging.Abstractions;

namespace Bakabase.Modules.ThirdParty.Tests;

[TestClass]
public sealed class ExHentaiAccessRestrictionTests
{
    private static readonly Uri Home = new(ExHentaiClient.Domain);

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now { get; set; } = DateTimeOffset.UnixEpoch;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    [DataTestMethod]
    [DataRow("Your IP address has been temporarily banned for excessive pageloads. The ban expires in 16 minutes and 38 seconds", 998)]
    [DataRow("<html><head><title>ExHentai</title></head><body>Your IP address has been temporarily banned. The ban expires in <b>1 day, 2 hours and 3 minutes</b>.</body></html>", 93780)]
    [DataRow("You are opening pages too fast. Please slow down.", 300)]
    [DataRow("Your IP is temporarily banned. The ban expires in ???.", 300)]
    [DataRow("{\"error\":\"This IP address has been temporarily banned. Try again in 81 seconds.\"}", 81)]
    public void ParsesSourceNoticesWhileKeepingTheBodyPrivate(string notice, int seconds)
    {
        var clock = new Clock();
        var restrictions = new ThirdPartyAccessRestrictions(clock);
        using var response = new HttpResponseMessage(HttpStatusCode.OK) {RequestMessage = new(HttpMethod.Get, Home)};
        var error = Assert.ThrowsExactly<ThirdPartyAccessRestrictedException>(
            () => ExHentaiAccessRestriction.ThrowIfRestricted(restrictions, response, notice));

        Assert.AreEqual(clock.Now.AddSeconds(seconds), error.Restriction.RetryAt);
        Assert.IsFalse(error.Message.Contains(notice, StringComparison.OrdinalIgnoreCase));
        Assert.IsNull(restrictions.Get(ThirdPartyId.Bilibili));
    }

    [TestMethod]
    public void OnlyTrustedRestrictionResponsesPlaceASourceOnHold()
    {
        var restrictions = new ThirdPartyAccessRestrictions();
        using var response = new HttpResponseMessage(HttpStatusCode.OK) {RequestMessage = new(HttpMethod.Get, Home)};
        foreach (var body in new[] {"Please log in.", "Error 509 - bandwidth exceeded",
                     "<script>Your IP address has been temporarily banned</script>",
                     "<body>Front Page <p>Your IP address has been temporarily banned.</p></body>",
                     """{"gmetadata":[{"title":"Your IP is temporarily banned"}]}"""})
            ExHentaiAccessRestriction.ThrowIfRestricted(restrictions, response, body);
        response.StatusCode = HttpStatusCode.Forbidden;
        ExHentaiAccessRestriction.ThrowIfRestricted(restrictions, response, "access denied");
        response.RequestMessage.RequestUri = new Uri("https://node.hath.network/1");
        response.StatusCode = HttpStatusCode.TooManyRequests;
        ExHentaiAccessRestriction.ThrowIfRestricted(restrictions, response, "Your IP address has been temporarily banned.");
        Assert.IsNull(restrictions.Get(ThirdPartyId.ExHentai));
    }

    [TestMethod]
    public void RetryAfterIsHonoredAndConcurrentOrOlderResponsesCannotShortenTheHold()
    {
        var clock = new Clock();
        var restrictions = new ThirdPartyAccessRestrictions(clock);
        using var response = new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
        response.Headers.RetryAfter = new RetryConditionHeaderValue(clock.Now.AddMinutes(8));
        var error = Assert.ThrowsExactly<ThirdPartyAccessRestrictedException>(() =>
            restrictions.ThrowIfResponseRestricted(ThirdPartyId.ExHentai, response));
        Assert.AreEqual(clock.Now.AddMinutes(8), error.Restriction.RetryAt);
        response.StatusCode = HttpStatusCode.TooManyRequests;
        response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(7));
        Assert.ThrowsExactly<ThirdPartyAccessRestrictedException>(() =>
            restrictions.ThrowIfResponseRestricted(ThirdPartyId.ExHentai, response));
        Parallel.For(1, 10, i => restrictions.Record(ThirdPartyId.ExHentai, clock.Now.AddMinutes(i)));
        Assert.AreEqual(clock.Now.AddMinutes(9), restrictions.Get(ThirdPartyId.ExHentai)!.RetryAt);
    }

    [TestMethod]
    public void SharedDeadlineSurvivesRestartThenExpires()
    {
        var directory = Directory.CreateTempSubdirectory("exhentai-hold-");
        try
        {
            var path = Path.Combine(directory.FullName, "downloader", "access-restrictions.json");
            var clock = new Clock();
            var first = new ThirdPartyAccessRestrictions(clock, path);
            first.Record(ThirdPartyId.ExHentai, clock.Now.AddMinutes(7));
            var restarted = new ThirdPartyAccessRestrictions(clock, path);
            clock.Now = clock.Now.AddMinutes(6);
            Assert.ThrowsExactly<ThirdPartyAccessRestrictedException>(() => restarted.ThrowIfRestricted(ThirdPartyId.ExHentai));
            clock.Now = clock.Now.AddMinutes(1);
            restarted.ThrowIfRestricted(ThirdPartyId.ExHentai);
            Assert.IsNull(new ThirdPartyAccessRestrictions(clock, path).Get(ThirdPartyId.ExHentai));
        }
        finally { directory.Delete(recursive: true); }
    }

    [TestMethod]
    public async Task ImagePageHoldStopsOtherClientsBeforeSendingAndTheirNextCallWorksAfterExpiry()
    {
        var clock = new Clock();
        var restrictions = new ThirdPartyAccessRestrictions(clock);
        using var handler = new Responses();
        using var http = new HttpClient(handler);
        var factory = new Factory(http);
        var gallery = new ExHentaiClient(factory, NullLoggerFactory.Instance, restrictions);
        var other = new ExHentaiClient(factory, NullLoggerFactory.Instance, restrictions);

        var ex = await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
            () => gallery.DownloadImage("https://exhentai.org/s/abcdef/123-46"));
        Assert.AreEqual(clock.Now.AddMinutes(17), ex.Restriction.RetryAt);
        await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
            () => other.GetGalleryMetadata("https://exhentai.org/g/123/012345abcd/"));
        Assert.AreEqual(1, handler.Count);
        clock.Now = ex.Restriction.RetryAt;
        Assert.AreEqual(123, (await other.GetGalleryMetadata("https://exhentai.org/g/123/012345abcd/")).Id);
        Assert.AreEqual(2, handler.Count);
    }

    [DataTestMethod]
    [DataRow(17, 120, 120)]
    [DataRow(89, 42, 89)]
    public async Task ShortHttpRestrictionBodyAndRetryHeaderHonorTheLaterDeadline(int header, int body, int expected)
    {
        var clock = new Clock();
        var restrictions = new ThirdPartyAccessRestrictions(clock);
        using var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests)
        {
            Content = new StringContent($"Your IP is temporarily banned. The ban expires in {body} seconds."),
            Headers = {RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(header))}
        };
        using var http = new HttpClient(new FixedResponse(response));
        var client = new ExHentaiClient(new Factory(http), NullLoggerFactory.Instance, restrictions);
        var error = await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
            () => client.DownloadImageByUrl("https://exhentai.org/full-size-test.png"));
        Assert.AreEqual(clock.Now.AddSeconds(expected), error.Restriction.RetryAt);
    }

    [TestMethod]
    public async Task LargeOrBrokenRateLimitBodyStillHoldsTheSource()
    {
        foreach (var size in new[] {32, 16384})
        {
            var clock = new Clock();
            var restrictions = new ThirdPartyAccessRestrictions(clock);
            using var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests)
            {
                Content = new UnreadableContent(size)
            };
            using var http = new HttpClient(new FixedResponse(response));
            var client = new ExHentaiClient(new Factory(http), NullLoggerFactory.Instance, restrictions);
            var error = await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
                () => client.DownloadImageByUrl("https://exhentai.org/full-size-test.png"));
            Assert.AreEqual(clock.Now.AddMinutes(5), error.Restriction.RetryAt);
        }
    }

    private sealed class FixedResponse(HttpResponseMessage response) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(response);
    }

    private sealed class UnreadableContent(int size) : HttpContent
    {
        protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
            Task.FromException(new IOException("broken response stream"));
        protected override bool TryComputeLength(out long length) { length = size; return true; }
    }

    [TestMethod]
    public async Task HeaderOnlyRateLimitOnTheApiStopsFurtherImageRequests()
    {
        var clock = new Clock();
        var restrictions = new ThirdPartyAccessRestrictions(clock);
        using var handler = new Responses { Limited = true };
        using var http = new HttpClient(handler);
        var client = new ExHentaiClient(new Factory(http), NullLoggerFactory.Instance, restrictions);

        var error = await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
            () => client.GetGalleryMetadata("https://exhentai.org/g/123/012345abcd/"));
        Assert.AreEqual(clock.Now.AddSeconds(42), error.Restriction.RetryAt);
        await Assert.ThrowsExactlyAsync<ThirdPartyAccessRestrictedException>(
            () => client.DownloadImage("https://exhentai.org/s/abcdef/123-46"));
        Assert.AreEqual(1, handler.Count);
    }

    private sealed class Responses : HttpMessageHandler
    {
        public int Count { get; private set; }
        public bool Limited { get; init; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Count++;
            if (Limited) return Task.FromResult(new HttpResponseMessage(HttpStatusCode.TooManyRequests)
                {Headers = {RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(42))}});

            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(request.Method == HttpMethod.Post
                    ? """{"gmetadata":[{"gid":123,"token":"012345abcd","title":"test","posted":"1","category":"Manga"}]}"""
                    : "Your IP is temporarily banned. The ban expires in 17 minutes.")
            });
        }
    }

    private sealed class Factory(HttpClient http) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => http;
    }
}
