using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using System.Xml.Linq;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Infrastructures.Components.App;
using Microsoft.Extensions.Logging;

namespace Bakabase.Service.Components.ResourceNaming;

// Both sources publish bulk title lists. A preview searches locally and never sends a user's paths to either site.
public sealed class AnimeTitleCatalog(IHttpClientFactory clients, AppService app, ILogger<AnimeTitleCatalog> logger,
    IEnumerable<IAnimeCatalogLink>? links = null,
    Bakabase.Modules.PluginHost.Abstractions.Services.IPluginHostService? plugins = null)
{
    private readonly SemaphoreSlim _gate = new(1);
    private AnimeTitleIndex? _index;
    private DateTime _nextCheck;

    private sealed class EpisodeGuideCache
    {
        internal readonly SemaphoreSlim Gate = new(1);
        internal DateTime NextCheck;
        internal OfficialAnimeSeries? Series;
    }

    private readonly ConcurrentDictionary<string, EpisodeGuideCache> _guides = new();

    internal async Task<OfficialAnimeSeries> GetEpisodeGuideAsync(OfficialAnimeSeries baseline, CancellationToken ct)
    {
        var cache = _guides.GetOrAdd(baseline.Title, _ => new EpisodeGuideCache());
        await cache.Gate.WaitAsync(ct);
        try
        {
            if (cache.Series != null && DateTime.UtcNow < cache.NextCheck) return cache.Series;
            var previous = cache.Series is { Seasons.Count: > 0 } verified ? verified : baseline;
            var seasons = previous.Seasons.ToDictionary(s => s.Season);
            var complete = true;
            try
            {
                var directory = AppDataStorage.Temporary.GetPath(app.AppDataDirectory, "anime-episode-guides");
                Directory.CreateDirectory(directory);
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
                deadline.CancelAfter(TimeSpan.FromSeconds(8));
                foreach (var page in OfficialAnimeEpisodeCatalog.Pages(baseline))
                {
                    var uri = new Uri(page);
                    var name = uri.Host + "-" + uri.AbsolutePath.Trim('/').Replace('/', '-') + ".html";
                    var latest = await LoadAsync(directory, name, page,
                        stream => OfficialAnimeEpisodeCatalog.ReadPage(baseline, page, stream),
                        deadline.Token, maxBytes: 1024 * 1024, requirePublisherOrigin: true, caller: ct);
                    // An unavailable early season must not hide a later season's cached conflict.
                    if (latest == null) { complete = false; continue; }
                    foreach (var season in latest) seasons[season.Season] = season;
                }
            }
            catch (ConflictingEpisodeGuideException)
            {
                logger.LogWarning("Official episode list for {Series} conflicts with its verified season boundaries", baseline.Title);
                seasons.Clear();
                complete = false;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested && IsCatalogError(ex))
            {
                logger.LogWarning(ex, "Using the verified episode guide for {Series}", baseline.Title);
                complete = false;
            }
            ct.ThrowIfCancellationRequested();
            if (!complete && cache.Series is { Seasons.Count: 0 }) seasons.Clear();
            cache.NextCheck = DateTime.UtcNow.Add(complete ? TimeSpan.FromDays(1) : TimeSpan.FromHours(1));
            return cache.Series = baseline with {Seasons = seasons.Values.OrderBy(s => s.Season).ToArray()};
        }
        finally { cache.Gate.Release(); }
    }

    internal async Task<AnimeTitleIndex?> GetAsync(CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (DateTime.UtcNow < _nextCheck) return _index;
            var directory = AppDataStorage.Temporary.GetPath(app.AppDataDirectory, "anime-title-catalog");
            Directory.CreateDirectory(directory);
            var catalog = await LoadAsync(directory, "bangumi-data.json", "https://cdn.jsdelivr.net/npm/bangumi-data@0.3/dist/data.json",
                stream => AnimeTitleIndex.ReadWorks(stream, links?.Where(link =>
                    Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog.IsEnabled(link.GetType().Assembly, plugins))
                    .ToArray()), ct);
            if (catalog != null)
            {
                var aliases = await LoadAsync(directory, "anidb.xml.gz", "https://anidb.net/api/anime-titles.xml.gz",
                    AnimeTitleIndex.ReadAliases, ct);
                _index = new AnimeTitleIndex(catalog, aliases);
            }
            _nextCheck = DateTime.UtcNow.Add(_index == null ? TimeSpan.FromMinutes(5) : TimeSpan.FromDays(1));
            return _index;
        }
        finally { _gate.Release(); }
    }

    private async Task<T?> LoadAsync<T>(string directory, string name, string url, Func<Stream, T> parse,
        CancellationToken ct, int maxBytes = 32 * 1024 * 1024, bool requirePublisherOrigin = false,
        CancellationToken? caller = null) where T : class
    {
        var path = Path.Combine(directory, name);
        var fresh = File.Exists(path) && DateTime.UtcNow - File.GetLastWriteTimeUtc(path) < TimeSpan.FromDays(7);
        if (fresh && ReadCache() is { } cached) return cached;
        var temp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            using var http = clients.CreateClient(InternalOptions.HttpClientNames.Default);
            http.Timeout = TimeSpan.FromSeconds(20);
            http.MaxResponseContentBufferSize = maxBytes;
            using var response = await http.GetAsync(url, ct);
            response.EnsureSuccessStatusCode();
            if (requirePublisherOrigin && response.RequestMessage?.RequestUri is { } resolved &&
                !string.Equals(resolved.GetLeftPart(UriPartial.Authority), new Uri(url).GetLeftPart(UriPartial.Authority),
                    StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("Official episode guide redirected to another site.");
            await using (var file = File.Create(temp)) await response.Content.CopyToAsync(file, ct);
            T result;
            using (var file = File.OpenRead(temp)) result = parse(file);
            File.Move(temp, path, true);
            return result;
        }
        catch (ConflictingEpisodeGuideException) when (requirePublisherOrigin && File.Exists(temp))
        {
            // Retain the publisher's contradictory page across restarts and network outages. Backdate it
            // so the next refresh can immediately replace it once the publisher supplies a consistent guide.
            try
            {
                File.SetLastWriteTimeUtc(temp, DateTime.UnixEpoch);
                File.Move(temp, path, true);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                logger.LogWarning(ex, "Unable to cache conflicting official episode guide {Source}", name);
            }
            throw;
        }
        catch (Exception ex) when (!(caller ?? ct).IsCancellationRequested && IsCatalogError(ex))
        {
            logger.LogWarning(ex, "Unable to refresh anime catalog {Source}", name);
            return ReadCache();
        }
        finally { File.Delete(temp); }

        T? ReadCache()
        {
            if (!File.Exists(path)) return null;
            try { using var file = File.OpenRead(path); return parse(file); }
            catch (Exception ex) when (IsCatalogError(ex))
            {
                logger.LogWarning(ex, "Unable to read cached anime title catalog {Source}", name);
                return null;
            }
        }
    }

    private static bool IsCatalogError(Exception ex) => ex is HttpRequestException or OperationCanceledException or
        IOException or InvalidDataException or JsonException or XmlException or UnauthorizedAccessException;
}

