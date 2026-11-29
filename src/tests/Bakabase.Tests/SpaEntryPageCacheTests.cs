using System.Net;
using Bakabase.Service.Components;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Tests;

[TestClass]
public class SpaEntryPageCacheTests
{
    [TestMethod]
    public async Task LegacyValidatorsCannotHideTheInstalledPageButHashedAssetsStillRevalidate()
    {
        var directory = Directory.CreateTempSubdirectory("bakabase-spa-cache-");
        try
        {
            const string oldPage = "<script src='/assets/old-hash.js'></script>";
            const string newPage = "<script src='/assets/new-hash.js'></script>";
            var assets = directory.CreateSubdirectory("assets");
            var legacy = directory.CreateSubdirectory("previous");
            var time = new DateTime(1980, 1, 1, 0, 0, 0, DateTimeKind.Utc);
            foreach (var (path, body) in new[]
                     {
                         (Path.Combine(legacy.FullName, "index.html"), oldPage),
                         (Path.Combine(directory.FullName, "index.html"), newPage),
                         (Path.Combine(assets.FullName, "new-hash.js"), "new bundle")
                     })
            {
                await File.WriteAllTextAsync(path, body);
                File.SetLastWriteTimeUtc(path, time);
            }

            var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions {ContentRootPath = directory.FullName});
            builder.WebHost.UseUrls("http://127.0.0.1:0");
            builder.Services.AddSpaStaticFiles(options => options.RootPath = ".");
            await using var app = builder.Build();
            app.Use(BakabaseStartup.ServeCurrentSpaEntryPage);
            app.UseSpaStaticFiles();
            app.MapWhen(context => context.Request.Path == "/", root => root.UseSpa(spa => spa.Options.SourcePath = "."));
            await app.StartAsync();
            using var client = new HttpClient {BaseAddress = new Uri(app.Urls.Single())};

            // An unpatched static server gives both releases the same validators.
            using var previous = await client.GetAsync("/previous/index.html");
            Assert.AreEqual(oldPage, await previous.Content.ReadAsStringAsync());
            var oldTag = previous.Headers.ETag!;
            var oldDate = previous.Content.Headers.LastModified!.Value;
            foreach (var path in new[] {"/", "/index.html"})
            foreach (var method in new[] {HttpMethod.Get, HttpMethod.Head})
            {
                using var request = new HttpRequestMessage(method, path);
                request.Headers.IfNoneMatch.Add(oldTag);
                request.Headers.IfModifiedSince = oldDate;
                using var response = await client.SendAsync(request);
                Assert.AreEqual(HttpStatusCode.OK, response.StatusCode);
                Assert.IsTrue(response.Headers.CacheControl?.NoStore);
                Assert.IsNull(response.Headers.ETag);
                Assert.IsNull(response.Content.Headers.LastModified);
                Assert.AreEqual(method == HttpMethod.Get ? newPage : "", await response.Content.ReadAsStringAsync());
            }

            using var asset = await client.GetAsync("/assets/new-hash.js");
            using var cachedAsset = new HttpRequestMessage(HttpMethod.Get, "/assets/new-hash.js");
            cachedAsset.Headers.IfNoneMatch.Add(asset.Headers.ETag!);
            using var cached = await client.SendAsync(cachedAsset);
            Assert.AreEqual(HttpStatusCode.NotModified, cached.StatusCode);
        }
        finally
        {
            directory.Delete(true);
        }
    }
}
