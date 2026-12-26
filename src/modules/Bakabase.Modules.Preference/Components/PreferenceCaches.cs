using System.Collections.Concurrent;
using Bakabase.Abstractions.Components.Events;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Preference.Abstractions;
using Bakabase.Modules.Preference.Models;
using Bakabase.Modules.Preference.Models.Db;
using Bakabase.Modules.Preference.Services;
using Bootstrap.Components.Orm;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.Preference.Components;

public sealed class PreferenceProfileCache
{
    private volatile Dictionary<int, PreferenceProfile> _byId = new();

    public PreferenceProfile? Find(int id) => _byId.GetValueOrDefault(id);

    public IReadOnlyCollection<PreferenceProfile> All => _byId.Values;

    public void Set(PreferenceProfile profile)
    {
        var copy = new Dictionary<int, PreferenceProfile>(_byId) { [profile.Id] = profile };
        _byId = copy;
    }

    public void Remove(int id)
    {
        var copy = new Dictionary<int, PreferenceProfile>(_byId);
        copy.Remove(id);
        _byId = copy;
    }

    public void Replace(IEnumerable<PreferenceProfile> profiles)
    {
        _byId = profiles.ToDictionary(p => p.Id, p => p);
    }
}

public sealed class PreferenceMembershipCountCache
{
    private readonly ConcurrentDictionary<int, int> _counts = new();

    public int? Get(int profileId) => _counts.TryGetValue(profileId, out var c) ? c : null;

    public void Set(int profileId, int count) => _counts[profileId] = count;

    public void Remove(int profileId) => _counts.TryRemove(profileId, out _);
}

public sealed class ResourcePreferenceOrm<TDbContext>(IServiceScopeFactory scopeFactory)
    where TDbContext : DbContext, IPreferenceDbContext
{
    private readonly ConcurrentDictionary<int, ConcurrentDictionary<int, ResourcePreferenceScoreDbModel>> _byResource = new();
    private readonly ConcurrentDictionary<int, PreferenceFeedbackVerdict> _feedbackByResource = new();
    private readonly ConcurrentDictionary<string, PreferenceFeedbackVerdict> _feedbackByExternalKey = new(StringComparer.Ordinal);

    public async Task PreloadAsync(CancellationToken ct = default)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
        var rows = await db.ResourcePreferenceScores.AsNoTracking().ToListAsync(ct);
        _byResource.Clear();
        foreach (var row in rows)
        {
            var inner = _byResource.GetOrAdd(row.ResourceId, _ => new ConcurrentDictionary<int, ResourcePreferenceScoreDbModel>());
            inner[row.ProfileId] = row;
        }

        var feedbacks = await db.PreferenceFeedbacks.AsNoTracking()
            .Where(f => !f.Revoked)
            .OrderBy(f => f.Id)
            .ToListAsync(ct);
        _feedbackByResource.Clear();
        _feedbackByExternalKey.Clear();
        foreach (var f in feedbacks)
        {
            if (f.ResourceId.HasValue) _feedbackByResource[f.ResourceId.Value] = f.Verdict;
            if (!string.IsNullOrEmpty(f.ExternalTargetKey)) _feedbackByExternalKey[f.ExternalTargetKey] = f.Verdict;
        }
    }

    public IReadOnlyList<ResourcePreferenceScoreDbModel> GetByResource(int resourceId) =>
        _byResource.TryGetValue(resourceId, out var map) ? map.Values.ToList() : [];

    public PreferenceFeedbackVerdict? GetResourceFeedback(int resourceId) =>
        _feedbackByResource.TryGetValue(resourceId, out var v) ? v : null;

    public PreferenceFeedbackVerdict? GetExternalFeedback(string externalKey) =>
        _feedbackByExternalKey.TryGetValue(externalKey, out var v) ? v : null;

    public void SetResourceFeedbackCache(int resourceId, PreferenceFeedbackVerdict? verdict)
    {
        if (verdict.HasValue) _feedbackByResource[resourceId] = verdict.Value;
        else _feedbackByResource.TryRemove(resourceId, out _);
    }

    public void SetExternalFeedbackCache(string externalKey, PreferenceFeedbackVerdict? verdict)
    {
        if (string.IsNullOrEmpty(externalKey)) return;
        if (verdict.HasValue) _feedbackByExternalKey[externalKey] = verdict.Value;
        else _feedbackByExternalKey.TryRemove(externalKey, out _);
    }

    public HashSet<int> GetAllScoredResourceIds() => _byResource.Keys.ToHashSet();

    public async Task UpsertBatch(IReadOnlyList<ResourcePreferenceScoreDbModel> rows, CancellationToken ct = default)
    {
        if (rows.Count == 0) return;
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TDbContext>();

        var profileIds = rows.Select(r => r.ProfileId).Distinct().ToArray();
        var resourceIds = rows.Select(r => r.ResourceId).Distinct().ToArray();

        var existing = await db.ResourcePreferenceScores
            .Where(r => profileIds.Contains(r.ProfileId) && resourceIds.Contains(r.ResourceId))
            .ToDictionaryAsync(r => (r.ResourceId, r.ProfileId), ct);

        foreach (var row in rows)
        {
            if (existing.TryGetValue((row.ResourceId, row.ProfileId), out var tracked))
            {
                tracked.Score = row.Score;
                tracked.Tier = row.Tier;
                tracked.InnerDivergence = row.InnerDivergence;
                tracked.ReasonsJson = row.ReasonsJson;
                tracked.ModelVersion = row.ModelVersion;
                tracked.EvaluatedAt = row.EvaluatedAt;
            }
            else
            {
                db.ResourcePreferenceScores.Add(row);
            }

            var inner = _byResource.GetOrAdd(row.ResourceId, _ => new ConcurrentDictionary<int, ResourcePreferenceScoreDbModel>());
            inner[row.ProfileId] = row;
        }

        await db.SaveChangesAsync(ct);
    }

    public async Task<HashSet<int>> RemoveByProfile(int profileId, CancellationToken ct = default)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
        var rows = await db.ResourcePreferenceScores.Where(r => r.ProfileId == profileId).ToListAsync(ct);
        var touched = new HashSet<int>();
        if (rows.Count > 0)
        {
            db.ResourcePreferenceScores.RemoveRange(rows);
            await db.SaveChangesAsync(ct);
        }

        foreach (var (rid, inner) in _byResource)
        {
            if (inner.TryRemove(profileId, out _)) touched.Add(rid);
        }

        return touched;
    }

    public async Task<HashSet<int>> RemoveByProfileWhereResourceNotIn(
        int profileId,
        HashSet<int> memberIds,
        CancellationToken ct = default)
    {
        var toRemoveIds = new List<int>();
        foreach (var (rid, inner) in _byResource)
        {
            if (!memberIds.Contains(rid) && inner.ContainsKey(profileId))
            {
                toRemoveIds.Add(rid);
            }
        }

        if (toRemoveIds.Count == 0) return [];

        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
        await db.ResourcePreferenceScores
            .Where(r => r.ProfileId == profileId && toRemoveIds.Contains(r.ResourceId))
            .ExecuteDeleteAsync(ct);

        var touched = new HashSet<int>(toRemoveIds.Count);
        foreach (var rid in toRemoveIds)
        {
            if (_byResource.TryGetValue(rid, out var inner) && inner.TryRemove(profileId, out _))
            {
                touched.Add(rid);
            }
        }

        return touched;
    }

    public async Task RemoveResourcesAsync(IReadOnlyCollection<int> resourceIds, CancellationToken ct = default)
    {
        if (resourceIds.Count == 0) return;
        foreach (var rid in resourceIds)
        {
            _byResource.TryRemove(rid, out _);
            _feedbackByResource.TryRemove(rid, out _);
        }

        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
        await db.ResourcePreferenceScores.Where(r => resourceIds.Contains(r.ResourceId)).ExecuteDeleteAsync(ct);
        await db.ResourcePreferenceFeatureCaches.Where(r => resourceIds.Contains(r.ResourceId)).ExecuteDeleteAsync(ct);
    }
}