internal sealed record AnimeWork(string Title, string? Chinese, string Kind, int? Year, string Url,
    string? AniDbId, IReadOnlyList<string> Aliases, IReadOnlyDictionary<string, string>? LocalizedTitles = null);

internal sealed record AniDbTitles(string[] Aliases, Dictionary<string, string> OfficialTitles);

internal sealed class AnimeTitleIndex
{
    private readonly Dictionary<string, List<AnimeWork>> _byTitle = new(StringComparer.Ordinal);
    private readonly Dictionary<string, AnimeWork?> _byUrl = new(StringComparer.Ordinal);
    private readonly Dictionary<AnimeWork, HashSet<int>> _seasons = new();
    private readonly Dictionary<AnimeWork, string[]> _aliasKeys = new();

    internal IReadOnlyList<string> Languages { get; }

    internal AnimeTitleIndex(IEnumerable<AnimeWork> works, Dictionary<string, AniDbTitles>? aniDb)
    {
        var languages = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in works)
        {
            var work = entry;
            var aliases = entry.Aliases.Append(entry.Title);
            if (entry.AniDbId != null && aniDb?.TryGetValue(entry.AniDbId, out var extra) == true)
            {
                var titles = new Dictionary<string, string>(entry.LocalizedTitles ?? new Dictionary<string, string>(), StringComparer.OrdinalIgnoreCase);
                foreach (var (language, title) in extra.OfficialTitles) titles.TryAdd(language, title);
                work = entry with { LocalizedTitles = titles };
                aliases = aliases.Concat(extra.Aliases).Concat(extra.OfficialTitles.Values);
            }
            if (work.LocalizedTitles != null) languages.UnionWith(work.LocalizedTitles.Keys);
            if (!_byUrl.TryAdd(work.Url, work)) _byUrl[work.Url] = null;
            var seasons = _seasons[work] = [];
            var aliasKeys = new HashSet<string>(StringComparer.Ordinal);
            foreach (var alias in aliases.Distinct())
            {
                if (AnimeRelease.Season(alias) is { } n) seasons.Add(n);
                var key = AnimeRelease.Key(alias);
                if (key.Length == 0) continue;
                aliasKeys.Add(key);
                var withoutSeason = AnimeRelease.Key(AnimeRelease.UnbracketedTitle(alias));
                if (withoutSeason.Length >= 2 && !withoutSeason.All(char.IsDigit)) aliasKeys.Add(withoutSeason);
                if (!_byTitle.TryGetValue(key, out var hits)) _byTitle.Add(key, hits = []);
                if (!hits.Contains(work)) hits.Add(work);
            }
            _aliasKeys[work] = aliasKeys.Where(a => a.Length >= 2).OrderByDescending(a => a.Length).ToArray();
        }
        Languages = languages.Order(StringComparer.OrdinalIgnoreCase).ToArray();
    }

    internal AnimeWork? Match(string release, string? extracted = null)
    {
        var season = AnimeRelease.Season(release);
        var year = AnimeRelease.Year(release);
        var kind = AnimeRelease.Kind(release);
        var midSeries = AnimeRelease.MidSeriesRange(release);
        var title = AnimeRelease.Key(AnimeRelease.UnbracketedTitle(release));
        var queries = AnimeRelease.TitleQueries(release).ToList();
        if (extracted != null && AnimeRelease.Key(extracted) is { Length: >= 3 } key &&
            AnimeRelease.Key(release).Contains(key, StringComparison.Ordinal)) queries.Add(extracted);
        var hits = new HashSet<AnimeWork>();
        foreach (var query in queries)
        {
            if (!_byTitle.TryGetValue(AnimeRelease.Key(query), out var candidates)) continue;
            foreach (var work in candidates)
            {
                var seasons = _seasons[work];
                if (season.HasValue && !SupportsSeason(work, season.Value)) continue;
                if (midSeries && season == null && seasons.Count == 0) continue;
                if (year != null && work.Year != year) continue;
                if (kind != null && kind != work.Kind) continue;
                if (AgreesWithTitle(work, title)) hits.Add(work);
            }
        }
        return hits.Count == 1 ? hits.Single() : null;
    }

    internal bool SupportsSeason(AnimeWork work, int season) => _seasons[work].Contains(season) ||
        season == 1 && _seasons[work].Count == 0;

    internal AnimeWork? FindByUrl(string url) => _byUrl.GetValueOrDefault(url);

    // Full titles can mix scripts ("銀河英雄伝説 Die Neue These") or give multiple
    // translations. An exact alias for only the base series cannot discard a subtitle.
    internal bool AgreesWithTitle(AnimeWork work, string titleKey)
    {
        var remaining = titleKey;
        foreach (var alias in _aliasKeys[work])
        {
            remaining = remaining.Replace(alias, "", StringComparison.Ordinal);
            if (remaining.Length == 0) return true;
        }
        // No overlap permits an independent bracketed alias, or an uninformative
        // enclosing folder when its contents identify the work.
        return remaining == titleKey;
    }

    internal static List<AnimeWork> ReadWorks(Stream stream, IReadOnlyList<IAnimeCatalogLink>? links = null)
    {
        using var doc = JsonDocument.Parse(stream);
        var works = new List<AnimeWork>();
        if (!doc.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            throw new InvalidDataException("Missing bangumi-data items.");
        foreach (var item in items.EnumerateArray())
        {
            string? Field(string name) => item.TryGetProperty(name, out var value) ? value.GetString() : null;
            if (Field("title") is not { Length: > 0 } title || !item.TryGetProperty("sites", out var sites)) continue;
            var ids = sites.EnumerateArray().Where(s => s.TryGetProperty("id", out var id) &&
                    int.TryParse(id.ToString(), out var n) && n > 0)
                .ToLookup(s => s.GetProperty("site").GetString(), s => s.GetProperty("id").ToString());
            var url = ids["mal"].FirstOrDefault() is { } mal ? $"https://myanimelist.net/anime/{mal}" :
                links?.Select(link => link.Resolve(ids)).FirstOrDefault(link => link != null) ??
                (ids["anidb"].FirstOrDefault() is { } aid ? $"https://anidb.net/anime/{aid}" : null);
            if (url == null) continue;
            var aliases = new List<string>();
            var localized = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (item.TryGetProperty("titleTranslate", out var translations))
            {
                foreach (var lang in translations.EnumerateObject())
                {
                    if (!IsTitleLanguage(lang.Name) || lang.Value.ValueKind != JsonValueKind.Array) continue;
                    foreach (var name in lang.Value.EnumerateArray().Select(n => n.GetString()).OfType<string>()
                                 .Where(n => !string.IsNullOrWhiteSpace(n)))
                    {
                        aliases.Add(name);
                        localized.TryAdd(lang.Name, name);
                    }
                }
            }
            var zh = localized.GetValueOrDefault("zh-Hans") ?? localized.GetValueOrDefault("zh-Hant");
            // The dataset specifies UTC instant of first broadcast, often midnight in Japan on the following day.
            int? year = DateTimeOffset.TryParse(Field("begin"), out var date) ? date.ToOffset(TimeSpan.FromHours(9)).Year : null;
            works.Add(new AnimeWork(title, zh == title ? null : zh, Field("type") ?? "", year, url,
                ids["anidb"].FirstOrDefault(), aliases, localized));
        }
        if (works.Count == 0) throw new InvalidDataException("Empty bangumi-data title catalog.");
        return works;
    }

    // AniDB's x-jat/x-kot/x-zht are romanizations; 'syn', 'short' and 'main' can aid lookup without being translated titles.
    private static bool IsTitleLanguage(string lang) => lang.Length >= 2 && !lang.StartsWith("x-", StringComparison.OrdinalIgnoreCase)
        && lang is not ("und" or "zxx" or "mul");

    internal static Dictionary<string, AniDbTitles> ReadAliases(Stream stream)
    {
        using var gzip = new GZipStream(stream, CompressionMode.Decompress);
        using var reader = XmlReader.Create(gzip, new XmlReaderSettings { MaxCharactersInDocument = 64 * 1024 * 1024 });
        var doc = XDocument.Load(reader);
        var result = new Dictionary<string, AniDbTitles>();
        foreach (var anime in doc.Root?.Elements("anime") ?? [])
        {
            if ((string?)anime.Attribute("aid") is not { } id) continue;
            var titles = anime.Elements("title").ToArray();
            var official = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var title in titles)
                if ((string?)title.Attribute("type") == "official" && (string?)title.Attribute(XNamespace.Xml + "lang") is { } lang &&
                    IsTitleLanguage(lang) && !string.IsNullOrWhiteSpace(title.Value))
                    official.TryAdd(lang, title.Value);
            var aliases = titles.Where(t => (string?)t.Attribute("type") is "main" or "official" or "syn" &&
                (string?)t.Attribute(XNamespace.Xml + "lang") is "x-jat" or "ja" or "en" or "zh-Hans" or "zh-Hant")
                .Select(t => t.Value).ToArray();
            result[id] = new(aliases, official);
        }
        if (result.Count == 0) throw new InvalidDataException("Empty AniDB title list.");
        return result;
    }
}

/// <summary>Optional link for a numeric provider identifier in the anime metadata catalogue.</summary>
public interface IAnimeCatalogLink
{
    string? Resolve(ILookup<string?, string> ids);
}
