using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Extensions;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Business.Components.Resolvers;
using Bootstrap.Components.Orm;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Newtonsoft.Json;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>
/// Matches stored resources against the current definitions without walking the filesystem.
/// A resource's historical source link and effects can survive a mark edit or deletion.
/// </summary>
internal sealed class ResourceMarkCoverage(ILogger<ResourceMarkCoverage> logger)
{
    private sealed record Definition(int Id, string Path, string ConfigJson);

    private readonly object _gate = new();
    private Definition[] _marks = [];
    private ExtensionGroupDbModel[] _groups = [];
    private Func<string?, bool, bool> _matches = (_, _) => false;

    public async Task<Func<string?, bool, bool>> ReadAsync(IServiceProvider services, CancellationToken ct = default)
    {
        // Ordinary resource reads already have these definitions in the ORM cache.
        // The same reader fetches committed rows inside a metadata export's persisted scope.
        ct.ThrowIfCancellationRequested();
        var markRows = await services.GetRequiredService<FullMemoryCacheResourceService<BakabaseDbContext, PathMarkDbModel, int>>()
            .GetAll(null, false);
        var marks = markRows.Where(m => m.Type == PathMarkType.Resource && !m.IsDeleted &&
                m.SyncStatus != PathMarkSyncStatus.PendingDelete)
            .OrderBy(m => m.Id).Select(m => new Definition(m.Id, m.Path, m.ConfigJson)).ToArray();
        var groups = marks.Length == 0 ? [] : (await services
            .GetRequiredService<FullMemoryCacheResourceService<BakabaseDbContext, ExtensionGroupDbModel, int>>()
            .GetAll(null, false)).OrderBy(g => g.Id).ToArray();
        lock (_gate)
        {
            if (_marks.SequenceEqual(marks) && _groups.SequenceEqual(groups)) return _matches;
            var extensions = groups.ToDictionary(g => g.Id, g => g.ToDomainModel());
            var configs = new List<(Definition Mark, ResourceMarkConfig Config)>();
            foreach (var mark in marks)
            {
                try { configs.Add((mark, ResourceMarkRules.Resolve(mark.Id, mark.ConfigJson, extensions))); }
                catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException)
                {
                    logger.LogWarning(ex, "Ignoring invalid resource mark {MarkId} in coverage", mark.Id);
                }
            }

            var boundaries = configs.Where(x => x.Config.IsResourceBoundary).Select(x => x.Mark.Path).ToArray();
            var rules = new List<Func<string, bool, bool>>();
            foreach (var (mark, config) in configs)
            {
                try { rules.Add(ResourceMarkPathMatcher.Create(mark.Path, config, boundaries)); }
                catch (ArgumentException ex)
                {
                    logger.LogWarning(ex, "Ignoring invalid matching rule for resource mark {MarkId}", mark.Id);
                }
            }
            _marks = marks;
            _groups = groups;
            _matches = (path, isFile) => !string.IsNullOrEmpty(path) && rules.Any(rule => rule(path, isFile));
            return _matches;
        }
    }
}