internal sealed class PreferenceAggregateReader<TDbContext>(
    ResourcePreferenceOrm<TDbContext> orm,
    PreferenceProfileCache profileCache,
    IServiceScopeFactory scopeFactory) : IResourcePreferenceReader
    where TDbContext : DbContext, IPreferenceDbContext
{
    public ResourcePreferenceSnapshot? GetAggregatedPreference(int resourceId)
    {
        if (PersistedReadScope.IsActive)
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
            var scores = (from row in db.ResourcePreferenceScores.AsNoTracking()
                join profile in db.PreferenceProfiles.AsNoTracking() on row.ProfileId equals profile.Id
                where row.ResourceId == resourceId && profile.Enabled
                select new { profile.Priority, row.Score, row.Tier, row.InnerDivergence }).ToList();
            var persistedVerdict = db.PreferenceFeedbacks.AsNoTracking()
                .Where(f => !f.Revoked && f.ResourceId == resourceId)
                .OrderByDescending(f => f.Id)
                .Select(f => (PreferenceFeedbackVerdict?)f.Verdict)
                .FirstOrDefault();
            if (scores.Count == 0)
            {
                return AggregateWithoutScore(persistedVerdict);
            }
            var top = scores.OrderByDescending(x => x.Priority).ThenByDescending(x => x.Score).First();
            return AggregateWithScore(top.Score, top.Tier, top.InnerDivergence, persistedVerdict);
        }

        var rows = orm.GetByResource(resourceId);
        var verdict = orm.GetResourceFeedback(resourceId);
        if (rows.Count == 0)
        {
            return AggregateWithoutScore(verdict);
        }

        ResourcePreferenceScoreDbModel? best = null;
        var bestPriority = int.MinValue;
        foreach (var row in rows)
        {
            var profile = profileCache.Find(row.ProfileId);
            if (profile is null || !profile.Enabled) continue;

            if (best is null || profile.Priority > bestPriority ||
                (profile.Priority == bestPriority && row.Score > best.Score))
            {
                bestPriority = profile.Priority;
                best = row;
            }
        }

        if (best is null)
        {
            return AggregateWithoutScore(verdict);
        }

        return AggregateWithScore(best.Score, best.Tier, best.InnerDivergence, verdict);
    }

    private static ResourcePreferenceSnapshot? AggregateWithoutScore(PreferenceFeedbackVerdict? verdict) =>
        verdict switch
        {
            PreferenceFeedbackVerdict.Dislike => new ResourcePreferenceSnapshot(5m, PreferenceTier.Low, true, false),
            PreferenceFeedbackVerdict.Like => new ResourcePreferenceSnapshot(92m, PreferenceTier.StronglyRecommended, false, false),
            _ => null
        };

    private static ResourcePreferenceSnapshot AggregateWithScore(
        decimal score,
        PreferenceTier tier,
        bool innerDivergence,
        PreferenceFeedbackVerdict? verdict)
    {
        var isDismissed = verdict == PreferenceFeedbackVerdict.Dislike;
        var finalTier = isDismissed
            ? PreferenceTier.Low
            : verdict == PreferenceFeedbackVerdict.Like && tier < PreferenceTier.Recommended
                ? PreferenceTier.StronglyRecommended
                : tier;
        var finalScore = isDismissed ? Math.Min(score, 10m) : score;
        return new ResourcePreferenceSnapshot(finalScore, finalTier, isDismissed, innerDivergence);
    }
}

