using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Helpers;
using Bakabase.Abstractions.Services;
using Bakabase.Infrastructures.Components.App;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.InsideWorld.Business.Components.Compression;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.Modules.ThirdParty.Abstractions.Http.Cookie;
using Bakabase.Modules.ThirdParty.Helpers;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Net.Http.Headers;
using MimeKit;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.Formats.Png;
using SixLabors.ImageSharp.Formats.Webp;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;
using Bakabase.Service.Components.RemoteAccess;
using Swashbuckle.AspNetCore.Annotations;
using Image = SixLabors.ImageSharp.Image;
using Bakabase.Modules.RemoteAccess.Abstractions.Components;

namespace Bakabase.Service.Controllers
{
    [Route("~/tool")]
    public class ToolController(IResourceService resourceService, CompressedFileService compressedFileService) : Controller
    {
        [RunsOnUserMachine(Reason = "Opening a file or folder happens on the machine you are sitting at.")]
        [HttpGet("open")]
        [SwaggerOperation(OperationId = "OpenFileOrDirectory")]
        public BaseResponse Open(string path, bool openInDirectory)
        {
            if (OperatingSystem.IsLinux() && openInDirectory) LinuxFileManager.RevealInParentDirectory(path);
            else if (openInDirectory || !WindowsWebpViewer.TryOpen(path)) OsShell.Open(path, openInDirectory);
            return BaseResponseBuilder.Ok;
        }

        [RunsOnUserMachine(Reason = "The sign-in window has to open on the machine you are sitting at.")]
        [HttpPost("cookie-capture")]
        [SwaggerOperation(OperationId = "CaptureCookie")]
        public async Task<SingletonResponse<CookieCaptureResult>> CaptureCookie(
            CookieValidatorTarget target,
            [FromServices] CookieCaptureOrchestrator orchestrator,
            [FromServices] IEnumerable<ICookieCaptureFlow> captureFlows,
            [FromServices] IBakabaseLocalizer localizer,
            [FromServices] Bakabase.Modules.PluginHost.Abstractions.Services.IPluginHostService? pluginHost = null)
        {
            var flow = captureFlows.FirstOrDefault(f => f.Target == target &&
                Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog.IsEnabled(f.GetType().Assembly, pluginHost));
            if (flow == null)
            {
                return SingletonResponseBuilder<CookieCaptureResult>.Build(ResponseCode.NotFound,
                    $"Cookie capture is not supported for target: {target}");
            }

            var captured = await orchestrator.CaptureAsync(flow);

            if (captured == null)
            {
                // Success + no data avoids HTTP 400 / global error toast; message explains cancel or unsupported environment.
                return new SingletonResponse<CookieCaptureResult>(null)
                {
                    Code = (int)ResponseCode.Success,
                    Message = localizer["CookieCapture_Cancelled"],
                };
            }


            return new SingletonResponse<CookieCaptureResult>(captured);
        }

        [HttpGet("tls-presets")]
        [SwaggerOperation(OperationId = "GetTlsPresets")]
        public TlsPresetInfo[] GetTlsPresets()
        {
            return TlsPresetHelper.AvailablePresets;
        }

