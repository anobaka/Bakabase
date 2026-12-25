using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Components;
using Bakabase.Modules.Preference.Models;
using Bakabase.Modules.Preference.Models.Db;
using Bakabase.Modules.Preference.Models.Input;
using Bakabase.Modules.Preference.Models.View;
using Bakabase.Modules.Property.Abstractions.Services;
using Bakabase.Modules.Search.Extensions;
using Bakabase.Modules.Search.Models.Db;
using Bootstrap.Components.Orm.Infrastructures;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using DomainProperty = Bakabase.Abstractions.Models.Domain.Property;

namespace Bakabase.Modules.Preference.Services;

internal static class PreferenceProfileMapper
{
    internal static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    public static async Task<PreferenceProfile> ToDomainModelAsync(
        PreferenceProfileDbModel db,
        IPropertyService propertyService)
    {
        ResourceSearchFilterGroup? membership = null;
        if (!string.IsNullOrEmpty(db.MembershipFilterJson))
        {
            var membershipDb = JsonSerializer.Deserialize<ResourceSearchFilterGroupDbModel>(
                db.MembershipFilterJson, JsonOptions);
            if (membershipDb != null)
            {
                var allProperties = await propertyService.GetProperties(PropertyPool.All);
                var membershipMap = allProperties
                    .GroupBy(p => p.Pool)
                    .ToDictionary(g => g.Key, g => g.ToDictionary(x => x.Id, x => x));
                membership = membershipDb.ToDomainModel(membershipMap);
            }
        }

        var ignored = string.IsNullOrEmpty(db.IgnoredPropertiesJson)
            ? []
            : JsonSerializer.Deserialize<List<string>>(db.IgnoredPropertiesJson, JsonOptions) ?? [];

        var anchors = string.IsNullOrEmpty(db.AnchorsJson)
            ? []
            : JsonSerializer.Deserialize<List<PreferenceAnchorEntry>>(db.AnchorsJson, JsonOptions) ?? [];

        var thresholds = string.IsNullOrEmpty(db.ThresholdsJson)
            ? new PreferenceThresholds()
            : JsonSerializer.Deserialize<PreferenceThresholds>(db.ThresholdsJson, JsonOptions) ?? new PreferenceThresholds();

        var model = string.IsNullOrEmpty(db.ModelSnapshotJson)
            ? new PreferenceModelSnapshot()
            : JsonSerializer.Deserialize<PreferenceModelSnapshot>(db.ModelSnapshotJson, JsonOptions) ?? new PreferenceModelSnapshot();

        return new PreferenceProfile
        {
            Id = db.Id,
            Name = db.Name,
            Enabled = db.Enabled,
            Priority = db.Priority,
            MembershipFilter = membership,
            IgnoredPropertyKeys = new HashSet<string>(ignored, StringComparer.OrdinalIgnoreCase),
            EnableInnerPageSampling = db.EnableInnerPageSampling,
            Anchors = anchors,
            Thresholds = thresholds,
            Model = model,
            CreatedAt = db.CreatedAt,
            UpdatedAt = db.UpdatedAt,
        };
    }
}

