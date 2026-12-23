using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Business.Extensions;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.Service.Models.View;
using Microsoft.Extensions.Logging;

namespace Bakabase.Service.Components.Playback;

/// <summary>
/// Builds a server-authoritative, naturally sorted, pre-classified media manifest for a resource,
/// including nested archive chapters and sidecar subtitle matching.
/// </summary>
public sealed class ResourceMediaManifestService(
    IResourceService resourceService,
    CompressedFileService compressedFileService,
    IUserStoragePolicy storagePolicy,
    ILogger<ResourceMediaManifestService> logger)
{
    private static readonly ImmutableHashSet<string> SubtitleExtensions =
        ImmutableHashSet.Create(StringComparer.OrdinalIgnoreCase, ".srt", ".ass", ".ssa", ".vtt");

    private static readonly ImmutableHashSet<string> ComicArchiveExtensions =
        ImmutableHashSet.Create(StringComparer.OrdinalIgnoreCase, ".cbz", ".cbr", ".cb7");

    private const int MaxExpandedArchives = 40;

    public static bool IsArchivePath(string path)
    {
        var ext = Path.GetExtension(path);
        return InternalOptions.CompressedFileExtensions.Contains(ext) || ComicArchiveExtensions.Contains(ext);
    }

    public async Task<ResourceMediaManifestViewModel?> BuildAsync(int resourceId, CancellationToken ct)
    {
        var resource = await resourceService.Get(resourceId, ResourceAdditionalItem.None);
        if (resource == null)
        {
            return null;
        }

        var manifest = new ResourceMediaManifestViewModel
        {
            ResourceId = resourceId,
            HasLocalPath = resource.HasLocalPath
        };

        var curatedItems = new List<PlayableItem>();
        try
        {
            curatedItems = await resourceService.DiscoverPlayableItems(resourceId, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogDebug(ex, "Playable item discovery failed while building media manifest for resource {ResourceId}", resourceId);
        }

        if (!resource.HasLocalPath || string.IsNullOrWhiteSpace(resource.Path))
        {
            PopulateFromCuratedOnly(manifest, curatedItems);
            return manifest;
        }

        var rootPath = resource.Path!;
        if (!storagePolicy.IsPathAllowed(rootPath))
        {
            return manifest;
        }

        var isFile = File.Exists(rootPath);
        var isDir = !isFile && Directory.Exists(rootPath);
        if (!isFile && !isDir)
        {
            PopulateFromCuratedOnly(manifest, curatedItems);
            return manifest;
        }

        var plainFiles = isFile
            ? new List<string> { rootPath.StandardizePath()! }
            : EnumerateAllowedFiles(rootPath, ct);

        var looseImages = new List<ResourceMediaItemViewModel>();
        var discoveredVideos = new List<ResourceMediaItemViewModel>();
        var discoveredAudios = new List<ResourceMediaItemViewModel>();
        var subtitleFiles = new List<string>();
        var archivePaths = new List<string>();

        foreach (var file in plainFiles)
        {
            ct.ThrowIfCancellationRequested();
            if (IsArchivePath(file))
            {
                archivePaths.Add(file);
                continue;
            }

            var ext = Path.GetExtension(file);
            if (SubtitleExtensions.Contains(ext))
            {
                subtitleFiles.Add(file);
                continue;
            }

            var mediaType = file.InferMediaType();
            var item = CreateItem(file, mediaType, DataOrigin.FileSystem, isArchiveEntry: false, TryGetFileLength(file));
            switch (mediaType)
            {
                case MediaType.Image:
                    looseImages.Add(item);
                    break;
                case MediaType.Video:
                    discoveredVideos.Add(item);
                    break;
                case MediaType.Audio:
                    discoveredAudios.Add(item);
                    break;
                case MediaType.Text:
                    manifest.Texts.Add(item);
                    break;
                default:
                    manifest.Others.Add(item);
                    break;
            }
        }

        if (looseImages.Count > 0)
        {
            manifest.ImageChapters.Add(new ResourceMediaChapterViewModel
            {
                Title = Path.GetFileName(rootPath.TrimEnd('/', '\\')) is { Length: > 0 } name ? name : "Images",
                ArchivePath = null,
                Pages = looseImages
            });
        }

        foreach (var archive in archivePaths.Take(MaxExpandedArchives))
        {
            ct.ThrowIfCancellationRequested();
            await ExpandArchiveAsync(archive, manifest, discoveredVideos, discoveredAudios, ct);
        }

        // Curated playable items take precedence for video/audio when present and filesystem-backed.
        var curatedVideos = new List<ResourceMediaItemViewModel>();
        var curatedAudios = new List<ResourceMediaItemViewModel>();
        foreach (var curated in curatedItems)
        {
            if (curated.Origin is not (DataOrigin.FileSystem or DataOrigin.Manual) || string.IsNullOrWhiteSpace(curated.Key))
            {
                continue;
            }

            var key = curated.Key.StandardizePath()!;
            var isArchiveEntry = key.Contains(InternalOptions.CompressedFileRootSeparator);
            var mt = key.InferMediaType();
            if (mt == MediaType.Video)
            {
                curatedVideos.Add(CreateItem(key, mt, curated.Origin, isArchiveEntry,
                    isArchiveEntry ? null : TryGetFileLength(key), curated.DisplayName));
            }
            else if (mt == MediaType.Audio)
            {
                curatedAudios.Add(CreateItem(key, mt, curated.Origin, isArchiveEntry,
                    isArchiveEntry ? null : TryGetFileLength(key), curated.DisplayName));
            }
        }

        manifest.Videos = curatedVideos.Count > 0 ? curatedVideos : discoveredVideos;
        manifest.Audios = curatedAudios.Count > 0 ? curatedAudios : discoveredAudios;

        AttachSidecarSubtitles(manifest.Videos, subtitleFiles);
        return manifest;
    }

    private List<string> EnumerateAllowedFiles(string rootPath, CancellationToken ct)
    {
        var files = new List<string>();
        var stack = new Stack<DirectoryInfo>();
        stack.Push(new DirectoryInfo(rootPath));
        var visited = new HashSet<string>(StringComparer.Ordinal);
        while (stack.TryPop(out var dir))
        {
            ct.ThrowIfCancellationRequested();
            var resolved = dir.ResolveLinkTarget(true)?.FullName ?? dir.FullName;
            if (!visited.Add(resolved)) continue;
            try
            {
                foreach (var entry in dir.EnumerateFileSystemInfos())
                {
                    ct.ThrowIfCancellationRequested();
                    if (!storagePolicy.IsPathAllowed(entry.FullName)) continue;
                    if (entry is DirectoryInfo sub)
                    {
                        if ((sub.Attributes & FileAttributes.ReparsePoint) == 0)
                        {
                            stack.Push(sub);
                        }
                    }
                    else if (entry is FileInfo fi)
                    {
                        files.Add(fi.FullName.StandardizePath()!);
                    }
                }
            }
            catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
            {
                logger.LogDebug(ex, "Skipped unreadable directory while enumerating manifest for {Path}", dir.FullName);
            }
        }

        return files.OrderByNatural().ToList();
    }

    private async Task ExpandArchiveAsync(
        string archivePath,
        ResourceMediaManifestViewModel manifest,
        List<ResourceMediaItemViewModel> videos,
        List<ResourceMediaItemViewModel> audios,
        CancellationToken ct)
    {
        try
        {
            var entriesRsp = await compressedFileService.GetCompressFileEntries(archivePath, ct);
            var entries = (entriesRsp.Data ?? [])
                .Where(e => !string.IsNullOrWhiteSpace(e.Path))
                .OrderBy(e => e.Path, NaturalStringComparer.Instance)
                .ToList();

            var chapterPages = new List<ResourceMediaItemViewModel>();
            foreach (var entry in entries)
            {
                var fullKey = $"{archivePath}{InternalOptions.CompressedFileRootSeparator}{entry.Path}";
                var mt = entry.Path.InferMediaType();
                var item = CreateItem(fullKey, mt, DataOrigin.FileSystem, isArchiveEntry: true,
                    entry.Size > 0 ? entry.Size : null, Path.GetFileName(entry.Path));
                switch (mt)
                {
                    case MediaType.Image:
                        chapterPages.Add(item);
                        break;
                    case MediaType.Video:
                        videos.Add(item);
                        break;
                    case MediaType.Audio:
                        audios.Add(item);
                        break;
                }
            }

            if (chapterPages.Count > 0)
            {
                manifest.ImageChapters.Add(new ResourceMediaChapterViewModel
                {
                    Title = Path.GetFileName(archivePath),
                    ArchivePath = archivePath,
                    Pages = chapterPages
                });
            }
            else if (entries.Count == 0)
            {
                manifest.Others.Add(CreateItem(archivePath, MediaType.Unknown, DataOrigin.FileSystem,
                    isArchiveEntry: false, TryGetFileLength(archivePath)));
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogDebug(ex, "Could not expand archive {ArchivePath} for media manifest", archivePath);
            manifest.Others.Add(CreateItem(archivePath, MediaType.Unknown, DataOrigin.FileSystem,
                isArchiveEntry: false, TryGetFileLength(archivePath)));
        }
    }

    private static void PopulateFromCuratedOnly(ResourceMediaManifestViewModel manifest, List<PlayableItem> curatedItems)
    {
        var images = new List<ResourceMediaItemViewModel>();
        foreach (var curated in curatedItems)
        {
            if (string.IsNullOrWhiteSpace(curated.Key)) continue;
            var key = curated.Key.StandardizePath() ?? curated.Key;
            var isArchive = key.Contains(InternalOptions.CompressedFileRootSeparator);
            var mt = key.InferMediaType();
            var item = CreateItem(key, mt, curated.Origin, isArchive, null, curated.DisplayName);
            switch (mt)
            {
                case MediaType.Image:
                    images.Add(item);
                    break;
                case MediaType.Video:
                    manifest.Videos.Add(item);
                    break;
                case MediaType.Audio:
                    manifest.Audios.Add(item);
                    break;
                case MediaType.Text:
                    manifest.Texts.Add(item);
                    break;
                default:
                    manifest.Others.Add(item);
                    break;
            }
        }

        if (images.Count > 0)
        {
            manifest.ImageChapters.Add(new ResourceMediaChapterViewModel
            {
                Title = "Images",
                Pages = images
            });
        }
    }

    private static void AttachSidecarSubtitles(List<ResourceMediaItemViewModel> videos, List<string> subtitleFiles)
    {
        if (videos.Count == 0 || subtitleFiles.Count == 0) return;

        var subsByDir = subtitleFiles
            .GroupBy(s => Path.GetDirectoryName(s) ?? string.Empty, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);

        foreach (var video in videos)
        {
            if (video.IsArchiveEntry) continue;
            var dir = Path.GetDirectoryName(video.Key) ?? string.Empty;
            var videoStem = Path.GetFileNameWithoutExtension(video.Key);

            var candidates = new List<string>();
            if (subsByDir.TryGetValue(dir, out var sameDir))
            {
                candidates.AddRange(sameDir);
            }

            // Prefer stem-prefix matches (e.g. ep01.mkv <-> ep01.zh.srt); fall back to all subs in the same folder
            // when there is a single video in that directory.
            var stemMatches = candidates
                .Where(s =>
                {
                    var subStem = Path.GetFileNameWithoutExtension(s);
                    return subStem.Equals(videoStem, StringComparison.OrdinalIgnoreCase) ||
                           subStem.StartsWith(videoStem + ".", StringComparison.OrdinalIgnoreCase) ||
                           subStem.StartsWith(videoStem + "_", StringComparison.OrdinalIgnoreCase) ||
                           subStem.StartsWith(videoStem + "-", StringComparison.OrdinalIgnoreCase);
                })
                .ToList();

            var sameDirVideoCount = videos.Count(v => !v.IsArchiveEntry &&
                string.Equals(Path.GetDirectoryName(v.Key) ?? string.Empty, dir, StringComparison.OrdinalIgnoreCase));

            var chosen = stemMatches.Count > 0
                ? stemMatches
                : (sameDirVideoCount == 1 ? candidates : []);

            video.Subtitles = chosen
                .Select(s => new ResourceSubtitleViewModel
                {
                    Key = s,
                    DisplayName = Path.GetFileName(s),
                    LanguageHint = InferSubtitleLanguageHint(Path.GetFileNameWithoutExtension(s), videoStem),
                    Delivery = "raw"
                })
                .ToList();
        }
    }

    private static string? InferSubtitleLanguageHint(string subStem, string videoStem)
    {
        if (subStem.Length > videoStem.Length &&
            subStem.StartsWith(videoStem, StringComparison.OrdinalIgnoreCase))
        {
            var suffix = subStem[videoStem.Length..].TrimStart('.', '_', '-', ' ');
            if (!string.IsNullOrWhiteSpace(suffix))
            {
                return suffix;
            }
        }

        var parts = subStem.Split(['.', '_', '-'], StringSplitOptions.RemoveEmptyEntries);
        return parts.Length > 1 ? parts[^1] : null;
    }

    private static ResourceMediaItemViewModel CreateItem(
        string key,
        MediaType mediaType,
        DataOrigin origin,
        bool isArchiveEntry,
        long? sizeBytes,
        string? displayName = null)
    {
        var name = !string.IsNullOrWhiteSpace(displayName)
            ? displayName.Trim()
            : Path.GetFileName(isArchiveEntry
                ? key[(key.LastIndexOf(InternalOptions.CompressedFileRootSeparator) + 1)..]
                : key);

        return new ResourceMediaItemViewModel
        {
            Key = key,
            DisplayName = string.IsNullOrWhiteSpace(name) ? key : name,
            MediaType = mediaType,
            Origin = origin,
            IsArchiveEntry = isArchiveEntry,
            Seekable = !isArchiveEntry,
            Delivery = isArchiveEntry ? "play" : "raw",
            SizeBytes = sizeBytes
        };
    }

    private static long? TryGetFileLength(string path)
    {
        try
        {
            var info = new FileInfo(path);
            return info.Exists ? info.Length : null;
        }
        catch
        {
            return null;
        }
    }
}

internal sealed class NaturalStringComparer : IComparer<string>
{
    public static readonly NaturalStringComparer Instance = new();

    public int Compare(string? x, string? y)
    {
        if (ReferenceEquals(x, y)) return 0;
        if (x == null) return -1;
        if (y == null) return 1;

        var ix = 0;
        var iy = 0;
        while (ix < x.Length && iy < y.Length)
        {
            if (char.IsDigit(x[ix]) && char.IsDigit(y[iy]))
            {
                var startX = ix;
                while (ix < x.Length && char.IsDigit(x[ix])) ix++;
                var startY = iy;
                while (iy < y.Length && char.IsDigit(y[iy])) iy++;

                var spanX = x.AsSpan(startX, ix - startX).TrimStart('0');
                var spanY = y.AsSpan(startY, iy - startY).TrimStart('0');
                if (spanX.Length != spanY.Length)
                    return spanX.Length.CompareTo(spanY.Length);
                var cmp = spanX.CompareTo(spanY, StringComparison.Ordinal);
                if (cmp != 0) return cmp;
            }
            else
            {
                var cx = char.ToLowerInvariant(x[ix++]);
                var cy = char.ToLowerInvariant(y[iy++]);
                if (cx != cy) return cx.CompareTo(cy);
            }
        }

        return x.Length.CompareTo(y.Length);
    }
}
