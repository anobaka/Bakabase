using System.Net;
using System.Text;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite.Models;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json;

namespace Bakabase.Modules.ThirdParty.Tests
{
    [TestClass]
    public class DLsiteTests
    {
        private const string WorkUrl = "https://www.dlsite.com/maniax/work/=/product_id/RJ324742.html";
        private const string InfoUrl = "https://www.dlsite.com/maniax/product/info/ajax?product_id=RJ324742&cdn_cache_min=1";
        private const string BookUrl = "https://www.dlsite.com/books/work/=/product_id/BJ370220.html";
        private const string ComicUrl = "https://www.dlsite.com/comic/work/=/product_id/BJ370220.html";
        private const string ComipoUrl = "https://www.comipo.app/product/BJ370220";

        [DataTestMethod]
        [DataRow("RJ01248749", "maniax")]
        [DataRow("RJ01348097", "maniax")]
        [DataRow("rj01348097", "maniax")] // case-insensitive
        [DataRow("BJ01345678", "books")]
        [DataRow("VJ006100", "pro")]
        [DataRow("XX12345678", "home")] // unknown prefix → fallback
        [DataRow("", "home")]
        [DataRow("R", "home")]
        public void GetCategoryByWorkId_RoutesByPrefix(string id, string expected)
        {
            Assert.AreEqual(expected, DLsiteClient.GetCategoryByWorkId(id));
        }

        [TestMethod]
        public async Task CurrentWorkPageReturnsGalleryIntroductionPropertiesAndRatingForLowercaseId()
        {
            var site = new FixtureSite(
                (WorkUrl, Html(Fixture("work"))),
                (InfoUrl, new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("""{"RJ324742":{"rate_average_2dp":"4.81"}}""", Encoding.UTF8, "application/json")
                }));

            var detail = await Parse("rj324742", site);

            Assert.IsNotNull(detail);
            Assert.AreEqual("テスト作品", detail.Name);
            CollectionAssert.AreEqual(new[] { "https://img.dlsite.jp/RJ324742_img_main.jpg", "https://img.dlsite.jp/RJ324742_img_smp1.jpg" }, detail.CoverUrls);
            StringAssert.Contains(detail.Introduction, "紹介の前半");
            StringAssert.Contains(detail.Introduction, "紹介の後半");
            Assert.IsFalse(detail.Introduction!.Contains("別作品の説明"));
            var properties = detail.PropertiesOnTheRightSideOfCover!;
            CollectionAssert.AreEqual(new[] { "テストサークル" }, properties["サークル名"]);
            CollectionAssert.AreEqual(new[] { "2021年5月5日" }, properties["販売日"]);
            CollectionAssert.AreEqual(new[] { "ファンタジー", "冒険" }, properties["ジャンル"]);
            CollectionAssert.AreEqual(new[] { "ゲーム", "音楽あり" }, properties["作品形式"]);
            Assert.AreEqual(4.81m, detail.Rating);
        }

        [TestMethod]
        public async Task LegacyWorkPageSurvivesAnUnavailableRating()
        {
            const string html = """
                <h1 id="work_name">旧作品</h1>
                <div class="product-slider-data"><div data-src="//img.dlsite.jp/old.jpg"></div></div>
                <div class="work_parts_container"><p>旧ページの紹介</p></div>
                <table id="work_maker"><tbody><tr><th>サークル名</th><td><span><a href="/circle">作者</a></span></td></tr></tbody></table>
                <table id="work_outline"><tbody><tr><th>ジャンル</th><td><div><a>冒険</a><a>ゲーム</a></div></td></tr></tbody></table>
                """;
            var site = new FixtureSite((WorkUrl, Html(html)), (InfoUrl, new HttpResponseMessage(HttpStatusCode.ServiceUnavailable)));

            var detail = await Parse("RJ324742", site);

            Assert.IsNotNull(detail);
            Assert.AreEqual("旧作品", detail.Name);
            CollectionAssert.AreEqual(new[] { "https://img.dlsite.jp/old.jpg" }, detail.CoverUrls);
            StringAssert.Contains(detail.Introduction, "旧ページの紹介");
            CollectionAssert.AreEqual(new[] { "作者" }, detail.PropertiesOnTheRightSideOfCover!["サークル名"]);
            CollectionAssert.AreEqual(new[] { "冒険", "ゲーム" }, detail.PropertiesOnTheRightSideOfCover["ジャンル"]);
            Assert.IsNull(detail.Rating);
            CollectionAssert.AreEqual(new[] { WorkUrl, InfoUrl }, site.Requests);
        }

        [TestMethod]
        public async Task BookFollowsItsCategoryAndComipoRedirectsToTheSameWork()
        {
            var site = new FixtureSite(
                (BookUrl, Redirect("/comic/work/=/product_id/BJ370220.html", HttpStatusCode.MovedPermanently)),
                (ComicUrl, Redirect(ComipoUrl)), (ComipoUrl, Html(Fixture("comipo"))));

            var detail = await Parse("bj370220", site);

            Assert.IsNotNull(detail);
            Assert.AreEqual("テストコミック", detail.Name);
            CollectionAssert.AreEqual(new[] { "https://img.comipo.app/modpub/images2/work/books/BJ371000/BJ370220_img_main.jpg" }, detail.CoverUrls);
            StringAssert.Contains(detail.Introduction, "コミックの紹介文");
            CollectionAssert.AreEqual(new[] { "作者A", "作者B" }, detail.PropertiesOnTheRightSideOfCover!["著者"]);
            CollectionAssert.AreEqual(new[] { "テスト出版社" }, detail.PropertiesOnTheRightSideOfCover["出版社"]);
        }

