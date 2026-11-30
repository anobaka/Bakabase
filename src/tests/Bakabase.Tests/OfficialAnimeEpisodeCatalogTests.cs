using System.Net;
using System.Reflection;
using System.Text;
using Bakabase.Infrastructures.Components.App;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Bakabase.Service.Components.ResourceNaming;

namespace Bakabase.Tests;

[TestClass]
public sealed class OfficialAnimeEpisodeCatalogTests
{
    private const string DangersPage = "https://bokuyaba-anime.com/story/";
    private static readonly OfficialAnimeSeries Series = OfficialAnimeEpisodeCatalog.Series[0];

    private static string StoryCard(string label, string href) =>
        $"<a class='p-story_card' href='{href}'><span class='p-story_card__title'>{label}</span></a>";

    private static string Listing(int startOfSecondSeason)
    {
        var cards = new List<string> { StoryCard("あらすじ", "./introduction/") };
        for (var n = 1; n <= 25; n++)
        {
            if (n == startOfSecondSeason) cards.Add(StoryCard("第2期あらすじ", "detail/?id=1004"));
            cards.Add(StoryCard($"【karte{n}】", $"detail/?id={1200 + n}"));
        }
        cards.Add(StoryCard("第3期あらすじ", "detail/?id=1006"));
        cards.Add(StoryCard("【karte26】", "detail/?id=2026"));
        cards.Reverse();
        return string.Concat(cards);
    }

    private static IReadOnlyList<OfficialAnimeSeason> Read(OfficialAnimeSeries series, string url, string html)
    {
        using var stream = new MemoryStream(Encoding.UTF8.GetBytes(html));
        return OfficialAnimeEpisodeCatalog.ReadPage(series, url, stream);
    }

    [TestMethod]
    public void SeasonHeadersDetermineTheGuideAndUnregisteredSeasonsStayOut()
    {
        var seasons = Read(Series, DangersPage, Listing(13));
        Assert.AreEqual(2, seasons.Count);
        var premiere = seasons[1].Episodes[0];
        Assert.AreEqual(1, premiere.Number);
        Assert.AreEqual(13, premiere.AbsoluteNumber);
        Assert.AreEqual(DangersPage + "detail/?id=1213", premiere.EvidenceUrl);
        Assert.AreEqual(25, seasons.Sum(s => s.Episodes.Count));
    }

    [TestMethod]
    public void ContradictorySeasonBoundaryIsDifferentFromMissingMarkup()
    {
        Assert.ThrowsExactly<ConflictingEpisodeGuideException>(() => Read(Series, DangersPage, Listing(14)));
        Assert.ThrowsExactly<InvalidDataException>(() => Read(Series, DangersPage, "<article>Index unavailable</article>"));
    }

    [TestMethod]
    public void DedicatedSeasonPageRequiresNumberedRegularEpisodesOnTheOfficialSite()
    {
        var hero = OfficialAnimeEpisodeCatalog.Series[2];
        var season = hero.Seasons[7];
        var page = season.Episodes[0].EvidenceUrl;
        var html = string.Concat(Enumerable.Range(160, 12).Select(n => $"<a href='ep{n}/'><b>第{n}話</b></a>")) +
                   "<a href='extra/'>第170＋1話</a><a href='https://example.org/ep172/'>第172話</a>";
        var episodes = Read(hero, page, html).Single().Episodes;
        Assert.AreEqual(12, episodes.Count);
        Assert.AreEqual(1, episodes[0].Number);
        Assert.AreEqual(171, episodes[^1].AbsoluteNumber);
        Assert.AreEqual(page + "ep171/", episodes[^1].EvidenceUrl);
    }

    [TestMethod]
    public void CombinedOfficialIndexOnlyAssignsConfirmedRangesAndMatchingLinks()
    {
        var kami = OfficialAnimeEpisodeCatalog.Series[1];
        var page = OfficialAnimeEpisodeCatalog.Pages(kami).Single();
        var html = string.Concat(Enumerable.Range(1, 25).Select(n => $"<a href='./?ep={n}'>{n}</a>"));
        var seasons = Read(kami, page, html);
        Assert.AreEqual(24, seasons.Sum(s => s.Episodes.Count));
        Assert.AreEqual(13, seasons[1].Episodes[0].AbsoluteNumber);
        Assert.ThrowsExactly<InvalidDataException>(() => Read(kami, page, html.Replace("?ep=13'", "?ep=900'")));
    }

