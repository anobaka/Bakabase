using System.Text.RegularExpressions;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Services;
using Bakabase.Modules.Enhancer.Abstractions.Components;
using Bakabase.Modules.Enhancer.Abstractions.Models.Domain;
using Bakabase.Modules.Enhancer.Extensions;
using Bakabase.Modules.Enhancer.Models.Domain.Constants;
using Bakabase.Modules.Property.Components;
using Bakabase.Modules.StandardValue.Abstractions.Components;
using Bakabase.Modules.StandardValue.Abstractions.Services;
using Bakabase.Modules.ThirdParty.ThirdParties.DLsite;
using Bootstrap.Extensions;
using Microsoft.Extensions.Logging;
using Bakabase.Abstractions.Components.Text;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.DLsite;

public class DLsiteEnhancer : AbstractKeywordEnhancer<DLsiteEnhancerTarget, DLsiteEnhancerContext, IKeywordEnhancerOptions>
{
    private readonly DLsiteClient _client;
    private readonly IStandardValueService _standardValueService;

    /// <summary>
    /// BJ/VJ/RJ
    /// </summary>
    private static readonly System.Text.RegularExpressions.Regex IdRegex =
        new(@"[BVR]J[0-9]{6,10}(?![0-9])", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public DLsiteEnhancer(ILoggerFactory loggerFactory, IFileManager fileManager, DLsiteClient client, IStandardValueService standardValueService, ITextOps textOps, IServiceProvider serviceProvider) : base(loggerFactory, fileManager, standardValueService, textOps, serviceProvider)
    {
        _client = client;
        _standardValueService = standardValueService;
    }

    protected override async Task<DLsiteEnhancerContext?> BuildContextInternal(string keyword, Resource resource, IKeywordEnhancerOptions options,
        EnhancementLogCollector logCollector, CancellationToken ct)
    {
        var match = IdRegex.Match(keyword);
        if (!match.Success)
        {
            logCollector.LogWarning(EnhancementLogEvent.KeywordResolved,
                "No DLsite ID (BJ/VJ/RJ) found in keyword",
                new { Keyword = keyword, Pattern = IdRegex.ToString() });
            return null;
        }

        var id = match.Value.ToUpperInvariant();
        logCollector.LogInfo(EnhancementLogEvent.KeywordResolved,
            $"Found DLsite ID: {id}",
            new { DLsiteId = id });

        var detailUrl = DLsiteClient.GetWorkDetailUrl(id);
        logCollector.LogInfo(EnhancementLogEvent.HttpRequest,
            $"Fetching DLsite work detail",
            new { Url = detailUrl, DLsiteId = id });

        var detail = await _client.ParseWorkDetailById(id, ct);

        logCollector.LogInfo(EnhancementLogEvent.HttpResponse,
            detail != null ? $"Got DLsite work: {detail.Name}" : "No DLsite work found",
            new { Url = detailUrl, Found = detail != null, Name = detail?.Name, CoverCount = detail?.CoverUrls?.Length ?? 0 });

        if (detail == null)
        {
            return null;
        }

        var ctx = new DLsiteEnhancerContext
        {
            Introduction = detail.Introduction,
            Name = detail.Name,
            PropertiesOnTheRightSideOfCover = detail.PropertiesOnTheRightSideOfCover,
            Rating = detail.Rating
        };

        if (detail.CoverUrls?.Any() == true)
        {
            var coverPaths = new List<string>();
            for (var index = 0; index < detail.CoverUrls.Length; index++)
            {
                var coverUrl = detail.CoverUrls[index];
                logCollector.LogInfo(EnhancementLogEvent.HttpRequest,
                    $"Downloading cover image {index + 1}/{detail.CoverUrls.Length}",
                    new { Url = coverUrl, Index = index });

                byte[] imageData;
                try
                {
                    imageData = await _client.GetPublicCoverAsync(coverUrl, ct);
                }
                catch (HttpRequestException ex)
                {
                    Logger.LogWarning(ex, "Failed to download cover image {Index} from {Url}", index + 1, coverUrl);
                    logCollector.LogWarning(EnhancementLogEvent.HttpResponse,
                        $"Failed to download cover image {index + 1}/{detail.CoverUrls.Length}: {ex.Message}",
                        new { Url = coverUrl, Index = index, Error = ex.Message });
                    continue;
                }

                logCollector.LogInfo(EnhancementLogEvent.HttpResponse,
                    $"Cover image {index + 1} downloaded ({imageData.Length} bytes)",
                    new { Url = coverUrl, Index = index, Size = imageData.Length });

                var queryIdx = coverUrl.IndexOf('?');
                var coverUrlWithoutQuery = queryIdx == -1 ? coverUrl : coverUrl[..queryIdx];
                var filenameInUrl = Path.GetFileName(coverUrlWithoutQuery).RemoveInvalidFileNameChars();
                var coverPath = await SaveFile(resource, $"cover.{index}.{filenameInUrl}", imageData);
                coverPaths.Add(coverPath);
            }

            ctx.CoverPaths = coverPaths.ToArray();
            logCollector.LogInfo(EnhancementLogEvent.FileSaved,
                $"Saved {coverPaths.Count} cover images",
                new { CoverPaths = coverPaths });
        }

        return ctx;
    }

    protected override EnhancerId TypedId => EnhancerId.DLsite;

    protected override async Task<List<EnhancementTargetValue<DLsiteEnhancerTarget>>> ConvertContextByTargets(
        DLsiteEnhancerContext context, IKeywordEnhancerOptions options, EnhancementLogCollector logCollector, CancellationToken ct)
    {
        var enhancements = new List<EnhancementTargetValue<DLsiteEnhancerTarget>>();
        foreach (var target in SpecificEnumUtils<DLsiteEnhancerTarget>.Values)
        {
            IStandardValueBuilder? valueBuilder = null;
            switch (target)
            {
                case DLsiteEnhancerTarget.Name:
                    valueBuilder = new StringValueBuilder(context.Name);
                    break;
                case DLsiteEnhancerTarget.Introduction:
                    valueBuilder = new StringValueBuilder(context.Introduction);
                    break;
                case DLsiteEnhancerTarget.Rating:
                    valueBuilder = new DecimalValueBuilder(context.Rating);
                    break;
                case DLsiteEnhancerTarget.PropertiesOnTheRightSideOfCover:
                {
                    if (context.PropertiesOnTheRightSideOfCover != null)
                    {
                        foreach (var (key, values) in context.PropertiesOnTheRightSideOfCover)
                        {
                            enhancements.Add(new EnhancementTargetValue<DLsiteEnhancerTarget>(
                                DLsiteEnhancerTarget.PropertiesOnTheRightSideOfCover, key,
                                new ListStringValueBuilder(values)));
                        }
                    }

                    break;
                }
                case DLsiteEnhancerTarget.Cover:
                    valueBuilder = new ListStringValueBuilder(context.CoverPaths?.ToList());
                    break;
                default:
                    throw new ArgumentOutOfRangeException();
            }

            if (valueBuilder?.Value != null)
            {
                enhancements.Add(new EnhancementTargetValue<DLsiteEnhancerTarget>(target, null, valueBuilder));
            }
        }

        return enhancements;
    }
}
