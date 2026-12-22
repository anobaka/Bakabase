using System.Net;
using System.Net.Http.Headers;
using Bakabase.Service.Components;
using Bakabase.Service.Components.Changelog;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public sealed class ChangelogHighlightsTests
{
    private const string Release = """
        {"version":"2.5.0-beta.71","date":"2026-12-16","channel":"beta",
         "title":["标题","Title"],"short":["收录","Collect"],"intro":["简介","Intro"],"demo":"collection",
         "changes":[[1760,"示例","Example","内容","Details"]]}
        """;
    private const string Manifest = "[" + Release + "]";
    private string? _override;
    private readonly Clock _clock = new();
    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private sealed class Handler(Func<HttpRequestMessage, Task<HttpResponseMessage>> send) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            => send(request);
    }

    private ChangelogHighlightsService Create(HttpClient http) => new(
        new BakabaseUpdateSource(false, "", () => _override), NullLogger<ChangelogHighlightsService>.Instance,
        http, _clock);

    private static HttpResponseMessage Json(string data = Manifest) =>
        new(HttpStatusCode.OK) {Content = new StringContent(data)};

    [TestMethod]
    public async Task DataOnlyManifestValidatesEachReleaseAndSkipsUnknownDemos()
    {
        var future = Release.Replace("beta.71", "beta.72").Replace("collection", "future-demo");
        var entries = new[]
        {
            "null", "false", "[]", "{}", Release.Replace("2026-12-16", "2026-02-30"),
            Release.Replace("2.5.0-beta.71", "v2.5.0-beta.71"), Release.Replace("\"beta\"", "\"stable\""),
            Release.Replace("\"Title\"", "null"), Release.Replace("Title", "\\ud800"),
            Release.Replace("\"Details\"", "[]"), Release.Replace("1760", "-1"),
            Release.Replace("collection", "changelog"), Release, future
        };
        using var http = new HttpClient(new Handler(request =>
        {
            Assert.AreEqual("https://www.bakabase.com/assets/releases.json", request.RequestUri!.AbsoluteUri);
            return Task.FromResult(Json($"[{string.Join(',', entries)}]"));
        }));
        var result = await Create(http).GetAsync(default);
        Assert.IsNotNull(result);
        Assert.IsTrue(result.Official);
        Assert.AreEqual(2, result.Releases.Count);
        var first = result.Releases[0];
        Assert.AreEqual("changelog", first.Demo);
        Assert.AreEqual("2.5.0-beta.71", first.Version);
        Assert.AreEqual("2026-12-16", first.Date);
        CollectionAssert.AreEqual(new[] {"标题", "Title"}, first.Title);
        var change = first.Changes.Single();
        Assert.AreEqual(1760, change.Issue);
        CollectionAssert.AreEqual(new[] {"示例", "Example"}, change.Title);
        CollectionAssert.AreEqual(new[] {"内容", "Details"}, change.Body);
        Assert.IsNull(result.Releases[1].Demo);
    }

    [TestMethod]
    public async Task ConditionalRevalidationKeepsGoodContentAcrossCorruptAndMissingResponses()
    {
        var calls = 0;
        using var http = new HttpClient(new Handler(request =>
        {
            if (calls > 0) Assert.AreEqual("\"notes\"", request.Headers.IfNoneMatch.Single().Tag);
            var response = ++calls switch
            {
                1 => Json(),
                2 => new HttpResponseMessage(HttpStatusCode.NotModified),
                3 => Json("const releases = [];"),
                4 => Json("[{}]"),
                5 => new HttpResponseMessage(HttpStatusCode.NotFound),
                6 => throw new TaskCanceledException("Upstream timeout"),
                _ => Json(Manifest.Replace("Title", "Updated"))
            };
            response.Headers.ETag = new EntityTagHeaderValue("\"notes\"");
            return Task.FromResult(response);
        }));
        var service = Create(http);
        var first = await service.GetAsync(default);
        Assert.IsNotNull(first);
        for (var i = 1; i <= 6; i++)
        {
            Assert.AreSame(first, await service.GetAsync(default));
            Assert.AreEqual(i, calls);
            _clock.Now += TimeSpan.FromMinutes(6);
            var next = await service.GetAsync(default);
            if (i < 6) Assert.AreSame(first, next);
            else Assert.AreEqual("Updated", next?.Releases.Single().Title[1]);
        }
    }

    [TestMethod]
    public async Task PrivateMirrorCanRevalidateLateHighlightsAndCoalescesRepeatedRetries()
    {
        var calls = 0;
        using var http = new HttpClient(new Handler(request =>
        {
            calls++;
            if (calls == 2)
            {
                Assert.IsTrue(request.Headers.CacheControl?.NoCache == true);
                Assert.AreEqual("\"prior\"", request.Headers.IfNoneMatch.Single().Tag);
                return Task.FromResult(Json(Manifest.Replace("beta.71", "beta.72")));
            }
            var response = Json();
            response.Headers.ETag = new EntityTagHeaderValue("\"prior\"");
            return Task.FromResult(response);
        }));
        _override = "https://mirror.example/";
        var service = Create(http);
        Assert.AreEqual("2.5.0-beta.71", (await service.GetAsync(default))?.Releases.Single().Version);
        var fresh = await service.GetAsync(default, revalidate: true);
        Assert.AreEqual("2.5.0-beta.72", fresh?.Releases.Single().Version);
        Assert.AreSame(fresh, await service.GetAsync(default, revalidate: true));
        Assert.AreSame(fresh, await service.GetAsync(default));
        Assert.AreEqual(2, calls);
        _override = null;
        var official = await service.GetAsync(default);
        Assert.AreSame(official, await service.GetAsync(default, revalidate: true));
        Assert.AreEqual(3, calls);
    }

    [TestMethod]
    public async Task NoPublicFallbackOrCacheReuseOnFeedChangeEvenForAnExplicitDefaultUrl()
    {
        var urls = new List<string>();
        using var http = new HttpClient(new Handler(request =>
        {
            urls.Add(request.RequestUri!.AbsoluteUri);
            return Task.FromResult(urls.Count == 2 ? new HttpResponseMessage(HttpStatusCode.NotFound) : Json());
        }));
        var service = Create(http);
        Assert.IsTrue((await service.GetAsync(default))!.Official);
        _override = "https://local.example/feed";
        Assert.IsNull(await service.GetAsync(default));
        Assert.IsNull(await service.GetAsync(default));
        _override = BakabaseUpdateSource.DefaultBaseUrl;
        Assert.IsFalse((await service.GetAsync(default))!.Official);
        _override = "https://me:secret@example.com/";
        Assert.IsNull(await service.GetAsync(default));
        CollectionAssert.AreEqual(new[]
        {
            "https://www.bakabase.com/assets/releases.json",
            "https://local.example/feed/changelogs/site/assets/releases.json",
            BakabaseUpdateSource.DefaultBaseUrl + "changelogs/site/assets/releases.json"
        }, urls);
    }

    [TestMethod]
    public async Task ConcurrentReadersShareOneFetchAndAnOldMirrorCannotWinARace()
    {
        var delayed = new TaskCompletionSource<HttpResponseMessage>(TaskCreationOptions.RunContinuationsAsynchronously);
        var calls = 0;
        using var http = new HttpClient(new Handler(request =>
            Interlocked.Increment(ref calls) == 1 ? delayed.Task : Task.FromResult(Json(Manifest.Replace("Title", "New")))));
        var service = Create(http);
        var first = service.GetAsync(default);
        var second = service.GetAsync(default);
        Assert.AreEqual(1, calls);
        _override = "https://mirror.example/";
        Assert.AreEqual("New", (await service.GetAsync(default))?.Releases.Single().Title[1]);
        delayed.SetResult(Json());
        Assert.IsNull(await first);
        Assert.IsNull(await second);
        Assert.AreEqual("New", (await service.GetAsync(default))?.Releases.Single().Title[1]);
        Assert.AreEqual(2, calls);
    }

    [TestMethod]
    public async Task OnlyKnownArtworkCanBeRequestedAndItsCacheIsScopedToTheFeed()
    {
        var urls = new List<string>();
        using var http = new HttpClient(new Handler(request =>
        {
            urls.Add(request.RequestUri!.AbsoluteUri);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
            });
        }));
        var service = Create(http);
        foreach (var key in new string?[] {null, "", "by-file.png", "../by-file", "https://example.org", "library?x"})
            Assert.IsNull(await service.GetIllustrationAsync(key, default));
        Assert.AreEqual(0, urls.Count);
        var first = await service.GetIllustrationAsync("by-file", default);
        Assert.AreEqual("image/png", first?.ContentType);
        Assert.AreSame(first, await service.GetIllustrationAsync("by-file", default));
        _override = "http://nas:8080/releases/";
        Assert.AreNotSame(first, await service.GetIllustrationAsync("by-file", default));
        CollectionAssert.AreEqual(new[]
        {
            "https://www.bakabase.com/assets/by-file.png",
            "http://nas:8080/releases/changelogs/site/assets/by-file.png"
        }, urls);
    }

    [TestMethod]
    public async Task ImageRetryRecoversPromptlyAfterAColdMiss()
    {
        var calls = 0;
        using var http = new HttpClient(new Handler(_ => Task.FromResult(++calls == 1
            ? new HttpResponseMessage(HttpStatusCode.ServiceUnavailable)
            : new HttpResponseMessage(HttpStatusCode.OK) {Content = new ByteArrayContent([0xff, 0xd8, 0xff])})));
        var service = Create(http);
        Assert.IsNull(await service.GetIllustrationAsync("map-en", default));
        Assert.IsNull(await service.GetIllustrationAsync("map-en", default));
        _clock.Now += TimeSpan.FromSeconds(1);
        Assert.IsNotNull(await service.GetIllustrationAsync("map-en", default));
        Assert.AreEqual(2, calls);
    }

    [TestMethod]
    public async Task RecognizesTheWebsiteJpegAndWebPAssetsWithoutTrustingContentType()
    {
        using var http = new HttpClient(new Handler(request =>
        {
            byte[] bytes = request.RequestUri!.AbsolutePath switch
            {
                "/imgs/v24/multi-device-map-en.jpg" => [0xff, 0xd8, 0xff, 0xe1],
                "/imgs/v24/download-center.webp" => "RIFF0123WEBP"u8.ToArray(),
                _ => throw new AssertFailedException()
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {Content = new ByteArrayContent(bytes)});
        }));
        var service = Create(http);
        Assert.AreEqual("image/jpeg", (await service.GetIllustrationAsync("map-en", default))?.ContentType);
        Assert.AreEqual("image/webp", (await service.GetIllustrationAsync("downloads", default))?.ContentType);
    }

    [TestMethod]
    public async Task RejectsRedirectsOversizedBodiesAndMislabeledMarkup()
    {
        var largeImage = new byte[4 * 1024 * 1024 + 1];
        new byte[] {0xff, 0xd8, 0xff}.CopyTo(largeImage, 0);
        using var http = new HttpClient(new Handler(request =>
        {
            var bytes = request.RequestUri!.AbsolutePath switch
            {
                "/assets/library.png" => largeImage,
                "/assets/releases.json" => System.Text.Encoding.UTF8.GetBytes(Manifest.PadRight(1024 * 1024 + 1)),
                "/assets/changelog.png" => [0xff, 0xd8, 0xff],
                _ => "<svg onload='x'/>"u8.ToArray()
            };
            var reply = new HttpResponseMessage(HttpStatusCode.OK) {Content = new ByteArrayContent(bytes)};
            reply.Content.Headers.ContentType = new("image/png");
            if (request.RequestUri.AbsolutePath == "/assets/changelog.png")
            {
                reply.StatusCode = HttpStatusCode.Redirect;
                reply.Headers.Location = new Uri("https://elsewhere.example/");
            }
            return Task.FromResult(reply);
        }));
        var service = Create(http);
        Assert.IsNull(await service.GetAsync(default));
        Assert.IsNull(await service.GetIllustrationAsync("library", default));
        Assert.IsNull(await service.GetIllustrationAsync("cover", default));
        Assert.IsNull(await service.GetIllustrationAsync("changelog", default));
    }

    [TestMethod]
    public async Task GalleryOnlyServesFilesNamedInTheCurrentManifest()
    {
        _override = "http://127.0.0.1:8123/releases/";
        var requests = new List<string>();
        const string fields = """
            "publicVersion":"2.5.0-beta.70",
            "gallery":[["wide.png","宽屏","Wide"],["phone.webp","手机","Phone"],
                       ["../a.png","bad","bad"],["a.png\n","bad","bad"],["https://example.org/a.png","bad","bad"],
                       ["x.svg","bad","bad"],["bad.png","bad",null],["a/b.png","bad","bad"]],
            """;
        using var http = new HttpClient(new Handler(request =>
        {
            requests.Add(request.RequestUri!.AbsoluteUri);
            var feed = request.RequestUri.AbsoluteUri.Contains("8123", StringComparison.Ordinal)
                ? Manifest.Insert(2, fields) : Manifest;
            return Task.FromResult(request.RequestUri.AbsolutePath.EndsWith(".json", StringComparison.Ordinal)
                ? Json(feed) : new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])
                });
        }));
        var service = Create(http);
        var row = (await service.GetAsync(default))!.Releases.Single();
        Assert.AreEqual("2.5.0-beta.70", row.PublicVersion);
        Assert.AreEqual(2, row.Gallery.Count);
        CollectionAssert.AreEqual(new[]{"宽屏","Wide"}, row.Gallery[0].Caption);
        Assert.AreEqual("gallery:wide.png", row.Gallery[0].Key);
        foreach(var key in new[]{"gallery:other.png","gallery:../a.png","gallery:bad.png","gallery:a.png\n"})
            Assert.IsNull(await service.GetIllustrationAsync(key,default));
        Assert.AreEqual(1, requests.Count);
        var image = await service.GetIllustrationAsync(row.Gallery[0].Key,default);
        Assert.IsNotNull(image);
        Assert.AreEqual("http://127.0.0.1:8123/releases/changelogs/site/imgs/v25/wide.png",requests.Last());
        _override = null;
        Assert.IsNull(await service.GetIllustrationAsync(row.Gallery[0].Key,default));
        Assert.AreEqual(3, requests.Count);
    }

    [TestMethod]
    public async Task ExcessiveGalleryAndBadVersionMappingCannotReplaceTheOriginalText()
    {
        var rows = string.Join(",",Enumerable.Repeat("""["a.png","图","Image"]""",9));
        var data=Manifest.Insert(2, $"\"gallery\":[{rows}],\"publicVersion\":\"../fail\",");
        _override = "https://mirror.example/";
        using var http = new HttpClient(new Handler(_ => Task.FromResult(Json(data))));
        var release = (await Create(http).GetAsync(default))!.Releases.Single();
        Assert.AreEqual(0,release.Gallery.Count);
        Assert.IsNull(release.PublicVersion);
        Assert.AreEqual("Title",release.Title[1]);
    }

}