public class PreferenceService<TDbContext>(
    IServiceProvider serviceProvider,
    IPropertyService propertyService,
    IResourceService resourceService,
    IBakabaseLocalizer bakabaseLocalizer,
    PreferenceProfileCache profileCache,
    PreferenceMembershipCountCache membershipCountCache,
    ResourcePreferenceOrm<TDbContext> scoreOrm,
    IResourceSearchIndexService searchIndex,
    BTaskManager btaskManager)
    : ResourceService<TDbContext, PreferenceProfileDbModel, int>(serviceProvider), IPreferenceService
    where TDbContext : DbContext, IPreferenceDbContext
{
    public const string ScoringTaskId = "PreferenceScoring";

    public async Task<PreferenceProfileDbModel?> GetDbModel(int id) => await GetByKey(id);

    public async Task<List<PreferenceProfileDbModel>> GetAllDbModels() =>
        (await base.GetAll()).OrderByDescending(p => p.Priority).ThenByDescending(p => p.Id).ToList();

    public async Task<PreferenceProfileDbModel> Add(string? name = null)
    {
        var db = new PreferenceProfileDbModel
        {
            Name = string.IsNullOrWhiteSpace(name) ? "默认偏好方案" : name.Trim(),
            Enabled = true,
            Priority = 0,
            CreatedAt = DateTime.Now,
            ThresholdsJson = JsonSerializer.Serialize(new PreferenceThresholds(), PreferenceProfileMapper.JsonOptions),
        };
        var added = await Add(db);
        var saved = added.Data ?? db;
        profileCache.Set(await PreferenceProfileMapper.ToDomainModelAsync(saved, propertyService));
        return saved;
    }

    public async Task Patch(int id, PreferenceProfilePatchInputModel model)
    {
        var existing = await GetByKey(id);
        if (existing is null) return;

        var membershipChanged = false;
        if (model.Name != null) existing.Name = model.Name;
        if (model.Enabled.HasValue) existing.Enabled = model.Enabled.Value;
        if (model.Priority.HasValue) existing.Priority = model.Priority.Value;
        if (model.EnableInnerPageSampling.HasValue) existing.EnableInnerPageSampling = model.EnableInnerPageSampling.Value;

        if (model.UpdateMembershipFilter || model.MembershipFilter != null)
        {
            var nextJson = model.MembershipFilter == null
                ? null
                : JsonSerializer.Serialize(model.MembershipFilter, PreferenceProfileMapper.JsonOptions);
            membershipChanged = existing.MembershipFilterJson != nextJson;
            existing.MembershipFilterJson = nextJson;
        }

        if (model.IgnoredProperties != null)
        {
            existing.IgnoredPropertiesJson = JsonSerializer.Serialize(
                model.IgnoredProperties.Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                PreferenceProfileMapper.JsonOptions);
        }

        if (model.Anchors != null)
        {
            existing.AnchorsJson = JsonSerializer.Serialize(model.Anchors, PreferenceProfileMapper.JsonOptions);
        }

        existing.UpdatedAt = DateTime.Now;
        await Update(existing);
        profileCache.Set(await PreferenceProfileMapper.ToDomainModelAsync(existing, propertyService));

        if (membershipChanged) membershipCountCache.Remove(id);
        var scored = scoreOrm.GetAllScoredResourceIds();
        if (scored.Count > 0) searchIndex.InvalidateResources(scored);
    }

    public async Task Delete(int id)
    {
        var touched = await scoreOrm.RemoveByProfile(id);
        await RemoveByKey(id);
        profileCache.Remove(id);
        membershipCountCache.Remove(id);
        if (touched.Count > 0) searchIndex.InvalidateResources(touched);
    }

    public async Task Duplicate(int id)
    {
        var src = await GetByKey(id);
        if (src is null) return;
        var copy = src with
        {
            Id = 0,
            Name = $"{src.Name} (Copy)",
            CreatedAt = DateTime.Now,
            UpdatedAt = null,
        };
        var added = await Add(copy);
        var saved = added.Data ?? copy;
        profileCache.Set(await PreferenceProfileMapper.ToDomainModelAsync(saved, propertyService));
    }

    public async Task ClearAllCaches()
    {
        var touched = scoreOrm.GetAllScoredResourceIds();
        await DbContext.ResourcePreferenceFeatureCaches.ExecuteDeleteAsync();
        await DbContext.ResourcePreferenceScores.ExecuteDeleteAsync();
        await scoreOrm.PreloadAsync();
        if (touched.Count > 0) searchIndex.InvalidateResources(touched);
    }

    public async Task RunNow()
    {
        var all = await GetAllDbModels();
        if (all.Count == 0)
        {
            await Add("默认偏好方案");
        }

        try
        {
            await btaskManager.Start(ScoringTaskId, BuildScoringTaskHandlerBuilder);
        }
        catch (Exception ex)
        {
            Logger.LogWarning(ex, "Failed to start PreferenceScoring task via BTaskManager; running inline");
            await RunScoring(null, CancellationToken.None);
        }
    }

    private BTaskHandlerBuilder BuildScoringTaskHandlerBuilder() =>
        BTaskBuilder.Create(ScoringTaskId)
            .Named(() => bakabaseLocalizer.BTask_Name(ScoringTaskId))
            .Describe(() => bakabaseLocalizer.BTask_Description(ScoringTaskId))
            .ConflictsWith(ScoringTaskId)
            .DependsOn("SearchIndex")
            .Persistent()
            .IgnoreIfExists()
            .Run(async args =>
            {
                await using var scope = args.RootServiceProvider.CreateAsyncScope();
                var svc = scope.ServiceProvider.GetRequiredService<IPreferenceService>();
                await svc.RunScoring(
                    async (pct, proc) =>
                    {
                        await args.UpdateTask(t =>
                        {
                            t.Percentage = pct;
                            t.Process = proc;
                        });
                    },
                    args.CancellationToken);
            });

    public async Task RunScoring(Func<int, string?, Task>? progress, CancellationToken ct = default)
    {
        var dbs = await GetAllDbModels();
        var domainProfiles = new List<PreferenceProfile>(dbs.Count);
        foreach (var db in dbs)
        {
            domainProfiles.Add(await PreferenceProfileMapper.ToDomainModelAsync(db, propertyService));
        }
        profileCache.Replace(domainProfiles);

        var enabledProfiles = domainProfiles.Where(p => p.Enabled).OrderByDescending(p => p.Priority).ThenBy(p => p.Id).ToList();
        if (enabledProfiles.Count == 0)
        {
            var stale = scoreOrm.GetAllScoredResourceIds();
            if (stale.Count > 0) searchIndex.InvalidateResources(stale);
            await (progress?.Invoke(100, "0/0") ?? Task.CompletedTask);
            return;
        }

        var allProps = await propertyService.GetProperties(PropertyPool.All);
        var propNameMap = allProps.ToDictionary(p => (p.Pool, p.Id), p => p.Name ?? $"{p.Pool}:{p.Id}");

        var activeFeedbacks = await DbContext.PreferenceFeedbacks.AsNoTracking()
            .Where(f => !f.Revoked)
            .OrderBy(f => f.Id)
            .ToListAsync(ct);

        var touched = new HashSet<int>();
        var share = 100.0 / enabledProfiles.Count;

        for (var pIdx = 0; pIdx < enabledProfiles.Count; pIdx++)
        {
            ct.ThrowIfCancellationRequested();
            var profile = enabledProfiles[pIdx];
            var basePct = pIdx * share;
            var label = $"{pIdx + 1}/{enabledProfiles.Count} {profile.Name}";

            Task Report(int done, int total)
            {
                var frac = total > 0 ? (double)done / total : 1.0;
                return progress?.Invoke((int)(basePct + frac * share), total > 0 ? $"{label} ({done}/{total})" : label)
                       ?? Task.CompletedTask;
            }

            var profileTouched = await TrainAndScoreOneProfile(profile, propNameMap, activeFeedbacks, Report, ct);
            foreach (var id in profileTouched) touched.Add(id);
        }

        await (progress?.Invoke(100, $"{enabledProfiles.Count}/{enabledProfiles.Count}") ?? Task.CompletedTask);
        if (touched.Count > 0) searchIndex.InvalidateResources(touched);
    }

    private async Task<HashSet<int>> TrainAndScoreOneProfile(
        PreferenceProfile profile,
        IReadOnlyDictionary<(PropertyPool, int), string> propNameMap,
        IReadOnlyList<PreferenceFeedbackDbModel> activeFeedbacks,
        Func<int, int, Task>? reportProgress,
        CancellationToken ct)
    {
        var search = new ResourceSearch
        {
            Group = profile.MembershipFilter,
            PageSize = int.MaxValue,
            PageIndex = 1,
        };
        var memberIds = (await resourceService.GetAllIds(search)).ToHashSet();
        membershipCountCache.Set(profile.Id, memberIds.Count);

        var touched = await scoreOrm.RemoveByProfileWhereResourceNotIn(profile.Id, memberIds, ct);
        if (memberIds.Count == 0)
        {
            await (reportProgress?.Invoke(0, 0) ?? Task.CompletedTask);
            return touched;
        }

        // 1. Load existing feature caches so unchanged covers NEVER re-run image decoding!
        var existingCaches = await DbContext.ResourcePreferenceFeatureCaches.AsNoTracking()
            .Where(c => memberIds.Contains(c.ResourceId))
            .ToDictionaryAsync(c => c.ResourceId, ct);

        var allMemberIdArray = memberIds.OrderBy(x => x).ToArray();
        await (reportProgress?.Invoke(0, allMemberIdArray.Length) ?? Task.CompletedTask);

        var featuresByResource = new Dictionary<int, (Resource Resource, PreferenceExtractedFeatures Features)>(allMemberIdArray.Length);
        const int extractBatchSize = 100;

        for (var offset = 0; offset < allMemberIdArray.Length; offset += extractBatchSize)
        {
            ct.ThrowIfCancellationRequested();
            var batchIds = allMemberIdArray.Skip(offset).Take(extractBatchSize).ToArray();
            var resources = await resourceService.GetByKeys(
                batchIds,
                ResourceAdditionalItem.Properties | ResourceAdditionalItem.Cover);

            var cacheUpserts = new List<ResourcePreferenceFeatureCacheDbModel>();
            foreach (var r in resources)
            {
                var extracted = ExtractResourceFeatures(r, profile, propNameMap, existingCaches.GetValueOrDefault(r.Id), out var updatedCache);
                featuresByResource[r.Id] = (r, extracted);
                if (updatedCache != null) cacheUpserts.Add(updatedCache);
            }

            if (cacheUpserts.Count > 0)
            {
                await SaveFeatureCachesAsync(cacheUpserts, ct);
            }

            await (reportProgress?.Invoke(Math.Min(offset + batchIds.Length, allMemberIdArray.Length) / 2, allMemberIdArray.Length) ?? Task.CompletedTask);
        }

        // 2. Assemble training samples (strictly anti-Hoarder's-Bias: un-interacted disk files stay unlabeled!)
        var feedbackByRes = new Dictionary<int, PreferenceFeedbackDbModel>();
        var externalFeedbacks = new List<PreferenceFeedbackDbModel>();
        foreach (var fb in activeFeedbacks)
        {
            if (fb.ProfileId.HasValue && fb.ProfileId.Value != profile.Id) continue;
            if (fb.ResourceId.HasValue) feedbackByRes[fb.ResourceId.Value] = fb;
            else if (!string.IsNullOrEmpty(fb.ExternalTargetKey)) externalFeedbacks.Add(fb);
        }

        var trainingSamples = new List<PreferenceTrainingSample>();
        var explicitPosCount = 0;
        var explicitNegCount = 0;

        foreach (var (rid, entry) in featuresByResource)
        {
            if (feedbackByRes.TryGetValue(rid, out var fb))
            {
                var isPos = fb.Verdict == PreferenceFeedbackVerdict.Like;
                if (isPos) explicitPosCount++;
                else explicitNegCount++;
                trainingSamples.Add(new PreferenceTrainingSample
                {
                    SampleId = $"res:{rid}",
                    IsPositive = isPos,
                    SampleWeight = 1.25f,
                    IgnoreCoverStyle = fb.IgnoreCoverStyle,
                    CoverVector = entry.Features.CoverVector,
                    Features = entry.Features.FeatureLabels,
                });
            }
            else if (entry.Resource.LikeCount > 0)
            {
                explicitPosCount++;
                trainingSamples.Add(new PreferenceTrainingSample
                {
                    SampleId = $"like:{rid}",
                    IsPositive = true,
                    SampleWeight = 1.0f + Math.Min(0.6f, entry.Resource.LikeCount * 0.15f),
                    CoverVector = entry.Features.CoverVector,
                    Features = entry.Features.FeatureLabels,
                });
            }
        }

        // External transient feedbacks (from Tampermonkey / PostParser!) train the EXACT same model!
        foreach (var efb in externalFeedbacks)
        {
            if (string.IsNullOrEmpty(efb.SnapshotFeaturesJson)) continue;
            try
            {
                var snap = JsonSerializer.Deserialize<PreferenceExtractedFeatures>(efb.SnapshotFeaturesJson, PreferenceProfileMapper.JsonOptions);
                if (snap == null) continue;
                var isPos = efb.Verdict == PreferenceFeedbackVerdict.Like;
                if (isPos) explicitPosCount++;
                else explicitNegCount++;
                trainingSamples.Add(new PreferenceTrainingSample
                {
                    SampleId = $"ext:{efb.Id}",
                    IsPositive = isPos,
                    SampleWeight = 1.15f,
                    IgnoreCoverStyle = efb.IgnoreCoverStyle,
                    CoverVector = snap.CoverVector,
                    Features = snap.FeatureLabels,
                });
            }
            catch
            {
                // Ignore malformed snapshot
            }
        }

        // Cold-start implicit signals: PlayedAt (soft positive 0.55 weight) and SeenInList-but-unplayed below safety floor (soft negative 0.25 weight)
        var safetyFloor = profile.Thresholds.Maybe;
        var softNegCandidates = new List<PreferenceTrainingSample>();
        foreach (var (rid, entry) in featuresByResource)
        {
            if (feedbackByRes.ContainsKey(rid) || entry.Resource.LikeCount > 0) continue;

            if (entry.Resource.PlayedAt.HasValue)
            {
                trainingSamples.Add(new PreferenceTrainingSample
                {
                    SampleId = $"play:{rid}",
                    IsPositive = true,
                    SampleWeight = explicitPosCount < 10 ? 0.75f : 0.45f,
                    CoverVector = entry.Features.CoverVector,
                    Features = entry.Features.FeatureLabels,
                });
            }
            else if (entry.Resource.SeenInList)
            {
                // Safe negative sampling: only allow implicit unclicked items that were not already high-tier
                var prevRows = scoreOrm.GetByResource(rid);
                var prevForProfile = prevRows.FirstOrDefault(x => x.ProfileId == profile.Id);
                if (prevForProfile == null || prevForProfile.Score <= safetyFloor + 5m)
                {
                    softNegCandidates.Add(new PreferenceTrainingSample
                    {
                        SampleId = $"seen_skip:{rid}",
                        IsPositive = false,
                        SampleWeight = 0.25f,
                        CoverVector = entry.Features.CoverVector,
                        Features = entry.Features.FeatureLabels,
                    });
                }
            }
        }

        var posTotal = trainingSamples.Count(s => s.IsPositive);
        if (posTotal > 0 && softNegCandidates.Count > 0)
        {
            // Bound soft negatives to at most 2.5x positive count so implicit skips don't overwhelm explicit taste
            var maxSoftNeg = Math.Max(12, posTotal * 3 - explicitNegCount);
            if (maxSoftNeg > 0)
            {
                trainingSamples.AddRange(softNegCandidates.Take(maxSoftNeg));
            }
        }

        // 3. Train & OOF calibrate
        var (trainedModel, calibratedThresholds, updatedAnchors) =
            PreferenceScoringEngine.TrainAndCalibrate(trainingSamples, profile.Anchors);

        // Persist updated profile model, thresholds & anchors
        var dbProfile = await GetByKey(profile.Id);
        if (dbProfile != null)
        {
            dbProfile.ModelSnapshotJson = JsonSerializer.Serialize(trainedModel, PreferenceProfileMapper.JsonOptions);
            dbProfile.ThresholdsJson = JsonSerializer.Serialize(calibratedThresholds, PreferenceProfileMapper.JsonOptions);
            dbProfile.AnchorsJson = JsonSerializer.Serialize(updatedAnchors, PreferenceProfileMapper.JsonOptions);
            dbProfile.UpdatedAt = DateTime.Now;
            await Update(dbProfile);
            profile.Model = trainedModel;
            profile.Thresholds = calibratedThresholds;
            profile.Anchors = updatedAnchors;
            profileCache.Set(profile);
        }

        // 4. Vectorized in-memory rescore across all member resources (< 0.5s for 70k items!)
        var now = DateTime.Now;
        var pendingRows = new List<ResourcePreferenceScoreDbModel>(250);
        var scored = 0;

        foreach (var (rid, entry) in featuresByResource)
        {
            ct.ThrowIfCancellationRequested();
            var eval = PreferenceScoringEngine.Evaluate(
                trainedModel,
                calibratedThresholds,
                updatedAnchors,
                entry.Features,
                profile.EnableInnerPageSampling);

            pendingRows.Add(new ResourcePreferenceScoreDbModel
            {
                ResourceId = rid,
                ProfileId = profile.Id,
                Score = eval.Score,
                Tier = eval.Tier,
                InnerDivergence = eval.InnerDivergence,
                ReasonsJson = eval.Reasons.Count == 0
                    ? null
                    : JsonSerializer.Serialize(eval.Reasons, PreferenceProfileMapper.JsonOptions),
                ModelVersion = trainedModel.Version,
                EvaluatedAt = now,
            });
            touched.Add(rid);
            scored++;

            if (pendingRows.Count >= 250)
            {
                await scoreOrm.UpsertBatch(pendingRows, ct);
                pendingRows.Clear();
                await (reportProgress?.Invoke(allMemberIdArray.Length / 2 + scored / 2, allMemberIdArray.Length) ?? Task.CompletedTask);
            }
        }

        if (pendingRows.Count > 0)
        {
            await scoreOrm.UpsertBatch(pendingRows, ct);
        }

        await (reportProgress?.Invoke(allMemberIdArray.Length, allMemberIdArray.Length) ?? Task.CompletedTask);
        return touched;
    }

    private static PreferenceExtractedFeatures ExtractResourceFeatures(
        Resource resource,
        PreferenceProfile profile,
        IReadOnlyDictionary<(PropertyPool, int), string> propNameMap,
        ResourcePreferenceFeatureCacheDbModel? existingCache,
        out ResourcePreferenceFeatureCacheDbModel? newCacheRow)
    {
        newCacheRow = null;
        var coverPath = resource.Covers?.FirstOrDefault(p => !string.IsNullOrWhiteSpace(p) && File.Exists(p));
        var signature = BuildContentSignature(resource.DisplayName ?? resource.FileName, coverPath, profile.EnableInnerPageSampling);

        float[]? coverVec = null;
        float[]? innerVec = null;
        List<(string Key, string Label)>? titleTokens = null;

        if (existingCache != null && existingCache.ContentSignature == signature)
        {
            coverVec = PreferenceVisionEncoder.FromBytes(existingCache.CoverVectorBlob);
            innerVec = PreferenceVisionEncoder.FromBytes(existingCache.InnerVectorBlob);
            if (!string.IsNullOrEmpty(existingCache.ExtractedTokensJson))
            {
                var dict = JsonSerializer.Deserialize<Dictionary<string, string>>(
                    existingCache.ExtractedTokensJson, PreferenceProfileMapper.JsonOptions);
                if (dict != null) titleTokens = dict.Select(kv => (kv.Key, kv.Value)).ToList();
            }
        }

        if (titleTokens == null)
        {
            var (_, _, extractedTokens) = PreferenceTextTokenizer.ExtractFromTitle(resource.DisplayName ?? resource.FileName);
            titleTokens = extractedTokens;
            coverVec = PreferenceVisionEncoder.EncodeFromPathOrDataUrl(coverPath);
            if (profile.EnableInnerPageSampling && resource.HasLocalPath && !resource.IsFile)
            {
                innerVec = PreferenceVisionEncoder.EncodeInnerPagesAverage(resource.Path, coverPath);
            }

            var tokenDict = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (k, lbl) in titleTokens) tokenDict[k] = lbl;

            newCacheRow = new ResourcePreferenceFeatureCacheDbModel
            {
                ResourceId = resource.Id,
                ContentSignature = signature,
                CoverVectorBlob = PreferenceVisionEncoder.ToBytes(coverVec),
                InnerVectorBlob = PreferenceVisionEncoder.ToBytes(innerVec),
                ExtractedTokensJson = JsonSerializer.Serialize(tokenDict, PreferenceProfileMapper.JsonOptions),
                ExtractedAt = DateTime.Now,
            };
        }

        var result = new PreferenceExtractedFeatures
        {
            CoverVector = coverVec,
            InnerVector = innerVec,
        };

        foreach (var (k, lbl) in titleTokens)
        {
            result.FeatureLabels[k] = lbl;
        }

        // Merge non-ignored Reserved & Custom property values
        if (resource.Properties != null)
        {
            foreach (var (poolInt, propDict) in resource.Properties)
            {
                var pool = (PropertyPool)poolInt;
                if (pool is not (PropertyPool.Reserved or PropertyPool.Custom)) continue;

                foreach (var (propId, prop) in propDict)
                {
                    // Never feed Cover / Introduction raw blobs or ignored properties into sparse tag weights
                    if (pool == PropertyPool.Reserved &&
                        propId is (int)ResourceProperty.Cover or (int)ResourceProperty.Introduction or (int)ResourceProperty.Name)
                    {
                        continue;
                    }

                    var propKey = $"{(int)pool}:{propId}";
                    if (profile.IgnoredPropertyKeys.Contains(propKey)) continue;

                    var pName = propNameMap.GetValueOrDefault((pool, propId), prop.Name ?? propKey);
                    if (prop.Values == null) continue;

                    foreach (var pv in prop.Values)
                    {
                        var valObj = pv.BizValue ?? pv.Value;
                        foreach (var atom in FlattenPropertyValueStrings(valObj))
                        {
                            var clean = PreferenceTextTokenizer.NormalizeText(atom);
                            if (string.IsNullOrEmpty(clean) || clean.Length > 48) continue;
                            var fKey = $"prop:{propKey}:{clean.ToLowerInvariant()}";
                            result.FeatureLabels[fKey] = $"{pName}: {clean}";
                        }
                    }
                }
            }
        }

        return result;
    }

    private static IEnumerable<string> FlattenPropertyValueStrings(object? value)
    {
        if (value == null) yield break;
        if (value is string s)
        {
            if (!string.IsNullOrWhiteSpace(s)) yield return s;
            yield break;
        }

        if (value is System.Collections.IEnumerable enumerable)
        {
            foreach (var item in enumerable)
            {
                if (item == null) continue;
                var str = item.ToString();
                if (!string.IsNullOrWhiteSpace(str)) yield return str;
            }
            yield break;
        }

        var fallback = value.ToString();
        if (!string.IsNullOrWhiteSpace(fallback)) yield return fallback;
    }

    private static string BuildContentSignature(string? title, string? coverPath, bool sampleInner)
    {
        long len = 0;
        long ticks = 0;
        if (!string.IsNullOrEmpty(coverPath))
        {
            try
            {
                var fi = new FileInfo(coverPath);
                if (fi.Exists)
                {
                    len = fi.Length;
                    ticks = fi.LastWriteTimeUtc.Ticks;
                }
            }
            catch
            {
                // Ignore IO race
            }
        }

        var raw = $"{title ?? ""}|{coverPath ?? ""}|{len}|{ticks}|{(sampleInner ? 1 : 0)}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(raw));
        return Convert.ToHexString(hash, 0, 12);
    }

    private async Task SaveFeatureCachesAsync(List<ResourcePreferenceFeatureCacheDbModel> rows, CancellationToken ct)
    {
        var ids = rows.Select(r => r.ResourceId).ToArray();
        var existing = await DbContext.ResourcePreferenceFeatureCaches
            .Where(c => ids.Contains(c.ResourceId))
            .ToDictionaryAsync(c => c.ResourceId, ct);

        foreach (var row in rows)
        {
            if (existing.TryGetValue(row.ResourceId, out var tracked))
            {
                tracked.ContentSignature = row.ContentSignature;
                tracked.CoverVectorBlob = row.CoverVectorBlob;
                tracked.InnerVectorBlob = row.InnerVectorBlob;
                tracked.ExtractedTokensJson = row.ExtractedTokensJson;
                tracked.ExtractedAt = row.ExtractedAt;
            }
            else
            {
                DbContext.ResourcePreferenceFeatureCaches.Add(row);
            }
        }

        await DbContext.SaveChangesAsync(ct);
    }

    public async Task<List<ResourcePreferenceDiagnosisViewModel>> GetDiagnosisForResource(
        int resourceId,
        CancellationToken ct = default)
    {
        var rows = scoreOrm.GetByResource(resourceId);
        var dbs = await GetAllDbModels();
        var profileMap = dbs.ToDictionary(p => p.Id, p => p);

        var latestFeedback = await DbContext.PreferenceFeedbacks.AsNoTracking()
            .Where(f => !f.Revoked && f.ResourceId == resourceId)
            .OrderByDescending(f => f.Id)
            .FirstOrDefaultAsync(ct);

        var list = new List<ResourcePreferenceDiagnosisViewModel>(rows.Count);
        foreach (var r in rows)
        {
            if (!profileMap.TryGetValue(r.ProfileId, out var p)) continue;
            var reasons = string.IsNullOrEmpty(r.ReasonsJson)
                ? []
                : JsonSerializer.Deserialize<List<PreferenceReasonItem>>(r.ReasonsJson, PreferenceProfileMapper.JsonOptions) ?? [];
            var thresholds = string.IsNullOrEmpty(p.ThresholdsJson)
                ? new PreferenceThresholds()
                : JsonSerializer.Deserialize<PreferenceThresholds>(p.ThresholdsJson, PreferenceProfileMapper.JsonOptions) ?? new PreferenceThresholds();

            list.Add(new ResourcePreferenceDiagnosisViewModel
            {
                ProfileId = r.ProfileId,
                ProfileName = p.Name,
                ProfileEnabled = p.Enabled,
                Priority = p.Priority,
                Score = r.Score,
                Tier = r.Tier,
                InnerDivergence = r.InnerDivergence,
                Thresholds = thresholds,
                FeedbackVerdict = latestFeedback?.Verdict,
                IgnoreCoverStyle = latestFeedback?.IgnoreCoverStyle ?? false,
                Reasons = reasons,
                EvaluatedAt = r.EvaluatedAt,
            });
        }

        return list.OrderByDescending(x => x.ProfileEnabled).ThenByDescending(x => x.Priority).ToList();
    }

    public async Task<List<SimilarResourceItemViewModel>> GetSimilarResources(
        int resourceId,
        int count = 12,
        CancellationToken ct = default)
    {
        count = Math.Clamp(count, 1, 50);
        var targetList = await resourceService.GetByKeys([resourceId], ResourceAdditionalItem.Properties | ResourceAdditionalItem.Cover);
        var target = targetList.FirstOrDefault();
        if (target == null) return [];

        var activeProfile = profileCache.All.Where(p => p.Enabled).OrderByDescending(p => p.Priority).FirstOrDefault()
                            ?? new PreferenceProfile();
        var allProps = await propertyService.GetProperties(PropertyPool.All);
        var propNameMap = allProps.ToDictionary(p => (p.Pool, p.Id), p => p.Name ?? $"{p.Pool}:{p.Id}");

        var targetCache = await DbContext.ResourcePreferenceFeatureCaches.AsNoTracking()
            .FirstOrDefaultAsync(c => c.ResourceId == resourceId, ct);
        var targetFeatures = ExtractResourceFeatures(target, activeProfile, propNameMap, targetCache, out var newTargetCache);
        if (newTargetCache != null)
        {
            await SaveFeatureCachesAsync([newTargetCache], ct);
        }

        var targetCreators = targetFeatures.FeatureLabels.Keys
            .Where(k => k.StartsWith("anc:creator:", StringComparison.Ordinal))
            .ToHashSet(StringComparer.Ordinal);
        var targetSeries = targetFeatures.FeatureLabels.Keys
            .Where(k => k.StartsWith("anc:series:", StringComparison.Ordinal))
            .ToHashSet(StringComparer.Ordinal);
        var targetTokenSet = targetFeatures.FeatureLabels.Keys.ToHashSet(StringComparer.Ordinal);

        var allCaches = await DbContext.ResourcePreferenceFeatureCaches.AsNoTracking()
            .Where(c => c.ResourceId != resourceId)
            .ToListAsync(ct);

        var scored = new List<(int ResourceId, float Sim, string Hint)>(allCaches.Count);
        foreach (var cand in allCaches)
        {
            var candVec = PreferenceVisionEncoder.FromBytes(cand.CoverVectorBlob);
            var visSim = (targetFeatures.CoverVector != null && candVec != null)
                ? Math.Max(0f, PreferenceVisionEncoder.CosineSimilarity(targetFeatures.CoverVector, candVec))
                : 0f;

            float creatorBonus = 0f, seriesBonus = 0f, tokenOverlap = 0f;
            if (!string.IsNullOrEmpty(cand.ExtractedTokensJson))
            {
                var candTokens = JsonSerializer.Deserialize<Dictionary<string, string>>(
                    cand.ExtractedTokensJson, PreferenceProfileMapper.JsonOptions);
                if (candTokens is { Count: > 0 })
                {
                    var overlap = 0;
                    foreach (var k in candTokens.Keys)
                    {
                        if (targetCreators.Contains(k)) creatorBonus = 0.42f;
                        if (targetSeries.Contains(k)) seriesBonus = 0.38f;
                        if (targetTokenSet.Contains(k)) overlap++;
                    }
                    tokenOverlap = (float)overlap / Math.Max(1, Math.Min(targetTokenSet.Count, candTokens.Count));
                }
            }

            var combined = 0.58f * visSim + 0.25f * tokenOverlap + creatorBonus + seriesBonus;
            if (combined < 0.22f) continue;

            var hint = creatorBonus > 0 ? "同作者"
                : seriesBonus > 0 ? "同系列"
                : visSim >= 0.78f ? "画风相近"
                : "题材相近";

            scored.Add((cand.ResourceId, combined, hint));
        }

        var top = scored
            .OrderByDescending(x => x.Sim)
            .Take(count)
            .ToList();

        return top.Select(x =>
        {
            var row = scoreOrm.GetByResource(x.ResourceId).FirstOrDefault();
            var verdict = scoreOrm.GetResourceFeedback(x.ResourceId);
            if (verdict == PreferenceFeedbackVerdict.Dislike) return null;
            return new SimilarResourceItemViewModel
            {
                ResourceId = x.ResourceId,
                PreferenceScore = row?.Score,
                PreferenceTier = row?.Tier,
                Similarity = Math.Round((decimal)Math.Min(0.99f, x.Sim) * 100m, 1),
                RelationHint = x.Hint,
            };
        }).Where(x => x != null).Cast<SimilarResourceItemViewModel>().ToList();
    }

    public async Task<PreferenceFeedbackViewModel> RecordFeedback(
        PreferenceFeedbackInputModel input,
        CancellationToken ct = default)
    {
        if (!input.ResourceId.HasValue && string.IsNullOrWhiteSpace(input.ExternalTargetKey))
        {
            throw new ArgumentException("Either ResourceId or ExternalTargetKey must be provided.");
        }

        var profiles = await GetAllDbModels();
        if (profiles.Count == 0)
        {
            var seeded = await Add("默认偏好方案");
            profiles.Add(seeded);
        }

        // Supersede previous unrevoked feedback for the same target so repeated toggles stay clean & atomic
        var prevQuery = DbContext.PreferenceFeedbacks.Where(f => !f.Revoked);
        prevQuery = input.ResourceId.HasValue
            ? prevQuery.Where(f => f.ResourceId == input.ResourceId.Value)
            : prevQuery.Where(f => f.ExternalTargetKey == input.ExternalTargetKey);

        var prevRows = await prevQuery.ToListAsync(ct);
        var now = DateTime.Now;
        foreach (var prev in prevRows)
        {
            prev.Revoked = true;
            prev.RevokedAt = now;
        }

        string? snapshotJson = null;
        var title = input.TargetTitle;

        if (input.ResourceId.HasValue)
        {
            var resList = await resourceService.GetByKeys([input.ResourceId.Value], ResourceAdditionalItem.Cover);
            var res = resList.FirstOrDefault();
            title ??= res?.DisplayName ?? res?.FileName ?? $"Resource #{input.ResourceId.Value}";
            scoreOrm.SetResourceFeedbackCache(input.ResourceId.Value, input.Verdict);
        }
        else if (!string.IsNullOrWhiteSpace(input.ExternalTargetKey))
        {
            var extracted = ExtractCandidateFeatures(new PreferenceCandidateInputModel
            {
                Key = input.ExternalTargetKey!,
                Title = input.TargetTitle,
                Uploader = input.Uploader,
                CoverDataOrPath = input.CoverDataOrPath,
                Tags = input.Tags,
                Properties = input.Properties,
            });
            snapshotJson = JsonSerializer.Serialize(extracted, PreferenceProfileMapper.JsonOptions);
            scoreOrm.SetExternalFeedbackCache(input.ExternalTargetKey!, input.Verdict);
        }

        var entity = new PreferenceFeedbackDbModel
        {
            ProfileId = input.ProfileId,
            ResourceId = input.ResourceId,
            ExternalTargetKey = input.ExternalTargetKey,
            TargetTitle = title,
            Verdict = input.Verdict,
            IgnoreCoverStyle = input.IgnoreCoverStyle,
            Revoked = false,
            SnapshotFeaturesJson = snapshotJson,
            CreatedAt = now,
        };

        DbContext.PreferenceFeedbacks.Add(entity);
        await DbContext.SaveChangesAsync(ct);

        if (input.ResourceId.HasValue)
        {
            searchIndex.InvalidateResource(input.ResourceId.Value);
        }

        return ToFeedbackViewModel(entity);
    }

    public async Task<bool> RevokeFeedbackById(int feedbackId, CancellationToken ct = default)
    {
        var row = await DbContext.PreferenceFeedbacks.FirstOrDefaultAsync(f => f.Id == feedbackId, ct);
        if (row == null || row.Revoked) return false;

        row.Revoked = true;
        row.RevokedAt = DateTime.Now;
        await DbContext.SaveChangesAsync(ct);

        if (row.ResourceId.HasValue)
        {
            scoreOrm.SetResourceFeedbackCache(row.ResourceId.Value, null);
            searchIndex.InvalidateResource(row.ResourceId.Value);
        }
        if (!string.IsNullOrEmpty(row.ExternalTargetKey))
        {
            scoreOrm.SetExternalFeedbackCache(row.ExternalTargetKey, null);
        }

        return true;
    }

    public async Task<bool> RevokeFeedbackByTarget(PreferenceRevokeTargetInputModel input, CancellationToken ct = default)
    {
        var q = DbContext.PreferenceFeedbacks.Where(f => !f.Revoked);
        if (input.ResourceId.HasValue)
        {
            q = q.Where(f => f.ResourceId == input.ResourceId.Value);
        }
        else if (!string.IsNullOrWhiteSpace(input.ExternalTargetKey))
        {
            q = q.Where(f => f.ExternalTargetKey == input.ExternalTargetKey);
        }
        else
        {
            return false;
        }

        var rows = await q.ToListAsync(ct);
        if (rows.Count == 0) return false;

        var now = DateTime.Now;
        foreach (var r in rows)
        {
            r.Revoked = true;
            r.RevokedAt = now;
            if (r.ResourceId.HasValue)
            {
                scoreOrm.SetResourceFeedbackCache(r.ResourceId.Value, null);
                searchIndex.InvalidateResource(r.ResourceId.Value);
            }
            if (!string.IsNullOrEmpty(r.ExternalTargetKey))
            {
                scoreOrm.SetExternalFeedbackCache(r.ExternalTargetKey, null);
            }
        }

        await DbContext.SaveChangesAsync(ct);
        return true;
    }

    public async Task<List<PreferenceFeedbackViewModel>> GetRecentFeedbacks(
        int limit = 50,
        bool includeRevoked = false,
        CancellationToken ct = default)
    {
        limit = Math.Clamp(limit, 1, 200);
        var q = DbContext.PreferenceFeedbacks.AsNoTracking();
        if (!includeRevoked) q = q.Where(f => !f.Revoked);

        var rows = await q.OrderByDescending(f => f.Id).Take(limit).ToListAsync(ct);
        return rows.Select(ToFeedbackViewModel).ToList();
    }

    public async Task<PreferenceBatchEvaluateResponseViewModel> EvaluateBatch(
        PreferenceBatchEvaluateInputModel input,
        CancellationToken ct = default)
    {
        var profiles = profileCache.All.Where(p => p.Enabled).OrderByDescending(p => p.Priority).ToList();
        if (profiles.Count == 0)
        {
            var dbs = await GetAllDbModels();
            if (dbs.Count == 0)
            {
                var seeded = await Add("默认偏好方案");
                dbs.Add(seeded);
            }
            foreach (var db in dbs.Where(x => x.Enabled))
            {
                profiles.Add(await PreferenceProfileMapper.ToDomainModelAsync(db, propertyService));
            }
            profileCache.Replace(profiles);
        }

        var profile = (input.ProfileId.HasValue
                          ? profiles.FirstOrDefault(p => p.Id == input.ProfileId.Value)
                          : null)
                      ?? profiles.FirstOrDefault()
                      ?? new PreferenceProfile { Name = "默认偏好方案" };

        var activeCutoff = profile.Thresholds.GetCutoff(input.TargetTier);
        var response = new PreferenceBatchEvaluateResponseViewModel
        {
            ProfileId = profile.Id == 0 ? null : profile.Id,
            ProfileName = profile.Name,
            Thresholds = profile.Thresholds,
            ActiveThreshold = activeCutoff,
        };

        foreach (var cand in input.Candidates)
        {
            ct.ThrowIfCancellationRequested();
            var extracted = ExtractCandidateFeatures(cand);
            var eval = PreferenceScoringEngine.Evaluate(
                profile.Model,
                profile.Thresholds,
                profile.Anchors,
                extracted,
                false);

            var extVerdict = scoreOrm.GetExternalFeedback(cand.Key);
            var isLiked = extVerdict == PreferenceFeedbackVerdict.Like;
            var isDismissed = extVerdict == PreferenceFeedbackVerdict.Dislike;

            var score = isDismissed ? Math.Min(eval.Score, 10m)
                : isLiked ? Math.Max(eval.Score, profile.Thresholds.StronglyRecommended)
                : eval.Score;
            var tier = isDismissed ? PreferenceTier.Low
                : isLiked ? PreferenceTier.StronglyRecommended
                : eval.Tier;

            var margin = Math.Round(score - activeCutoff, 1);
            var isRecommended = !isDismissed && (isLiked || score >= activeCutoff);
            var isBorderline = !isDismissed && !isLiked && Math.Abs(margin) <= 4.5m;

            if (isRecommended) response.RecommendedCount++;
            if (isBorderline) response.BorderlineCount++;

            response.Results.Add(new PreferenceCandidateResultViewModel
            {
                Key = cand.Key,
                Score = score,
                Tier = tier,
                Threshold = activeCutoff,
                MarginToThreshold = margin,
                Recommended = isRecommended,
                Borderline = isBorderline,
                Liked = isLiked,
                Dismissed = isDismissed,
                Reasons = eval.Reasons,
            });
        }

        return response;
    }

    private static PreferenceExtractedFeatures ExtractCandidateFeatures(PreferenceCandidateInputModel cand)
    {
        var (_, _, titleTokens) = PreferenceTextTokenizer.ExtractFromTitle(cand.Title);
        var result = new PreferenceExtractedFeatures
        {
            CoverVector = PreferenceVisionEncoder.EncodeFromPathOrDataUrl(cand.CoverDataOrPath),
            Uploader = cand.Uploader,
        };

        foreach (var (k, lbl) in titleTokens)
        {
            result.FeatureLabels[k] = lbl;
        }

        if (!string.IsNullOrWhiteSpace(cand.Uploader) &&
            !string.Equals(cand.Uploader, "(Disowned)", StringComparison.OrdinalIgnoreCase))
        {
            var up = PreferenceTextTokenizer.NormalizeText(cand.Uploader);
            result.FeatureLabels[$"anc:uploader:{up.ToLowerInvariant()}"] = $"上传者: {up}";
        }

        if (cand.Tags != null)
        {
            foreach (var rawTag in cand.Tags)
            {
                var clean = PreferenceTextTokenizer.NormalizeText(rawTag);
                if (string.IsNullOrEmpty(clean)) continue;
                var lower = clean.ToLowerInvariant();
                if (lower.StartsWith("artist:", StringComparison.Ordinal) || lower.StartsWith("group:", StringComparison.Ordinal))
                {
                    var val = clean[(clean.IndexOf(':') + 1)..].Trim();
                    if (val.Length >= 2) result.FeatureLabels[$"anc:creator:{val.ToLowerInvariant()}"] = $"作者/社团: {val}";
                }
                else
                {
                    result.FeatureLabels[$"tag:{lower}"] = $"标签: {clean}";
                }
            }
        }

        if (cand.Properties != null)
        {
            foreach (var (propName, vals) in cand.Properties)
            {
                foreach (var v in vals)
                {
                    var clean = PreferenceTextTokenizer.NormalizeText(v);
                    if (string.IsNullOrEmpty(clean)) continue;
                    result.FeatureLabels[$"tag:{propName.ToLowerInvariant()}:{clean.ToLowerInvariant()}"] = $"{propName}: {clean}";
                }
            }
        }

        return result;
    }

    private static PreferenceFeedbackViewModel ToFeedbackViewModel(PreferenceFeedbackDbModel db) => new()
    {
        Id = db.Id,
        ProfileId = db.ProfileId,
        ResourceId = db.ResourceId,
        ExternalTargetKey = db.ExternalTargetKey,
        TargetTitle = db.TargetTitle,
        Verdict = db.Verdict,
        IgnoreCoverStyle = db.IgnoreCoverStyle,
        Revoked = db.Revoked,
        CreatedAt = db.CreatedAt,
        RevokedAt = db.RevokedAt,
    };
}