        [DataTestMethod]
        [DataRow("https://example.org/books/work/=/product_id/BJ370220.html")]
        [DataRow("http://www.dlsite.com/comic/work/=/product_id/BJ370220.html")]
        [DataRow("http://www.comipo.app/product/BJ370220")]
        [DataRow("https://www.comipo.app/product/BJ370221")]
        [DataRow("/comic/work/=/product_id/BJ370221.html")]
        [DataRow("/comic/")]
        public async Task RedirectOutsideTheRequestedSecureWorkPageReturnsNullBeforeAnotherRequest(string location)
        {
            var site = new FixtureSite((BookUrl, Redirect(location)));
            Assert.IsNull(await Parse("BJ370220", site));
            CollectionAssert.AreEqual(new[] { BookUrl }, site.Requests);
        }

        [DataTestMethod]
        [DataRow(HttpStatusCode.NotFound)]
        [DataRow(HttpStatusCode.OK)]
        public async Task MissingWorkOrInterstitialHasNoDetail(HttpStatusCode status)
        {
            var site = new FixtureSite((WorkUrl, new HttpResponseMessage(status)
                { Content = new StringContent("<html><h1>DLsite</h1></html>") }));
            Assert.IsNull(await Parse("RJ324742", site));
            CollectionAssert.AreEqual(new[] { WorkUrl }, site.Requests);
        }

        [TestMethod]
        public async Task RegionRestrictionPageWithAWorkNameAndStoreLogoHasNoDetail()
        {
            const string url = "https://www.dlsite.com/maniax/work/=/product_id/RJ01248749.html";
            const string html = """
                <html><head><meta property="og:image" content="https://www.dlsite.com/modpub/images/web/home/summary_large_image_ja_jp.png"></head>
                <body><h1 id="work_name">テスト作品</h1><section class="p-restricted">
                <div class="error_message" data-component="work-restricted-message">この作品はお住まいの地域では購入できません。</div>
                </section></body></html>
                """;
            var site = new FixtureSite((url, Html(html)));

            Assert.IsNull(await Parse("RJ01248749", site));
            CollectionAssert.AreEqual(new[] { url }, site.Requests);
        }

        [TestMethod]
        public async Task ComipoPageForAnotherWorkIsNotImportedUnderTheRequestedId()
        {
            var site = new FixtureSite((BookUrl, Redirect(ComipoUrl)),
                (ComipoUrl, Html(Fixture("comipo").Replace("BJ370220", "BJ370221"))));
            Assert.IsNull(await Parse("BJ370220", site));
        }

        [DataTestMethod]
        [DataRow("RJ324742")]
        [DataRow("RJ01348097")]
        [Ignore("Manual integration test against live DLsite. Run locally to verify parser changes.")]
        public async Task ParseWorkDetailById_ReturnsPopulatedDetail(string id)
        {
            var detail = await Parse(id);

            Console.WriteLine(JsonConvert.SerializeObject(detail, Formatting.Indented));

            Assert.IsNotNull(detail, $"Expected non-null detail for {id}");
            Assert.IsFalse(string.IsNullOrWhiteSpace(detail.Name), $"Expected non-empty Name for {id}");
            Assert.IsTrue((detail.CoverUrls?.Length ?? 0) > 0, $"Expected at least one cover URL for {id}");
        }

        [TestMethod]
        [Ignore("Manual integration test against live DLsite.")]
        public async Task ParseWorkDetailById_NonExistentId_ReturnsNull()
        {
            var detail = await Parse("RJ99999999");

            Assert.IsNull(detail);
        }

        private static string Fixture(string name) =>
            File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "Fixtures", "DLsite", name + ".html"));

        private static HttpResponseMessage Html(string html) => new(HttpStatusCode.OK)
            { Content = new StringContent(html, Encoding.UTF8, "text/html") };

        private static HttpResponseMessage Redirect(string location, HttpStatusCode status = HttpStatusCode.Found) =>
            new(status) { Headers = { Location = new Uri(location, UriKind.RelativeOrAbsolute) } };

        private sealed class FixtureSite(params (string Url, HttpResponseMessage Response)[] pages) : HttpMessageHandler
        {
            public List<string> Requests { get; } = [];

            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
            {
                var url = request.RequestUri!.AbsoluteUri;
                Requests.Add(url);
                var response = pages.SingleOrDefault(page => page.Url == url).Response ?? new HttpResponseMessage(HttpStatusCode.NotFound);
                response.RequestMessage = request;
                return Task.FromResult(response);
            }
        }

        private static async Task<DLsiteProductDetail?> Parse(string id, HttpMessageHandler? site = null)
        {
            var di = new ServiceCollection();
            di.AddLogging();
            di.AddHttpClient(InternalOptions.HttpClientNames.DLsite,
                    c => c.DefaultRequestHeaders.Add("User-Agent", InternalOptions.DefaultHttpUserAgent))
                .ConfigurePrimaryHttpMessageHandler(() => site ?? new HttpClientHandler { AllowAutoRedirect = false });
            di.AddSingleton<DLsiteClient>();

            using var services = di.BuildServiceProvider();
            return await services.GetRequiredService<DLsiteClient>().ParseWorkDetailById(id);
        }
    }
}
