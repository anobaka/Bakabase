using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using System.Text.Json;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;

namespace Bakabase.Modules.ThirdParty.ThirdParties.DLsite;

public class DLsiteMetadataProvider : IMetadataProvider
{
    private readonly DLsiteClient _dlsiteClient;

    private readonly IPluginHostService? _plugins;

    public DLsiteMetadataProvider(DLsiteClient dlsiteClient, IPluginHostService? plugins = null)
    {
        _plugins = plugins;
        _dlsiteClient = dlsiteClient;
    }

    public DataOrigin Origin => DataOrigin.DLsite;

    public List<SourceMetadataFieldInfo> GetPredefinedMetadataFields() =>
    [
        new(nameof(DLsiteMetadataField.Introduction), StandardValueType.String, ReservedProperty.Introduction),
        new(nameof(DLsiteMetadataField.Rating), StandardValueType.Decimal, ReservedProperty.Rating),
        new(nameof(DLsiteMetadataField.CoverUrls), StandardValueType.ListString, ReservedProperty.Cover),
    ];

    public async Task<SourceDetailedMetadata?> FetchMetadataAsync(string sourceKey, CancellationToken ct)
    {
        if (!PackageIntegrationCatalog.IsEnabled(GetType().Assembly, _plugins)) return null;
        var detail = await _dlsiteClient.ParseWorkDetailById(sourceKey, ct);
        if (detail == null) return null;

        var result = new SourceDetailedMetadata
        {
            RawJson = JsonSerializer.Serialize(detail, JsonSerializerOptions.Web),
            Name = detail.Name,
            CoverUrls = detail.CoverUrls?.ToList(),
            PredefinedFieldValues =
            {
                [nameof(DLsiteMetadataField.Introduction)] = detail.Introduction,
                [nameof(DLsiteMetadataField.Rating)] = detail.Rating,
                [nameof(DLsiteMetadataField.CoverUrls)] = detail.CoverUrls?.ToList(),
            }
        };

        // Dynamic fields from the right side of cover
        if (detail.PropertiesOnTheRightSideOfCover is { Count: > 0 })
        {
            foreach (var (key, values) in detail.PropertiesOnTheRightSideOfCover)
            {
                result.CustomFieldValues[key] = values;
            }
        }

        return result;
    }
}
