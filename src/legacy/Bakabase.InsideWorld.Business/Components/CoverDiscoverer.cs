using System.IO;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Cover;
using Bakabase.Abstractions.Extensions;
using Bakabase.InsideWorld.Business.Components.Dependency.Exceptions;
using Bakabase.InsideWorld.Business.Components.Dependency.Implementations.FfMpeg;
using Bakabase.InsideWorld.Models.Constants;
using Bootstrap.Extensions;
using Microsoft.Extensions.Logging;
using SharpCompress.Archives.SevenZip;
using SharpCompress.Readers;
using StackExchange.Profiling;
using ImageHelpers = Bakabase.Abstractions.Helpers.ImageHelpers;

namespace Bakabase.InsideWorld.Business.Components;

public class CoverDiscoverer(ILoggerFactory loggerFactory, FfMpegService ffMpegService) : ICoverDiscoverer
{
    private readonly ILogger<CoverDiscoverer> _logger = loggerFactory.CreateLogger<CoverDiscoverer>();
    private static readonly SemaphoreSlim FindCoverInVideoSm = new SemaphoreSlim(2, 2);

    public async Task<CoverDiscoveryResult?> Discover(string path, CoverSelectOrder order, bool useIconAsFallback,
        CancellationToken ct)
    {
        using (MiniProfiler.Current.Step("CoverDiscoverer.Discover.Inner"))
        {
            var imageExtensions = InternalOptions.ImageExtensions;

            using (MiniProfiler.Current.Step("CheckPathExists"))
            {
                if (!File.Exists(path) && !Directory.Exists(path))
                {
                    return null;
                }
            }

            FileInfo[] files;
            using (MiniProfiler.Current.Step("EnumerateFiles"))
            {
                ct.ThrowIfCancellationRequested();

                var attr = File.GetAttributes(path);
                if (attr.HasFlag(FileAttributes.Directory))
                {
                    // Enumerate lazily and check per entry rather than calling GetFiles: a
                    // recursive walk of a large resource folder is the longest uninterruptible
                    // stretch on this path, and a stop request — the app exiting included — used
                    // to have to wait the whole of it out before anything could observe it.
                    var found = new List<FileInfo>();
                    foreach (var file in new DirectoryInfo(path)
                                 .EnumerateFiles("*.*", SearchOption.AllDirectories))
                    {
                        ct.ThrowIfCancellationRequested();
                        found.Add(file);
                    }

                    files = found.ToArray();
                }
                else
                {
                    files = [new FileInfo(path)];
                }
            }

            using (MiniProfiler.Current.Step($"SortFiles ({files.Length} files)"))
            {
                switch (order)
                {
                    case CoverSelectOrder.FileModifyDtDescending:
                        files = files.OrderByDescending(a => a.LastWriteTime).ToArray();
                        break;
                    case CoverSelectOrder.FilenameAscending:
                        files = files.OrderByNatural(a => a.FullName.StandardizePath()).ToArray();
                        break;
                }
            }

            // Find cover.{ext}
            using (MiniProfiler.Current.Step("FindCoverImage"))
            {
                var coverImg = files.FirstOrDefault(t =>
                    imageExtensions.Any(e => t.Name.Equals($"cover{e}", StringComparison.OrdinalIgnoreCase)));
                if (coverImg != null)
                {
                    return new CoverDiscoveryResult(false, _buildCoverPath(coverImg.FullName),
                        Path.GetExtension(coverImg.FullName));
                }
            }

            // Find first image
            using (MiniProfiler.Current.Step("FindFirstImage"))
            {
                var firstImage = files.FirstOrDefault(a => imageExtensions.Contains(a.Extension));
                if (firstImage != null)
                {
                    return new CoverDiscoveryResult(false, _buildCoverPath(firstImage.FullName),
                        Path.GetExtension(firstImage.FullName));
                }
            }

            // additional sources
            foreach (var @as in SpecificEnumUtils<AdditionalCoverDiscoveringSource>.Values)
            {
                switch (@as)
                {
                    case AdditionalCoverDiscoveringSource.Video:
                    {
                        using (MiniProfiler.Current.Step("VideoSource"))
                        {
                            FileInfo? firstVideoFile;
                            using (MiniProfiler.Current.Step("FindFirstVideoFile"))
                            {
                                firstVideoFile = files.FirstOrDefault(t =>
                                    InternalOptions.VideoExtensions.Contains(Path.GetExtension(t.Name)) && t.Length > 0);
                            }

                            if (firstVideoFile == null)
                            {
                                break;
                            }

                            using (MiniProfiler.Current.Step("WaitSemaphore"))
                            {
                                await FindCoverInVideoSm.WaitAsync(ct);
                            }

                            using var timeoutCts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                            try
                            {
                                using var mixedCt = CancellationTokenSource.CreateLinkedTokenSource(timeoutCts.Token, ct);

                                double durationSeconds;
                                using (MiniProfiler.Current.Step("FfMpeg.GetDuration"))
                                {
                                    durationSeconds = await ffMpegService.GetDuration(firstVideoFile.FullName, mixedCt.Token);
                                }

                                var duration = TimeSpan.FromSeconds(durationSeconds);
                                var screenshotTime = duration * 0.2;

                                MemoryStream ms;
                                using (MiniProfiler.Current.Step("FfMpeg.CaptureFrame"))
                                {
                                    ms = await ffMpegService.CaptureFrame(firstVideoFile.FullName, screenshotTime, mixedCt.Token);
                                }

                                const string ext = ".jpg";
                                return new CoverDiscoveryResult(true,
                                    _buildCoverPath(firstVideoFile.FullName,
                                        $"{screenshotTime.ToString("g").Replace(':', '.')}{ext}"), ext, ms.ToArray());
                            }
                            catch (OperationCanceledException tce)
                            {
                                if (timeoutCts.Token.IsCancellationRequested)
                                {
                                    _logger.LogWarning(
                                        $"Timeout occurred during capture a frame from video file {firstVideoFile.FullName}.");
                                }
                                else
                                {
                                    _logger.LogError(tce, "An error occurred during capture a frame from video file");
                                }
                            }
                            catch (DependencyNotInstalledException)
                            {
                                // Video covers are optional until ffmpeg is installed.
                            }
                            catch (Exception e)
                            {
                                // The candidate file is selected by extension only — common false
                                // positives are TypeScript .d.ts (matching the .ts video extension)
                                // and otherwise-corrupt videos. Both are user-data conditions, not
                                // application errors: log as Warning so they don't drown the real
                                // signal in Sentry.
                                _logger.LogWarning(e,
                                    "Skipping cover candidate {File}: ffmpeg/ffprobe could not read it as a video",
                                    firstVideoFile.FullName);
                            }
                            finally
                            {
                                FindCoverInVideoSm.Release();
                            }
                        }

                        break;
                    }
                    case AdditionalCoverDiscoveringSource.CompressedFile:
                    {
                        using (MiniProfiler.Current.Step("CompressedFileSource"))
                        {
                            // todo: catch exception
                            const int maxTryTimes = 1;
                            var tryTimes = 0;
                            for (var i = 0; i < files.Length && tryTimes < maxTryTimes; i++)
                            {
                                var file = files[i];
                                if (file.Length > 0)
                                {
                                    if (InternalOptions.CompressedFileExtensions.Contains(file.Extension))
                                    {
                                        try
                                        {
                                            MemoryStream? imageStream = null;
                                            string? key = null;

                                            if (InternalOptions.SevenZipCompressedFileExtension.Equals(file.Extension,
                                                    StringComparison.OrdinalIgnoreCase))
                                            {
                                                using (MiniProfiler.Current.Step("Open7zArchive"))
                                                {
                                                    var archive = SevenZipArchive.Open(file.FullName);
                                                    var imageFile = archive.Entries
                                                        .OrderBy(t => t.Key, StringComparer.OrdinalIgnoreCase)
                                                        .FirstOrDefault(a =>
                                                            imageExtensions.Contains(Path.GetExtension(a.Key)));
                                                    if (imageFile != null)
                                                    {
                                                        key = imageFile.Key;
                                                        using (MiniProfiler.Current.Step("Extract7zEntry"))
                                                        {
                                                            await using var s = imageFile.OpenEntryStream();
                                                            await s.CopyToAsync(imageStream = new MemoryStream(), ct);
                                                            imageStream.Seek(0, SeekOrigin.Begin);
                                                        }
                                                    }
                                                }
                                            }
                                            else
                                            {
                                                string firstFileKey = null;
                                                using (MiniProfiler.Current.Step("ScanArchiveEntries"))
                                                {
                                                    await using (Stream stream = file.OpenRead())
                                                    {
                                                        // reader.MoveToNextEntry will be broken after reader.OpenEntryStream being called,
                                                        // so we do not store entry stream there.
                                                        using (var reader = ReaderFactory.Open(stream))
                                                        {
                                                            while (reader.MoveToNextEntry())
                                                            {
                                                                if (imageExtensions.Contains(
                                                                        Path.GetExtension(reader.Entry.Key)))
                                                                {
                                                                    if (firstFileKey == null ||
                                                                        string.Compare(reader.Entry.Key, firstFileKey,
                                                                            StringComparison.OrdinalIgnoreCase) < 0)
                                                                    {
                                                                        firstFileKey = reader.Entry.Key;
                                                                    }
                                                                }
                                                            }
                                                        }
                                                    }
                                                }

                                                if (firstFileKey != null)
                                                {
                                                    key = firstFileKey;
                                                    using (MiniProfiler.Current.Step("ExtractArchiveEntry"))
                                                    {
                                                        await using Stream stream = file.OpenRead();
                                                        using var reader = ReaderFactory.Open(stream);
                                                        while (reader.MoveToNextEntry())
                                                        {
                                                            if (reader.Entry.Key == firstFileKey)
                                                            {
                                                                await using var entryStream = reader.OpenEntryStream();
                                                                await entryStream.CopyToAsync(
                                                                    imageStream = new MemoryStream(), ct);
                                                                imageStream.Seek(0, SeekOrigin.Begin);
                                                                break;
                                                            }
                                                        }
                                                    }
                                                }
                                            }

                                            if (imageStream != null)
                                            {
                                                return new CoverDiscoveryResult(true, _buildCoverPath(file.FullName, key),
                                                    Path.GetExtension(key)!, imageStream.ToArray());
                                            }
                                        }
                                        catch (Exception e)
                                        {
                                            _logger.LogWarning(e,
                                                $"An error occurred during discovering covers from compressed files: {e.Message}.");
                                        }
                                        finally
                                        {
                                            tryTimes++;
                                        }
                                    }
                                }
                            }
                        }

                        break;
                    }
                    default:
                        throw new ArgumentOutOfRangeException();
                }
            }

            if (useIconAsFallback)
            {
                using (MiniProfiler.Current.Step("ExtractIconAsFallback"))
                {
                    var iconData = ImageHelpers.ExtractIconAsPng(path);
                    if (iconData != null)
                    {
                        const string ext = ".png";
                        return new CoverDiscoveryResult(true, _buildCoverPath(path, $"icon{ext}"), "", iconData);
                    }
                }
            }

            return null;
        }
    }

    private static string _buildCoverPath(string filePath, string? innerPath = null)
    {
        filePath = filePath.StandardizePath()!;
        const char separator = '>';
        return string.IsNullOrEmpty(innerPath) ? filePath : $"{filePath}{separator}{innerPath}";
    }
}