internal sealed class PreferenceCacheWarmer<TDbContext>(
    IServiceScopeFactory scopeFactory,
    PreferenceProfileCache profileCache,
    ResourcePreferenceOrm<TDbContext> orm,
    PreferenceEventSubscriber<TDbContext> subscriber) : IPreferenceCacheWarmer
    where TDbContext : DbContext, IPreferenceDbContext
{
    public async Task WarmAsync(CancellationToken ct = default)
    {
        subscriber.EnsureSubscribed();
        using var scope = scopeFactory.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<IPreferenceService>();
        var dbs = await service.GetAllDbModels();
        var propertyService = scope.ServiceProvider.GetRequiredService<Bakabase.Modules.Property.Abstractions.Services.IPropertyService>();
        var profiles = new List<PreferenceProfile>(dbs.Count);
        foreach (var db in dbs)
        {
            profiles.Add(await PreferenceProfileMapper.ToDomainModelAsync(db, propertyService));
        }
        profileCache.Replace(profiles);
        await orm.PreloadAsync(ct);
    }
}

internal sealed class PreferenceEventSubscriber<TDbContext>(
    IResourceDataChangeEvent events,
    ResourcePreferenceOrm<TDbContext> orm,
    IServiceScopeFactory scopeFactory,
    IResourceSearchIndexService searchIndex)
    where TDbContext : DbContext, IPreferenceDbContext
{
    private int _subscribed;

    public void EnsureSubscribed()
    {
        if (Interlocked.Exchange(ref _subscribed, 1) == 1) return;

        events.OnResourceRemoved += args =>
        {
            if (args.ResourceIds.Count > 0)
            {
                _ = Task.Run(() => orm.RemoveResourcesAsync(args.ResourceIds));
            }
        };

        events.OnResourceDataChanged += args =>
        {
            if (args.Patches == null) return;
            var likedIds = args.Patches
                .Where(kv => kv.Value.LikeCount is > 0)
                .Select(kv => kv.Key)
                .ToArray();
            if (likedIds.Length == 0) return;

            // Clicking the native Like thumbs-up button automatically clears any prior "Not Interested" mark!
            _ = Task.Run(async () =>
            {
                try
                {
                    using var scope = scopeFactory.CreateScope();
                    var db = scope.ServiceProvider.GetRequiredService<TDbContext>();
                    var dislikes = await db.PreferenceFeedbacks
                        .Where(f => !f.Revoked && f.ResourceId != null && likedIds.Contains(f.ResourceId.Value) &&
                                    f.Verdict == PreferenceFeedbackVerdict.Dislike)
                        .ToListAsync();
                    if (dislikes.Count > 0)
                    {
                        var now = DateTime.Now;
                        foreach (var d in dislikes)
                        {
                            d.Revoked = true;
                            d.RevokedAt = now;
                            orm.SetResourceFeedbackCache(d.ResourceId!.Value, null);
                        }
                        await db.SaveChangesAsync();
                        searchIndex.InvalidateResources(likedIds);
                    }
                }
                catch
                {
                    // Best-effort background sync
                }
            });
        };
    }
}