    private sealed class Publisher(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler, IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            Task.FromResult(send(request));
    }

    [TestMethod]
    [DoNotParallelize]
    public async Task KnownConflictSurvivesRestartAndOutageUntilThePublisherConfirmsTheBoundary()
    {
        var root = Directory.CreateTempSubdirectory().FullName;
        var anchor = typeof(AppService).GetField("_defaultAppDataDirectory", BindingFlags.Static | BindingFlags.NonPublic)!;
        var previous = anchor.GetValue(null);
        try
        {
            anchor.SetValue(null, root);
            using var services = new ServiceCollection().BuildServiceProvider();
            var app = new AppService(NullLogger<AppService>.Instance, null!, services);
            Assert.AreEqual(root, app.AppDataDirectory);
            string? html = null;
            var requests = 0;
            using var factory = new Publisher(request =>
            {
                requests++;
                return new HttpResponseMessage(html == null ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK)
                    { RequestMessage = request, Content = new StringContent(html ?? "") };
            });
            AnimeTitleCatalog Catalog() => new(factory, app, NullLogger<AnimeTitleCatalog>.Instance);
            var offline = Catalog();
            Assert.AreEqual(2, (await offline.GetEpisodeGuideAsync(Series, default)).Seasons.Count);
            await offline.GetEpisodeGuideAsync(Series, default);
            Assert.AreEqual(1, requests);

            html = Listing(14);
            Assert.AreEqual(0, (await Catalog().GetEpisodeGuideAsync(Series, default)).Seasons.Count);
            html = null;
            Assert.AreEqual(0, (await Catalog().GetEpisodeGuideAsync(Series, default)).Seasons.Count);

            html = Listing(13);
            var restored = await Catalog().GetEpisodeGuideAsync(Series, default);
            Assert.AreEqual(DangersPage + "detail/?id=1213", restored.Seasons[1].Episodes[0].EvidenceUrl);
            var before = requests;
            html = null;
            await Catalog().GetEpisodeGuideAsync(Series, default);
            Assert.AreEqual(before, requests, "A fresh verified disk cache survives restart.");

            // An incomplete final-season page explicitly lists a regular episode owned by season 7.
            // Even with no earlier season pages cached, that contradiction survives a restart offline.
            var hero = OfficialAnimeEpisodeCatalog.Series[2];
            var finalAvailable = true;
            using var heroPublisher = new Publisher(request =>
            {
                bool finalPage = finalAvailable && request.RequestUri?.AbsolutePath == "/episodes/final/";
                return new HttpResponseMessage(finalPage ? HttpStatusCode.OK : HttpStatusCode.ServiceUnavailable)
                {
                    RequestMessage = request, Content = new StringContent(finalPage ? "<a href='ep159/'>第159話</a>" : "")
                };
            });
            AnimeTitleCatalog HeroCatalog() => new(heroPublisher, app, NullLogger<AnimeTitleCatalog>.Instance);
            Assert.AreEqual(0, (await HeroCatalog().GetEpisodeGuideAsync(hero, default)).Seasons.Count);
            finalAvailable = false;
            Assert.AreEqual(0, (await HeroCatalog().GetEpisodeGuideAsync(hero, default)).Seasons.Count);
        }
        finally
        {
            anchor.SetValue(null, previous);
            Directory.Delete(root, true);
        }
    }

    [TestMethod]
    public void VerifiedBaselineHasOneRegularEpisodePerNumberAndPointsToPublisherEvidence()
    {
        var episodes = OfficialAnimeEpisodeCatalog.Series.SelectMany(series => series.Seasons).SelectMany(s => s.Episodes).ToList();
        Assert.AreEqual(219, episodes.Count);
        foreach (var series in OfficialAnimeEpisodeCatalog.Series)
        {
            var numbers = series.Seasons.SelectMany(season => season.Episodes.Select(e => e.AbsoluteNumber)).ToArray();
            Assert.AreEqual(numbers.Length, numbers.Distinct().Count());
            foreach (var season in series.Seasons)
                CollectionAssert.AreEqual(Enumerable.Range(1, season.Episodes.Count).ToArray(), season.Episodes.Select(e => e.Number).ToArray());
        }
        Assert.IsTrue(episodes.All(e => new Uri(e.EvidenceUrl).Scheme == "https"));
    }
}
