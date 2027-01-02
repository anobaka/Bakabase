using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Components;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.StandardValue.Abstractions.Components;
using Microsoft.Extensions.Logging;
using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.Enhancer.Abstractions.Attributes;
using Bootstrap.Extensions;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi;

public partial class KodiEnhancer(ILoggerFactory loggerFactory, IFileManager fileManager, IServiceProvider serviceProvider)
    : AbstractEnhancer<KodiEnhancerTarget, KodiEnhancerContext, object?>(loggerFactory, fileManager, serviceProvider)
{
    /// <summary>
    /// What tells the files of one work apart when it is split into several, as Kodi names them.
    /// </summary>
    [GeneratedRegex(@"[\s._-]+(?:cd|dvd|dis[ck]|part|pt)[\s._-]*\d+$", RegexOptions.IgnoreCase)]
    private static partial System.Text.RegularExpressions.Regex PartNumber();

    protected override async Task<KodiEnhancerContext?> BuildContextInternal(Resource resource, object? options,
        EnhancementLogCollector logCollector, CancellationToken ct)
    {
        try
        {
            // The NFO of a file lies beside it, the one of a folder inside it.
            var searchDirectory = resource.IsFile ? Path.GetDirectoryName(resource.Path) : resource.Path;

            if (string.IsNullOrEmpty(searchDirectory) || !Directory.Exists(searchDirectory))
            {
                Logger.LogWarning($"Cannot determine or access directory for resource: {resource.Path}");
                logCollector.LogWarning(EnhancementLogEvent.Error,
                    $"Cannot determine or access directory for resource: {resource.Path}");
                return null;
            }

            logCollector.LogInfo(EnhancementLogEvent.DataFetching,
                $"Searching for NFO files in: {searchDirectory} (Resource is {(resource.IsFile ? "file" : "folder")})",
                new { Directory = searchDirectory, IsFile = resource.IsFile });

            var nfoFiles = Directory.EnumerateFiles(searchDirectory)
                .Where(f => Path.GetExtension(f).Equals(".nfo", StringComparison.OrdinalIgnoreCase) &&
                            !Path.GetFileName(f).StartsWith("._"))
                .OrderByNatural()
                .ToList();
            if (!nfoFiles.Any())
            {
                Logger.LogInformation($"No .nfo files found in directory: {searchDirectory}");
                logCollector.LogWarning(EnhancementLogEvent.DataFetched,
                    $"No .nfo files found in directory: {searchDirectory}");
                return null;
            }

            logCollector.LogInfo(EnhancementLogEvent.DataFetched,
                $"Found {nfoFiles.Count} NFO file(s)",
                new { Files = nfoFiles.Select(Path.GetFileName).ToList() });

            // The names under which an NFO describes this resource, the most specific first.
            var fileName = Path.GetFileNameWithoutExtension(resource.Path)!;
            var ownNames = resource.IsFile
                ? new[] { fileName, PartNumber().Replace(fileName, string.Empty), "movie", "album", "artist" }.Distinct().ToArray()
                : ["tvshow", "movie", "album", "artist", Path.GetFileName(resource.Path)!];

            var context = await FindNfo(resource, ownNames, nfoFiles, logCollector, ct);
            if (context == null)
            {
                Logger.LogInformation($"No NFO file in {searchDirectory} belongs to resource: {resource.Path}");
                logCollector.LogWarning(EnhancementLogEvent.DataFetched,
                    $"No NFO file here belongs to this {(resource.IsFile ? "file" : "folder")}. It would be named {string.Join(" or ", ownNames.Select(n => $"{n}.nfo"))}");
                return null;
            }

            var contentTypes = new List<string>();
            if (context.Movie != null) contentTypes.Add("Movie");
            if (context.TvShow != null) contentTypes.Add("TvShow");
            if (context.MusicVideo != null) contentTypes.Add("MusicVideo");
            if (context.Album != null) contentTypes.Add("Album");
            if (context.Artist != null) contentTypes.Add("Artist");
            if (context.Episodes?.Any() == true) contentTypes.Add($"Episodes({context.Episodes.Count})");

            Logger.LogInformation($"Successfully parsed NFO file with content: Movie={context.Movie != null}, TvShow={context.TvShow != null}, MusicVideo={context.MusicVideo != null}, Album={context.Album != null}, Artist={context.Artist != null}");
            logCollector.LogInfo(EnhancementLogEvent.DataFetched,
                $"NFO parsed successfully with content types: {string.Join(", ", contentTypes)}",
                new
                {
                    HasMovie = context.Movie != null,
                    HasTvShow = context.TvShow != null,
                    HasMusicVideo = context.MusicVideo != null,
                    HasAlbum = context.Album != null,
                    HasArtist = context.Artist != null,
                    EpisodeCount = context.Episodes?.Count ?? 0
                });

            return context;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Logger.LogError(ex, $"Error building Kodi context for resource: {resource.Path}");
            logCollector.LogError(EnhancementLogEvent.Error,
                $"Error parsing NFO file: {ex.Message}",
                new { ExceptionType = ex.GetType().Name, ex.Message });
            return null;
        }
    }

    /// <summary>
    /// Finds the NFO that describes the resource itself. One that belongs to a neighbouring file, or to a single
    /// episode of a folder, is never borrowed: no metadata is better than that of another work.
    /// </summary>
    private async Task<KodiEnhancerContext?> FindNfo(Resource resource, string[] ownNames, List<string> nfoFiles,
        EnhancementLogCollector logCollector, CancellationToken ct)
    {
        var ownFiles = ownNames
            .SelectMany(n => nfoFiles.Where(f => Path.GetFileNameWithoutExtension(f).Equals(n, StringComparison.OrdinalIgnoreCase)))
            .ToList();
        foreach (var file in ownFiles)
        {
            if (await ReadNfo(file, logCollector, ct) is { } nfo)
            {
                return nfo;
            }
        }

        // Under any other name, an NFO is only certain to mean this resource when it can mean nothing else here.
        if (resource.IsFile && !SidecarFiles.IsOnlyWorkInFolder(resource.Path!))
        {
            return null;
        }

        string? foundFile = null;
        KodiEnhancerContext? found = null;
        foreach (var file in nfoFiles.Except(ownFiles))
        {
            if (await ReadNfo(file, logCollector, ct) is not { } nfo)
            {
                continue;
            }

            if (nfo.Episodes != null || (resource.IsFile && nfo.TvShow != null) ||
                (found != null && !IsSameWork(foundFile!, found, file, nfo)))
            {
                return null;
            }

            foundFile ??= file;
            found ??= nfo;
        }

        return found;
    }

    /// <summary>
    /// Scrapers write one NFO for each part or version of a work, with the same title or a part number in it.
    /// </summary>
    private static bool IsSameWork(string fileA, KodiEnhancerContext a, string fileB, KodiEnhancerContext b)
    {
        return Title(a) is { Length: > 0 } title && title.Equals(Title(b), StringComparison.OrdinalIgnoreCase) ||
               Name(fileA).Equals(Name(fileB), StringComparison.OrdinalIgnoreCase);

        static string Name(string file) =>
            PartNumber().Replace(Path.GetFileNameWithoutExtension(file), string.Empty);

        static string? Title(KodiEnhancerContext nfo) => nfo.Movie?.Title ?? nfo.TvShow?.Title ??
            nfo.MusicVideo?.Title ?? nfo.Album?.Title ?? nfo.Artist?.Name;
    }

    private async Task<KodiEnhancerContext?> ReadNfo(string file, EnhancementLogCollector logCollector,
        CancellationToken ct)
    {
        Logger.LogInformation($"Reading NFO file: {file}");
        logCollector.LogInfo(EnhancementLogEvent.DataFetching,
            $"Reading NFO file: {Path.GetFileName(file)}",
            new { FilePath = file });

        string? error = null;
        try
        {
            if (KodiNfoParser.Parse(await File.ReadAllTextAsync(file, ct)) is { } nfo)
            {
                return nfo;
            }
        }
        catch (Exception ex) when (ex is XmlException or InvalidOperationException)
        {
            error = ex.Message;
        }

        Logger.LogWarning($"Not an NFO file in Kodi's format: {file}. {error}");
        logCollector.LogWarning(EnhancementLogEvent.Error,
            $"Not an NFO file in Kodi's format: {Path.GetFileName(file)}",
            new { FilePath = file, Message = error });
        return null;
    }

    protected override EnhancerId TypedId => EnhancerId.Kodi;

    protected override async Task<List<EnhancementTargetValue<KodiEnhancerTarget>>> ConvertContextByTargets(
        KodiEnhancerContext context, object? options, EnhancementLogCollector logCollector, CancellationToken ct)
    {
        var enhancements = new List<EnhancementTargetValue<KodiEnhancerTarget>>();

        // Process Movie data
        if (context.Movie != null)
        {
            AddEnhancement(enhancements, KodiEnhancerTarget.Title, context.Movie.Title);
            AddEnhancement(enhancements, KodiEnhancerTarget.OriginalTitle, context.Movie.OriginalTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.SortTitle, context.Movie.SortTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.Outline, context.Movie.Outline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Plot, context.Movie.Plot);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tagline, context.Movie.Tagline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Runtime, context.Movie.Runtime);
            AddEnhancement(enhancements, KodiEnhancerTarget.Mpaa, context.Movie.Mpaa);
            AddEnhancement(enhancements, KodiEnhancerTarget.PlayCount, context.Movie.PlayCount);
            AddEnhancement(enhancements, KodiEnhancerTarget.LastPlayed, context.Movie.LastPlayed);
            AddEnhancement(enhancements, KodiEnhancerTarget.Id, context.Movie.Id);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genres, context.Movie.Genres);
            AddEnhancement(enhancements, KodiEnhancerTarget.Countries, context.Movie.Countries);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tags, context.Movie.Tags);
            AddEnhancement(enhancements, KodiEnhancerTarget.VideoAssetTitle, context.Movie.VideoAssetTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.VideoAssetId, context.Movie.VideoAssetId);
            AddEnhancement(enhancements, KodiEnhancerTarget.VideoAssetType, context.Movie.VideoAssetType);
            AddEnhancement(enhancements, KodiEnhancerTarget.HasVideoVersions, context.Movie.HasVideoVersions);
            AddEnhancement(enhancements, KodiEnhancerTarget.HasVideoExtras, context.Movie.HasVideoExtras);
            AddEnhancement(enhancements, KodiEnhancerTarget.IsDefaultVideoVersion, context.Movie.IsDefaultVideoVersion);
            AddEnhancement(enhancements, KodiEnhancerTarget.Credits, context.Movie.Credits);
            AddEnhancement(enhancements, KodiEnhancerTarget.Directors, context.Movie.Directors);
            AddEnhancement(enhancements, KodiEnhancerTarget.Director, context.Movie.Directors?.FirstOrDefault());
            AddEnhancement(enhancements, KodiEnhancerTarget.Premiered, context.Movie.Premiered);
            AddEnhancement(enhancements, KodiEnhancerTarget.Year, context.Movie.Year);
            AddEnhancement(enhancements, KodiEnhancerTarget.Status, context.Movie.Status);
            AddEnhancement(enhancements, KodiEnhancerTarget.Studio, context.Movie.Studio);
            AddEnhancement(enhancements, KodiEnhancerTarget.Trailer, context.Movie.Trailer);
            AddEnhancement(enhancements, KodiEnhancerTarget.Top250, context.Movie.Top250);
            AddEnhancement(enhancements, KodiEnhancerTarget.UserRating, context.Movie.UserRating);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, context.Movie.Thumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.FanartThumbs, context.Movie.FanartThumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.UniqueIds, context.Movie.UniqueIds?.Select(u => u.Value).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Actors, context.Movie.Actors?.Select(a => a.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Ratings, context.Movie.Ratings?.Select(r => r.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Set, context.Movie.Set?.Name);
        }

        // Process TvShow data
        if (context.TvShow != null)
        {
            AddEnhancement(enhancements, KodiEnhancerTarget.Title, context.TvShow.Title);
            AddEnhancement(enhancements, KodiEnhancerTarget.OriginalTitle, context.TvShow.OriginalTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.SortTitle, context.TvShow.SortTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.ShowTitle, context.TvShow.ShowTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.Outline, context.TvShow.Outline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Plot, context.TvShow.Plot);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tagline, context.TvShow.Tagline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Runtime, context.TvShow.Runtime);
            AddEnhancement(enhancements, KodiEnhancerTarget.Mpaa, context.TvShow.Mpaa);
            AddEnhancement(enhancements, KodiEnhancerTarget.PlayCount, context.TvShow.PlayCount);
            AddEnhancement(enhancements, KodiEnhancerTarget.LastPlayed, context.TvShow.LastPlayed);
            AddEnhancement(enhancements, KodiEnhancerTarget.Id, context.TvShow.Id);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genres, context.TvShow.Genres);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genre, context.TvShow.Genres?.FirstOrDefault());
            AddEnhancement(enhancements, KodiEnhancerTarget.Countries, context.TvShow.Countries);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tags, context.TvShow.Tags);
            AddEnhancement(enhancements, KodiEnhancerTarget.Premiered, context.TvShow.Premiered);
            AddEnhancement(enhancements, KodiEnhancerTarget.Year, context.TvShow.Year);
            AddEnhancement(enhancements, KodiEnhancerTarget.Status, context.TvShow.Status);
            AddEnhancement(enhancements, KodiEnhancerTarget.Code, context.TvShow.Code);
            AddEnhancement(enhancements, KodiEnhancerTarget.Aired, context.TvShow.Aired);
            AddEnhancement(enhancements, KodiEnhancerTarget.Studio, context.TvShow.Studio);
            AddEnhancement(enhancements, KodiEnhancerTarget.Trailer, context.TvShow.Trailer);
            AddEnhancement(enhancements, KodiEnhancerTarget.Season, context.TvShow.Season);
            AddEnhancement(enhancements, KodiEnhancerTarget.Episode, context.TvShow.Episode);
            AddEnhancement(enhancements, KodiEnhancerTarget.DisplaySeason, context.TvShow.DisplaySeason);
            AddEnhancement(enhancements, KodiEnhancerTarget.DisplayEpisode, context.TvShow.DisplayEpisode);
            AddEnhancement(enhancements, KodiEnhancerTarget.DateAdded, context.TvShow.DateAdded);
            AddEnhancement(enhancements, KodiEnhancerTarget.Top250, context.TvShow.Top250);
            AddEnhancement(enhancements, KodiEnhancerTarget.UserRating, context.TvShow.UserRating);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, context.TvShow.Thumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.FanartThumbs, context.TvShow.FanartThumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.UniqueIds, context.TvShow.UniqueIds?.Select(u => u.Value).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Actors, context.TvShow.Actors?.Select(a => a.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.NamedSeasons, context.TvShow.NamedSeasons?.Select(ns => ns.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Ratings, context.TvShow.Ratings?.Select(r => r.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Resume, ReadNumber(context.TvShow.Resume?.Position)?.ToString(CultureInfo.InvariantCulture));
        }

        // Process MusicVideo data
        if (context.MusicVideo != null)
        {
            AddEnhancement(enhancements, KodiEnhancerTarget.Title, context.MusicVideo.Title);
            AddEnhancement(enhancements, KodiEnhancerTarget.Album, context.MusicVideo.Album);
            AddEnhancement(enhancements, KodiEnhancerTarget.Artist, context.MusicVideo.Artist);
            AddEnhancement(enhancements, KodiEnhancerTarget.Outline, context.MusicVideo.Outline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Plot, context.MusicVideo.Plot);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tagline, context.MusicVideo.Tagline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Runtime, context.MusicVideo.Runtime);
            AddEnhancement(enhancements, KodiEnhancerTarget.Mpaa, context.MusicVideo.Mpaa);
            AddEnhancement(enhancements, KodiEnhancerTarget.PlayCount, context.MusicVideo.PlayCount);
            AddEnhancement(enhancements, KodiEnhancerTarget.LastPlayed, context.MusicVideo.LastPlayed);
            AddEnhancement(enhancements, KodiEnhancerTarget.Id, context.MusicVideo.Id);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genre, context.MusicVideo.Genre);
            AddEnhancement(enhancements, KodiEnhancerTarget.Year, context.MusicVideo.Year);
            AddEnhancement(enhancements, KodiEnhancerTarget.Status, context.MusicVideo.Status);
            AddEnhancement(enhancements, KodiEnhancerTarget.Code, context.MusicVideo.Code);
            AddEnhancement(enhancements, KodiEnhancerTarget.Aired, context.MusicVideo.Aired);
            AddEnhancement(enhancements, KodiEnhancerTarget.Trailer, context.MusicVideo.Trailer);
            AddEnhancement(enhancements, KodiEnhancerTarget.Top250, context.MusicVideo.Top250);
            AddEnhancement(enhancements, KodiEnhancerTarget.UserRating, context.MusicVideo.UserRating);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, context.MusicVideo.Thumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Directors, context.MusicVideo.Directors);
            AddEnhancement(enhancements, KodiEnhancerTarget.Track, context.MusicVideo.Track);
        }

        // Process Album data
        if (context.Album != null)
        {
            AddEnhancement(enhancements, KodiEnhancerTarget.Album, context.Album.Title);
            AddEnhancement(enhancements, KodiEnhancerTarget.Artist, context.Album.ArtistDesc);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genre, context.Album.Genre);
            AddEnhancement(enhancements, KodiEnhancerTarget.Style, context.Album.Style);
            AddEnhancement(enhancements, KodiEnhancerTarget.Mood, context.Album.Mood);
            AddEnhancement(enhancements, KodiEnhancerTarget.Themes, context.Album.Themes);
            AddEnhancement(enhancements, KodiEnhancerTarget.Compilation, context.Album.Compilation);
            AddEnhancement(enhancements, KodiEnhancerTarget.BoxSet, context.Album.BoxSet);
            AddEnhancement(enhancements, KodiEnhancerTarget.Review, context.Album.Review);
            AddEnhancement(enhancements, KodiEnhancerTarget.Type, context.Album.Type);
            AddEnhancement(enhancements, KodiEnhancerTarget.ReleaseStatus, context.Album.ReleaseStatus);
            AddEnhancement(enhancements, KodiEnhancerTarget.ReleaseDate, context.Album.ReleaseDate);
            AddEnhancement(enhancements, KodiEnhancerTarget.OriginalReleaseDate, context.Album.OriginalReleaseDate);
            AddEnhancement(enhancements, KodiEnhancerTarget.Label, context.Album.Label);
            AddEnhancement(enhancements, KodiEnhancerTarget.Duration, context.Album.Duration);
            AddEnhancement(enhancements, KodiEnhancerTarget.Path, context.Album.Path);
            AddEnhancement(enhancements, KodiEnhancerTarget.Votes, context.Album.Votes);
            AddEnhancement(enhancements, KodiEnhancerTarget.ReleaseType, context.Album.ReleaseType);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, context.Album.Thumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.UserRating, context.Album.UserRating);
            AddEnhancement(enhancements, KodiEnhancerTarget.Rating, context.Album.Rating);
            AddEnhancement(enhancements, KodiEnhancerTarget.AlbumArtistCredits, context.Album.AlbumArtistCredits?.Artist);
        }

        // Process Artist data
        if (context.Artist != null)
        {
            AddEnhancement(enhancements, KodiEnhancerTarget.Artist, context.Artist.Name);
            AddEnhancement(enhancements, KodiEnhancerTarget.SortName, context.Artist.SortName);
            AddEnhancement(enhancements, KodiEnhancerTarget.Type, context.Artist.Type);
            AddEnhancement(enhancements, KodiEnhancerTarget.Gender, context.Artist.Gender);
            AddEnhancement(enhancements, KodiEnhancerTarget.Disambiguation, context.Artist.Disambiguation);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genre, context.Artist.Genre);
            AddEnhancement(enhancements, KodiEnhancerTarget.Styles, context.Artist.Styles);
            AddEnhancement(enhancements, KodiEnhancerTarget.Moods, context.Artist.Moods);
            AddEnhancement(enhancements, KodiEnhancerTarget.YearsActive, context.Artist.YearsActive);
            AddEnhancement(enhancements, KodiEnhancerTarget.Born, context.Artist.Born);
            AddEnhancement(enhancements, KodiEnhancerTarget.Formed, context.Artist.Formed);
            AddEnhancement(enhancements, KodiEnhancerTarget.Biography, context.Artist.Biography);
            AddEnhancement(enhancements, KodiEnhancerTarget.Died, context.Artist.Died);
            AddEnhancement(enhancements, KodiEnhancerTarget.Disbanded, context.Artist.Disbanded);
            AddEnhancement(enhancements, KodiEnhancerTarget.Path, context.Artist.Path);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, context.Artist.Thumbs?.Select(t => t.Url).ToList());
        }

        // Process Episodes data
        if (context.Episodes != null && context.Episodes.Any())
        {
            // A file with several episodes lists them in any order, and is known by its first one.
            var episodes = context.Episodes.OrderBy(e => ReadNumber(e.Episode) ?? decimal.MaxValue).ToList();
            var episodeTitles = episodes.Select(e => e.Title).Where(t => !string.IsNullOrWhiteSpace(t)).ToList();
            AddEnhancement(enhancements, KodiEnhancerTarget.Episodes, episodeTitles);
            AddEnhancement(enhancements, KodiEnhancerTarget.Title, string.Join(" / ", episodeTitles));

            var firstEpisode = episodes.First();
            AddEnhancement(enhancements, KodiEnhancerTarget.Season, firstEpisode.Season);
            AddEnhancement(enhancements, KodiEnhancerTarget.Episode, firstEpisode.Episode);
            AddEnhancement(enhancements, KodiEnhancerTarget.DisplaySeason, firstEpisode.DisplaySeason);
            AddEnhancement(enhancements, KodiEnhancerTarget.DisplayEpisode, firstEpisode.DisplayEpisode);
            AddEnhancement(enhancements, KodiEnhancerTarget.ShowTitle, firstEpisode.ShowTitle);
            AddEnhancement(enhancements, KodiEnhancerTarget.Outline, firstEpisode.Outline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Plot, firstEpisode.Plot);
            AddEnhancement(enhancements, KodiEnhancerTarget.Tagline, firstEpisode.Tagline);
            AddEnhancement(enhancements, KodiEnhancerTarget.Runtime, firstEpisode.Runtime);
            AddEnhancement(enhancements, KodiEnhancerTarget.Mpaa, firstEpisode.Mpaa);
            AddEnhancement(enhancements, KodiEnhancerTarget.PlayCount, firstEpisode.PlayCount);
            AddEnhancement(enhancements, KodiEnhancerTarget.LastPlayed, firstEpisode.LastPlayed);
            AddEnhancement(enhancements, KodiEnhancerTarget.Id, firstEpisode.Id);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genres, firstEpisode.Genres);
            AddEnhancement(enhancements, KodiEnhancerTarget.Genre, firstEpisode.Genres?.FirstOrDefault());
            AddEnhancement(enhancements, KodiEnhancerTarget.Tags, firstEpisode.Tags);
            AddEnhancement(enhancements, KodiEnhancerTarget.Credits, firstEpisode.Credits);
            AddEnhancement(enhancements, KodiEnhancerTarget.Directors, firstEpisode.Directors);
            AddEnhancement(enhancements, KodiEnhancerTarget.Director, firstEpisode.Directors?.FirstOrDefault());
            AddEnhancement(enhancements, KodiEnhancerTarget.Premiered, firstEpisode.Premiered);
            AddEnhancement(enhancements, KodiEnhancerTarget.Year, firstEpisode.Year);
            AddEnhancement(enhancements, KodiEnhancerTarget.Status, firstEpisode.Status);
            AddEnhancement(enhancements, KodiEnhancerTarget.Code, firstEpisode.Code);
            AddEnhancement(enhancements, KodiEnhancerTarget.Aired, firstEpisode.Aired);
            AddEnhancement(enhancements, KodiEnhancerTarget.Studio, firstEpisode.Studio);
            AddEnhancement(enhancements, KodiEnhancerTarget.Trailer, firstEpisode.Trailer);
            AddEnhancement(enhancements, KodiEnhancerTarget.Top250, firstEpisode.Top250);
            AddEnhancement(enhancements, KodiEnhancerTarget.UserRating, firstEpisode.UserRating);
            AddEnhancement(enhancements, KodiEnhancerTarget.Thumbs, firstEpisode.Thumbs?.Select(t => t.Url).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.UniqueIds, firstEpisode.UniqueIds?.Select(u => u.Value).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Actors, firstEpisode.Actors?.Select(a => a.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Ratings, firstEpisode.Ratings?.Select(r => r.Name).ToList());
            AddEnhancement(enhancements, KodiEnhancerTarget.Resume, ReadNumber(firstEpisode.Resume?.Position)?.ToString(CultureInfo.InvariantCulture));
            AddEnhancement(enhancements, KodiEnhancerTarget.DateAdded, firstEpisode.DateAdded);
        }

        return enhancements;
    }

    private static void AddEnhancement(List<EnhancementTargetValue<KodiEnhancerTarget>> enhancements,
        KodiEnhancerTarget target, string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return;

        // Everything in an NFO is text, so one odd number costs that value and not the whole file.
        IStandardValueBuilder valueBuilder = target.GetAttribute<EnhancerTargetAttribute>()!.ValueType switch
        {
            StandardValueType.Decimal => new DecimalValueBuilder(ReadNumber(value) is { } number && IsSet(number) ? number : null),
            StandardValueType.Boolean => new BooleanValueBuilder(bool.TryParse(value, out var b) ? b : null),
            _ => new StringValueBuilder(value.Trim())
        };

        if (valueBuilder.Value != null)
        {
            enhancements.Add(new EnhancementTargetValue<KodiEnhancerTarget>(target, null, valueBuilder));
        }

        // Kodi writes -1 for a number it does not have, and 0 for an item nobody rated.
        bool IsSet(decimal number) => target == KodiEnhancerTarget.UserRating ? number > 0 : number >= 0;
    }

    private static void AddEnhancement(List<EnhancementTargetValue<KodiEnhancerTarget>> enhancements,
        KodiEnhancerTarget target, IEnumerable<string?>? values)
    {
        var list = values?.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v!.Trim()).Distinct().ToList();
        if (list?.Count > 0)
        {
            enhancements.Add(new EnhancementTargetValue<KodiEnhancerTarget>(target, null, new ListStringValueBuilder(list)));
        }
    }

    /// <summary>
    /// Dividing drops trailing zeros: Kodi writes 7 as 7.000000, which would be stored and found as another value.
    /// </summary>
    private static decimal? ReadNumber(string? text) =>
        decimal.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number)
            ? number / 1.0000000000000000000000000000m
            : null;
}
