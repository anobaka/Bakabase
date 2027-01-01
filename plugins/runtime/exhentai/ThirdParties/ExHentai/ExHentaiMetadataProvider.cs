using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using System.Text.Json;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;

namespace Bakabase.Modules.ThirdParty.ThirdParties.ExHentai;

public class ExHentaiMetadataProvider : IMetadataProvider
{
    private readonly ExHentaiClient _exHentaiClient;

    private readonly IPluginHostService? _plugins;

    public ExHentaiMetadataProvider(ExHentaiClient exHentaiClient, IPluginHostService? plugins = null)
    {
        _plugins = plugins;
        _exHentaiClient = exHentaiClient;
    }

    public DataOrigin Origin => DataOrigin.ExHentai;

    public List<SourceMetadataFieldInfo> GetPredefinedMetadataFields() =>
    [
        new(nameof(ExHentaiMetadataField.RawName), StandardValueType.String, ReservedProperty.Name),
        new(nameof(ExHentaiMetadataField.Introduction), StandardValueType.String, ReservedProperty.Introduction),
        new(nameof(ExHentaiMetadataField.Rate), StandardValueType.Decimal, ReservedProperty.Rating),
        new(nameof(ExHentaiMetadataField.Category), StandardValueType.String),
        new(nameof(ExHentaiMetadataField.CoverUrl), StandardValueType.String, ReservedProperty.Cover),
        new(nameof(ExHentaiMetadataField.FileCount), StandardValueType.Decimal),
        new(nameof(ExHentaiMetadataField.PageCount), StandardValueType.Decimal),
    ];

    public async Task<SourceDetailedMetadata?> FetchMetadataAsync(string sourceKey, CancellationToken ct)
    {
        if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, _plugins)) return null;
        var url = $"https://exhentai.org/g/{sourceKey}/";
        var detail = await _exHentaiClient.GetGalleryMetadata(url, ct);
        if (detail == null) return null;

        var result = new SourceDetailedMetadata
        {
            RawJson = JsonSerializer.Serialize(detail, JsonSerializerOptions.Web),
            Name = detail.Name,
            CoverUrls = !string.IsNullOrEmpty(detail.CoverUrl) ? [detail.CoverUrl] : null,
            PredefinedFieldValues =
            {
                [nameof(ExHentaiMetadataField.RawName)] = detail.RawName,
                [nameof(ExHentaiMetadataField.Introduction)] = detail.Introduction,
                [nameof(ExHentaiMetadataField.Rate)] = detail.Rate != 0 ? detail.Rate : null,
                [nameof(ExHentaiMetadataField.Category)] = detail.Category.ToString(),
                [nameof(ExHentaiMetadataField.CoverUrl)] = detail.CoverUrl,
                [nameof(ExHentaiMetadataField.FileCount)] = (decimal)detail.FileCount,
                [nameof(ExHentaiMetadataField.PageCount)] = detail.PageCount > 0 ? (decimal)detail.PageCount : null,
            }
        };

        // Tags are dynamic fields: each tag group -> List<string>
        if (detail.Tags is { Count: > 0 })
        {
            foreach (var (group, tags) in detail.Tags)
            {
                result.CustomFieldValues[group] = tags.ToList();
            }
        }

        return result;
    }
}