        [HttpGet("cookie-validation")]
        [SwaggerOperation(OperationId = "ValidateCookie")]
        public async Task<BaseResponse> ValidateCookie(CookieValidatorTarget target, string cookie,
            string? userAgent, string? tlsPreset,
            [FromServices] IEnumerable<ICookieValidator> validators,
            [FromServices] Bakabase.Modules.PluginHost.Abstractions.Services.IProviderSlotRegistry? slotRegistry = null,
            [FromServices] Bakabase.Modules.PluginHost.Abstractions.Services.IPluginHostService? pluginHost = null)
        {
            var list = validators.ToList();

            var candidates = list.Where(t => t.Target == target &&
                Bakabase.Modules.PluginHost.Loading.PackageIntegrationCatalog.IsEnabled(t.GetType().Assembly, pluginHost)).ToList();
            if (candidates.Count > 1)
            {
                return BaseResponseBuilder.Build(ResponseCode.SystemError,
                    $"More than 1 validators are found for target: {target}. Validators: {string.Join(',', candidates.Select(t => t.GetType().Name))}");
            }

            if (candidates.Any())
            {
                return await candidates[0].Validate(cookie, userAgent, tlsPreset);
            }

            if (slotRegistry != null && pluginHost != null)
            {
                var slot = slotRegistry.ResolveBySlotId(Bakabase.Plugin.Abstractions.Slots.ProviderSlotKind.ThirdParty, (int)target);
                var loaded = string.IsNullOrEmpty(slot.PluginId) ? null : pluginHost.TryGetLoadedPlugin(slot.PluginId);
                if (loaded is { State: Bakabase.Modules.PluginHost.Abstractions.Models.PluginLoadState.Loaded, AuthHttp: not null })
                {
                    var res = await loaded.AuthHttp.ValidateCookieAsync(cookie, HttpContext.RequestAborted);
                    return res.IsValid
                        ? new SingletonResponse<string?>(res.AccountName)
                        : BaseResponseBuilder.BuildBadRequest(res.ErrorMessage ?? "Cookie validation failed.");
                }
            }

            return BaseResponseBuilder.Build(ResponseCode.SystemError,
                $"No validator is found for target: {target}. Existed validators are: {string.Join(',', list.Select(t => t.Target.ToString()))}");
        }

        [HttpGet("thumbnail")]
        [SwaggerOperation(OperationId = "GetThumbnail")]
        // A generated cover is replaced at the same path. Keep browser copies, but
        // validate them against the source file instead of serving them for 30 minutes.
        // This also prevents middleware from serving a response before authorization.
        [ResponseCache(Location = ResponseCacheLocation.None)]
        [RemoteAccessible(PathParameters = [nameof(path)])]
        public async Task<IActionResult> GetThumbnail(string path, int? w, int? h)
        {
            // Check if path contains compressed file separator (e.g., "archive.zip!folder/image.jpg")
            string? compressedFilePath = null;
            string? entryPath = null;

            if (path.Contains(InternalOptions.CompressedFileRootSeparator))
            {
                // Find the compressed file extension followed by the separator
                foreach (var compressedExt in InternalOptions.CompressedFileExtensions.Append(".cbz"))
                {
                    var pattern = $"{compressedExt}{InternalOptions.CompressedFileRootSeparator}";
                    var idx = path.IndexOf(pattern, StringComparison.OrdinalIgnoreCase);
                    if (idx > 0)
                    {
                        var separatorPos = idx + compressedExt.Length;
                        compressedFilePath = path[..separatorPos];
                        entryPath = path[(separatorPos + 1)..]; // +1 to skip '!'
                        break;
                    }
                }
            }

            // Handle compressed file entry
            if (compressedFilePath != null && entryPath != null)
            {
                return await GetThumbnailFromCompressedFile(compressedFilePath, entryPath, w, h);
            }

            // Regular file handling
            var isFile = System.IO.File.Exists(path);
            if (isFile)
            {
                var ext = Path.GetExtension(path);
                if (InternalOptions.ImageExtensions.Contains(ext))
                {
                    var fileInfo = new FileInfo(path);
                    if (ThumbnailNotModified(fileInfo, w, h)) return StatusCode(StatusCodes.Status304NotModified);
                    var contentType = GetThumbnailContentType(ext);

                    // No size asked for, or a format we never re-encode: hand back the
                    // bytes on disk untouched.
                    if ((!w.HasValue && !h.HasValue) || !ResizableImageExtensions.Contains(ext))
                    {
                        return File(OpenAsyncReadStream(path), contentType);
                    }

                    var cacheKey = BuildThumbnailCacheKey(path, fileInfo.LastWriteTimeUtc.Ticks, fileInfo.Length, w, h);
                    if (ResizedThumbnailCache.TryGetValue(cacheKey, out CachedThumbnail? cached) && cached != null)
                    {
                        return File(new MemoryStream(cached.Bytes, writable: false), cached.ContentType);
                    }

                    // The header alone says whether a resize is needed. When it isn't,
                    // streaming the original beats decoding and re-encoding it (except formats
                    // like TIFF that browsers cannot render natively).
                    var forceTranscode = IsBrowserTranscodedImage(ext);
                    var info = await Image.IdentifyAsync(path, HttpContext.RequestAborted);
                    var scale = GetDownscaleFactor(info.Width, info.Height, w, h);
                    if (scale >= 1 && !forceTranscode)
                    {
                        return File(OpenAsyncReadStream(path), contentType);
                    }

                    var encoded = await ResizeAndCacheThumbnailAsync(cacheKey, ext, scale,
                        ct => Image.LoadAsync(path, ct), HttpContext.RequestAborted);
                    return File(new MemoryStream(encoded.Bytes, writable: false), encoded.ContentType);
                }

            }

            if (isFile || Directory.Exists(path))
            {
                var iconData = ImageHelpers.ExtractIconAsPng(path);
                if (iconData != null)
                {
                    return File(iconData, MimeTypes.GetMimeType(".png"));
                }
            }

            return NotFound();
        }

