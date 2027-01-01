using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;

public class ExHentaiCoverProvider : ICoverProvider
{
    private readonly IResourceSourceLinkService _sourceLinkService;
    private readonly ILogger<ExHentaiCoverProvider> _logger;
    private readonly ExHentaiClient _exHentaiClient;
    private readonly IFileManager _fileManager;
    private readonly IPropertyValueScopeResolver _scopeResolver;

    private readonly IPluginHostService? _plugins;

    public ExHentaiCoverProvider(
        IResourceSourceLinkService sourceLinkService,
        ILogger<ExHentaiCoverProvider> logger,
        ExHentaiClient exHentaiClient,
        IFileManager fileManager,
        IPropertyValueScopeResolver scopeResolver, IPluginHostService? plugins = null)
    {
        _plugins = plugins;
        _sourceLinkService = sourceLinkService;
        _logger = logger;
        _exHentaiClient = exHentaiClient;
        _fileManager = fileManager;
        _scopeResolver = scopeResolver;
    }

    public DataOrigin Origin => DataOrigin.ExHentai;
    public int Priority => 10;

    private bool IsScopeAllowed(Resource resource) =>
        _scopeResolver.IsCoverScopeAllowed(resource, ResourceSource.ExHentai.GetPropertyValueScope());

    public bool AppliesTo(Resource resource)
    {
        return resource.SourceLinks?.Any(l => l.Source == ResourceSource.ExHentai) == true && IsScopeAllowed(resource);
    }

    public DataStatus GetStatus(Resource resource)
    {
        if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, _plugins) || !IsScopeAllowed(resource)) return DataStatus.Ready;
        var link = resource.SourceLinks?.FirstOrDefault(l => l.Source == ResourceSource.ExHentai);
        if (link == null) return DataStatus.Ready;
        if (link.LocalCoverPaths is { Count: > 0 }) return DataStatus.Ready;
        if (link.CoverUrls is { Count: > 0 })
        {
            if (link.CoverDownloadFailedAt.HasValue &&
                (DateTime.Now - link.CoverDownloadFailedAt.Value).TotalHours < 24)
                return DataStatus.Failed;
            return DataStatus.NotStarted;
        }
        return DataStatus.Ready;
    }

    public async Task<List<string>?> GetCoversAsync(Resource resource, CancellationToken ct)
    {
        if (!IsScopeAllowed(resource)) return null;
        var exhLink = resource.SourceLinks?.FirstOrDefault(l => l.Source == ResourceSource.ExHentai);
        if (exhLink == null) return null;
        if (exhLink.LocalCoverPaths is { Count: > 0 })
        {
            return exhLink.LocalCoverPaths;
        }

        // A disabled source may still supply previously cached local covers.
        if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, _plugins)) return null;
        return await DownloadCoversAsync(exhLink, ct);
    }

    private async Task<List<string>?> DownloadCoversAsync(ResourceSourceLink link, CancellationToken ct)
    {
        if (link.CoverUrls is not { Count: > 0 }) return null;

        var coverDir = _fileManager.GetSourceCoverDir(link.Source.ToString(), link.ResourceId);
        Directory.CreateDirectory(coverDir);

        var localPaths = new List<string>();
        for (var i = 0; i < link.CoverUrls.Count; i++)
        {
            if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, _plugins)) return null;
            var url = link.CoverUrls[i];
            try
            {
                ct.ThrowIfCancellationRequested();
                var (imageData, contentType) = await _exHentaiClient.DownloadImageByUrl(url, ct);
                var ext = GetExtensionFromContentType(contentType)
                          ?? Path.GetExtension(new Uri(url).AbsolutePath);
                if (string.IsNullOrEmpty(ext)) ext = ".jpg";
                var localPath = Path.Combine(coverDir, $"{i}{ext}");
                await File.WriteAllBytesAsync(localPath, imageData, ct);
                localPaths.Add(localPath);
            }
            catch (OperationCanceledException)
            {
                throw;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to download cover from {Url}", url);
            }
        }

        if (localPaths.Count > 0)
        {
            link.LocalCoverPaths = localPaths;
            link.CoverDownloadFailedAt = null;
            await _sourceLinkService.Update(link);
            return localPaths;
        }
        else
        {
            link.CoverDownloadFailedAt = DateTime.Now;
            await _sourceLinkService.Update(link);
            return null;
        }
    }

    private static string? GetExtensionFromContentType(string? contentType)
    {
        return contentType switch
        {
            "image/jpeg" => ".jpg",
            "image/png" => ".png",
            "image/gif" => ".gif",
            "image/webp" => ".webp",
            "image/bmp" => ".bmp",
            _ => null
        };
    }

    public async Task InvalidateAsync(int resourceId)
    {
        await _sourceLinkService.ClearLocalCoverPaths(resourceId, ResourceSource.ExHentai);
    }
}
