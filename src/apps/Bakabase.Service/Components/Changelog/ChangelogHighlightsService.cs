using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Service.Models.View;
using Microsoft.Extensions.Logging;

namespace Bakabase.Service.Components.Changelog;

/// <summary>
/// Optional website content, loaded independently of the Markdown archive. A private feed can
/// mirror the same files under changelogs/site/ without ever contacting the public website.
/// </summary>
public sealed class ChangelogHighlightsService(BakabaseUpdateSource source, ILogger<ChangelogHighlightsService> logger)
{
    internal sealed record Illustration(byte[] Bytes, string ContentType);

    private static readonly HttpClient SharedHttp = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    });

    private readonly HttpClient _http = SharedHttp;
    private readonly TimeProvider _clock = TimeProvider.System;

    internal ChangelogHighlightsService(BakabaseUpdateSource source, ILogger<ChangelogHighlightsService> logger,
        HttpClient http, TimeProvider clock) : this(source, logger) => (_http, _clock) = (http, clock);

    private sealed class Entry<T> where T : class
    {
        public readonly SemaphoreSlim Gate = new(1, 1);
        public DateTimeOffset RefreshAt;
        public DateTimeOffset RetryAt;
        public EntityTagHeaderValue? ETag;
        public T? Value;
    }

    private sealed class Feed(BakabaseUpdateSource.Snapshot snapshot)
    {
        public readonly BakabaseUpdateSource.Snapshot Source = snapshot;
        public readonly string Root = snapshot.IsDefault
            ? "https://www.bakabase.com/"
            : BakabaseUpdateSource.Normalize(snapshot.Url) + "changelogs/site/";
        public readonly Entry<ChangelogHighlightsViewModel> Highlights = new();
        public readonly Dictionary<string, Entry<Illustration>> Images = new();
        public readonly Queue<string> ImageOrder = new();
    }

    private readonly object _sync = new();
    private Feed? _feed;

    // Keep only one source's slots. A request still in flight on an old feed cannot
    // populate the new cache, and a slow mirror never holds up a source switch.
    private Feed? CurrentFeed()
    {
        lock (_sync)
        {
            try
            {
                var snapshot = source.GetSnapshot();
                if (_feed?.Source != snapshot) _feed = new Feed(snapshot);
                return _feed;
            }
            catch (Exception ex) when (ex is ArgumentException or IOException or InvalidDataException
                                          or JsonException or UnauthorizedAccessException)
            {
                logger.LogDebug("Cannot resolve the release highlights source ({Reason})", ex.GetType().Name);
                return null;
            }
        }
    }

    internal Task<ChangelogHighlightsViewModel?> GetAsync(CancellationToken ct, bool revalidate = false)
    {
        var feed = CurrentFeed();
        return feed == null
            ? Task.FromResult<ChangelogHighlightsViewModel?>(null)
            : ReadAsync(feed, feed.Highlights, "assets/releases.json", 1024 * 1024, TimeSpan.FromSeconds(5),
                data => Parse(data, feed.Source.IsDefault), ct, revalidate: revalidate && !feed.Source.IsDefault);
    }

    internal async Task<Illustration?> GetIllustrationAsync(string? key, CancellationToken ct)
    {
        // Built-in illustrations use fixed keys. Gallery keys must also occur in
        // the active source's validated manifest. Never accept a client URL.
        if (CurrentFeed() is not { } feed) return null;
        var path = key switch
        {
            "library" => "assets/library.png",
            "cover" => "imgs/v25/resource-detail-hero-cn.png",
            "by-file" => "assets/by-file.png",
            "by-folder" => "assets/by-folder.png",
            "file-groups" => "assets/file-groups.png",
            "mark-preview" => "assets/mark-preview.png",
            "changelog" => "assets/changelog.png",
            "map-cn" => "imgs/v24/multi-device-map-cn.jpg",
            "map-en" => "imgs/v24/multi-device-map-en.jpg",
            "downloads" => "imgs/v24/download-center.webp",
            "seasons" => "imgs/v24/resource-folder-naming.png",
            _ => null
        };
        if (path == null)
        {
            if (key == null || !key.StartsWith(GalleryPrefix, StringComparison.Ordinal)) return null;
            var file = key[GalleryPrefix.Length..];
            if (!GalleryFile.IsMatch(file)) return null;
            var highlights = await GetAsync(ct);
            if (highlights == null || !ReferenceEquals(feed, CurrentFeed()) ||
                !highlights.Releases.Any(r => r.Gallery.Any(img => img.Key == key))) return null;

            path = "imgs/v25/" + file;
        }

        // Bound memory across many releases. Evict old image entries without
        // holding the provider lock across a network request.
        Entry<Illustration> entry;
        lock (_sync)
        {
            if (!feed.Images.TryGetValue(path, out entry!))
            {
                if (feed.Images.Count >= 24) feed.Images.Remove(feed.ImageOrder.Dequeue());
                feed.ImageOrder.Enqueue(path);
                feed.Images.Add(path, entry = new());
            }
        }
        // The screenshot viewer has an explicit retry action. Coalesce simultaneous
        // misses but let it try again promptly on a transient network failure.
        return await ReadAsync(feed, entry, path, 4 * 1024 * 1024,
            TimeSpan.FromSeconds(10), Image, ct, coldRetrySeconds: 1);
    }

    private async Task<T?> ReadAsync<T>(Feed feed, Entry<T> entry, string path, int maxBytes, TimeSpan timeout,
        Func<byte[], T?> parse, CancellationToken ct, int coldRetrySeconds = 30, bool revalidate = false) where T : class
    {
        await entry.Gate.WaitAsync(ct);
        try
        {
            var now = _clock.GetUtcNow();
            // A private mirror can publish the gallery after the installer. Coalesce explicit
            // rechecks without forcing every reader to wait for the full cache lifetime.
            if (entry.RefreshAt <= now || (revalidate && entry.RetryAt <= now))
            {
                if (revalidate) entry.RetryAt = now.AddSeconds(5);
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
                deadline.CancelAfter(timeout);
                using var request = new HttpRequestMessage(HttpMethod.Get, feed.Root + path);
                if (revalidate) request.Headers.CacheControl = new CacheControlHeaderValue { NoCache = true };
                if (entry.ETag != null) request.Headers.IfNoneMatch.Add(entry.ETag);
                using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead,
                    deadline.Token);
                if (response.StatusCode != HttpStatusCode.NotModified || entry.Value == null)
                {
                    if (response.StatusCode != HttpStatusCode.OK) throw new HttpRequestException();
                    await response.Content.LoadIntoBufferAsync(maxBytes, deadline.Token);
                    var data = await response.Content.ReadAsByteArrayAsync(deadline.Token);
                    entry.Value = parse(data) ?? throw new InvalidDataException();
                    entry.ETag = response.Headers.ETag;
                }

                entry.RefreshAt = _clock.GetUtcNow().AddMinutes(5);
            }
        }
        catch (Exception ex) when (!ct.IsCancellationRequested && ex is HttpRequestException or IOException
                                       or InvalidDataException or OperationCanceledException or JsonException)
        {
            // Also back off a cold miss: custom archives need not publish highlights.
            // Never log the configured base URL or a remote payload.
            entry.RefreshAt = _clock.GetUtcNow().AddSeconds(entry.Value == null ? coldRetrySeconds : 30);
            logger.LogDebug("Release asset {Asset} unavailable ({Reason})", path, ex.GetType().Name);
        }
        finally
        {
            entry.Gate.Release();
        }

        return ReferenceEquals(feed, CurrentFeed()) ? entry.Value : null;
    }

    private static Illustration? Image(byte[] bytes)
    {
        ReadOnlySpan<byte> data = bytes;
        if (data is [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ..]) return new(bytes, "image/png");
        if (data is [0xff, 0xd8, 0xff, ..]) return new(bytes, "image/jpeg");
        if (data.Length >= 12 && data.StartsWith("RIFF"u8) && data.Slice(8, 4).SequenceEqual("WEBP"u8))
            return new(bytes, "image/webp");
        return null;
    }

    private const string GalleryPrefix = "gallery:";
    private static readonly Regex GalleryFile = new(@"\A[a-z0-9][a-z0-9_-]{0,95}\.(png|jpg|webp)\z",
        RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    private static List<ChangelogShotViewModel> ReadGallery(JsonElement gallery)
    {
        if (gallery.ValueKind != JsonValueKind.Array || gallery.GetArrayLength() > 8) return [];
        var shots = new List<ChangelogShotViewModel>();
        foreach (var item in gallery.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Array || item.GetArrayLength() != 3 ||
                Text(item[0]) is not { } file || !GalleryFile.IsMatch(file) ||
                Text(item[1]) is not { } cn || Text(item[2]) is not { } en) continue;
            shots.Add(new(GalleryPrefix + file, [cn, en]));
        }
        return shots;
    }

    // Parse data only. Unknown demos never become navigation targets, and an invalid release
    // must not prevent reading unrelated entries in the same manifest.
    private static ChangelogHighlightsViewModel? Parse(byte[] data, bool official)
    {
        using var doc = JsonDocument.Parse(data, new JsonDocumentOptions {MaxDepth = 12});
        if (doc.RootElement.ValueKind != JsonValueKind.Array) return null;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var releases = new List<ChangelogHighlightViewModel>();
        foreach (var entry in doc.RootElement.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.Object) continue;
            JsonElement Field(string name) => entry.TryGetProperty(name, out var value) ? value : default;

            var version = Text(Field("version"));
            var parsed = ChangelogService.ParseVersion(version);
            var date = Text(Field("date"));
            var channel = Text(Field("channel"));
            var list = Field("changes");
            if (version == null || parsed == null || parsed.ToString() != version ||
                channel != (parsed.IsPrerelease ? "beta" : "stable") ||
                !DateOnly.TryParseExact(date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ||
                Pair(Field("title")) is not { } title || Pair(Field("short")) is not { } label ||
                Pair(Field("intro")) is not { } intro || list.ValueKind != JsonValueKind.Array)
                continue;

            var changes = new List<ChangelogChangeViewModel>();
            foreach (var row in list.EnumerateArray())
            {
                if (row.ValueKind == JsonValueKind.Array && row.GetArrayLength() == 5 &&
                    row[0].ValueKind == JsonValueKind.Number && row[0].TryGetInt32(out var issue) && issue > 0 &&
                    Text(row[1]) is { } cn && Text(row[2]) is { } en &&
                    Text(row[3]) is { } cnBody && Text(row[4]) is { } enBody)
                    changes.Add(new(issue, [cn, en], [cnBody, enBody]));
            }

            if (changes.Count == 0 || !seen.Add(version)) continue;
            var demo = Text(Field("demo"));
            if (demo is not ("collection" or "copy" or "marks" or "devices" or "changelog")) demo = null;
            // A private build can mirror an official release with a different version.
            // It may only offer an external link to a valid fixed-origin public tag.
            var mapped = official ? null : Text(Field("publicVersion"));
            if (mapped != null && ChangelogService.ParseVersion(mapped)?.ToString() != mapped) mapped = null;
            releases.Add(new(version, date!, channel, title, label, intro, demo, changes,
                ReadGallery(Field("gallery")), mapped));
        }
        return releases.Count == 0 ? null : new(official, releases);
    }

    private static string? Text(JsonElement value)
    {
        if (value.ValueKind != JsonValueKind.String) return null;
        try
        {
            var text = value.GetString();
            return !string.IsNullOrWhiteSpace(text) && text.Length <= 4096 ? text : null;
        }
        catch (InvalidOperationException)
        {
            // JsonDocument defers decoding strings, including unpaired surrogate escapes.
            return null;
        }
    }

    private static string[]? Pair(JsonElement pair) =>
        pair.ValueKind == JsonValueKind.Array && pair.GetArrayLength() == 2 &&
        Text(pair[0]) is { } cn && Text(pair[1]) is { } en ? [cn, en] : null;
}