        private sealed record CachedThumbnail(byte[] Bytes, string ContentType);

        private static readonly MemoryCache ResizedThumbnailCache = new(new MemoryCacheOptions
        {
            SizeLimit = 64 * 1024 * 1024 // 64 MiB bounded in-memory resized thumbnail cache
        });

        private static readonly SemaphoreSlim ThumbnailDecodeSlots =
            new(Math.Clamp(Environment.ProcessorCount, 2, 6), Math.Clamp(Environment.ProcessorCount, 2, 6));

        private FileStream OpenAsyncReadStream(string filePath)
        {
            var fs = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read, 64 * 1024, useAsync: true);
            HttpContext.RequestAborted.Register(() => fs.Dispose());
            return fs;
        }

        private static string BuildThumbnailCacheKey(string sourcePath, long modifiedTicks, long fileLength,
            int? w, int? h, string? archiveEntryPath = null) =>
            $"{sourcePath}|{archiveEntryPath ?? string.Empty}|{modifiedTicks:x}|{fileLength:x}|{w ?? 0}x{h ?? 0}";

        private static async Task<CachedThumbnail> ResizeAndCacheThumbnailAsync(string cacheKey, string ext,
            decimal scale, Func<CancellationToken, Task<Image>> loadImage, CancellationToken ct)
        {
            await ThumbnailDecodeSlots.WaitAsync(ct);
            try
            {
                if (ResizedThumbnailCache.TryGetValue(cacheKey, out CachedThumbnail? cached) && cached != null)
                {
                    return cached;
                }

                using var img = await loadImage(ct);
                if (scale < 1)
                {
                    var targetWidth = Math.Max(1, (int) (img.Width * scale));
                    var targetHeight = Math.Max(1, (int) (img.Height * scale));
                    img.Mutate(x => x.Resize(targetWidth, targetHeight));
                }

                using var ms = new MemoryStream();
                await img.SaveAsync(ms, GetThumbnailEncoder(ext), ct);
                var result = new CachedThumbnail(ms.ToArray(), GetThumbnailContentType(ext));
                if (result.Bytes.Length <= 2 * 1024 * 1024)
                {
                    ResizedThumbnailCache.Set(cacheKey, result, new MemoryCacheEntryOptions
                    {
                        Size = result.Bytes.Length,
                        SlidingExpiration = TimeSpan.FromMinutes(10)
                    });
                }

                return result;
            }
            finally
            {
                ThumbnailDecodeSlots.Release();
            }
        }

        private bool ThumbnailNotModified(FileInfo file, int? w, int? h, string? archiveEntryPath = null)
        {
            var modified = new DateTimeOffset(file.LastWriteTimeUtc);
            var lastModified = DateTimeOffset.FromUnixTimeSeconds(modified.ToUnixTimeSeconds());
            var entrySuffix = string.IsNullOrEmpty(archiveEntryPath)
                ? string.Empty
                : "-" + Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(archiveEntryPath)))[..12];
            // Keep sub-second precision in the validator: cover regeneration can replace
            // a same-sized file twice in one second. Size and policy also identify the representation.
            var tag = new EntityTagHeaderValue($"\"thumbnail-2-{modified.Ticks:x}-{file.Length:x}-{w ?? 0}x{h ?? 0}{entrySuffix}\"", true);
            var headers = Response.GetTypedHeaders();
            headers.ETag = tag;
            headers.LastModified = lastModified;

            // If-None-Match takes precedence even when it does not match. Falling back
            // to the second-granularity date in that case can keep a replaced cover stale.
            if (Request.Headers.ContainsKey(HeaderNames.IfNoneMatch))
                return EntityTagHeaderValue.TryParseList(Request.Headers.IfNoneMatch, out var requested) &&
                       requested.Any(candidate => candidate.Equals(EntityTagHeaderValue.Any) || candidate.Compare(tag, false));

            // A date-only validator cannot distinguish same-second replacements. Only
            // honor it when the source timestamp has no precision lost in the HTTP date.
            return modified == lastModified &&
                   HeaderUtilities.TryParseDate(Request.Headers.IfModifiedSince.ToString(), out var since) &&
                   lastModified <= since;
        }

        /// <summary>
        /// Formats we are willing to decode and re-encode when a caller asks for a
        /// smaller thumbnail. The rest of <see cref="InternalOptions.ImageExtensions"/>
        /// is streamed untouched: .svg and .ico cannot be decoded here at all, and
        /// .gif / .bmp would either lose animation or come back larger than they went in.
        /// </summary>
        private static readonly ImmutableHashSet<string> ResizableImageExtensions =
            ImmutableHashSet.Create(StringComparer.OrdinalIgnoreCase, ".jpg", ".jpeg", ".jfif", ".png", ".webp", ".tif", ".tiff");

        private static bool IsBrowserTranscodedImage(string ext) =>
            ext.Equals(".tif", StringComparison.OrdinalIgnoreCase) ||
            ext.Equals(".tiff", StringComparison.OrdinalIgnoreCase);

        private static string GetThumbnailContentType(string ext) => ext.ToLowerInvariant() switch
        {
            ".avif" => "image/avif",
            ".heic" => "image/heic",
            ".heif" => "image/heif",
            ".jfif" => "image/jpeg",
            ".tif" or ".tiff" => "image/webp",
            ".webp" => "image/webp",
            _ => MimeTypes.GetMimeType(ext)
        };

        /// <summary>
        /// 1 means "already small enough" — the caller should stream the original
        /// rather than pay for a decode and re-encode.
        /// </summary>
        private static decimal GetDownscaleFactor(int width, int height, int? w, int? h)
        {
            var scale = 1m;
            if (w > 0 && width > w)
            {
                scale = Math.Min(scale, (decimal) w / width);
            }

            if (h > 0 && height > h)
            {
                scale = Math.Min(scale, (decimal) h / height);
            }

            return scale;
        }

        /// <summary>
        /// Keeps the source format so the response stays the content type the caller
        /// asked for. Re-encoding everything to PNG (which this endpoint used to do)
        /// makes photographic covers several times larger than the file on disk.
        /// </summary>
        private static IImageEncoder GetThumbnailEncoder(string ext) => ext.ToLowerInvariant() switch
        {
            ".png" => new PngEncoder(),
            ".webp" or ".tif" or ".tiff" => new WebpEncoder(),
            _ => new JpegEncoder {Quality = 85}
        };

        private async Task<IActionResult> GetThumbnailFromCompressedFile(string compressedFilePath, string entryPath, int? w, int? h)
        {
            // Check if the compressed file exists
            if (!System.IO.File.Exists(compressedFilePath))
            {
                return NotFound();
            }

            // Check if the entry is an image
            var ext = Path.GetExtension(entryPath);
            if (!InternalOptions.ImageExtensions.Contains(ext))
            {
                // For non-image files in compressed archives, return the archive icon
                var iconData = ImageHelpers.ExtractIconAsPng(compressedFilePath);
                if (iconData != null)
                {
                    return File(iconData, MimeTypes.GetMimeType(".png"));
                }
                return NotFound();
            }

            var archiveInfo = new FileInfo(compressedFilePath);
            // Check conditional 304 and resized memory cache BEFORE paying archive extraction cost.
            if (ThumbnailNotModified(archiveInfo, w, h, entryPath))
            {
                return StatusCode(StatusCodes.Status304NotModified);
            }

            var contentType = GetThumbnailContentType(ext);
            var canResize = (w.HasValue || h.HasValue) && ResizableImageExtensions.Contains(ext);
            var cacheKey = canResize
                ? BuildThumbnailCacheKey(compressedFilePath, archiveInfo.LastWriteTimeUtc.Ticks, archiveInfo.Length, w, h, entryPath)
                : null;
            if (cacheKey != null && ResizedThumbnailCache.TryGetValue(cacheKey, out CachedThumbnail? cached) && cached != null)
            {
                return File(new MemoryStream(cached.Bytes, writable: false), cached.ContentType);
            }
            // Extract the file from the archive
            var extractedStream = await compressedFileService.ExtractOneEntry(compressedFilePath, entryPath, HttpContext.RequestAborted);
            if (extractedStream == null || extractedStream.Length == 0)
            {
                return NotFound();
            }

            // Same rule as the on-disk path: only decode when a resize is actually
            // needed and the format is one we re-encode; otherwise pass the extracted
            // bytes straight through.
            if (!canResize)
            {
                extractedStream.Seek(0, SeekOrigin.Begin);
                return File(extractedStream, contentType);
            }

            try
            {
                var forceTranscode = IsBrowserTranscodedImage(ext);
                var info = await Image.IdentifyAsync(extractedStream, HttpContext.RequestAborted);
                var scale = GetDownscaleFactor(info.Width, info.Height, w, h);
                extractedStream.Seek(0, SeekOrigin.Begin);
                if (scale >= 1 && !forceTranscode)
                {
                    return File(extractedStream, contentType);
                }

                var encoded = await ResizeAndCacheThumbnailAsync(cacheKey!, ext, scale,
                    ct => Image.LoadAsync(extractedStream, ct), HttpContext.RequestAborted);
                await extractedStream.DisposeAsync();
                return File(new MemoryStream(encoded.Bytes, writable: false), encoded.ContentType);
            }
            catch
            {
                await extractedStream.DisposeAsync();
                throw;
            }
        }

        [HttpPost("match-all")]
        [SwaggerOperation(OperationId = "TestMatchAll")]
        public async Task<SingletonResponse<Dictionary<string, List<string>>>> TestMatchAll(string regex, string text)
        {
            var r = new Regex(regex);
            var groupValues = r.MatchAllAndMergeByNamedGroups(text);
            return new SingletonResponse<Dictionary<string, List<string>>>(groupValues);
        }

        [RunsOnUserMachine(Reason = "Opening a file happens on the machine you are sitting at.")]
        [HttpGet("open-file")]
        [SwaggerOperation(OperationId = "OpenFile")]
        public async Task<BaseResponse> OpenFile(string path)
        {
            if (!WindowsWebpViewer.TryOpen(path))
            {
                using var process = Process.Start(new ProcessStartInfo(path) {UseShellExecute = true});
            }
            return BaseResponseBuilder.Ok;
        }

        [HttpGet("generate-files-to-embedded")]
        [SwaggerOperation(OperationId = "GenerateFilesToEmbedded")]
        public async Task<BaseResponse> GenerateFilesToEmbedded(string dir)
        {
            var folderPath = Path.Combine(dir, "raw");
            var resources = await resourceService.GetAll(null, ResourceAdditionalItem.All);
            foreach(var r in resources) {
              var filePath = Path.Combine(folderPath, $"{r.Id}.txt");
              var content = new string?[]
              {
                  r.DisplayName,
              };
            }

            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Returns the User-Agent string used by the embedded WebView on the current platform.
        /// This is a known constant since the WebView UA is explicitly set during initialization.
        /// </summary>
    }

}
