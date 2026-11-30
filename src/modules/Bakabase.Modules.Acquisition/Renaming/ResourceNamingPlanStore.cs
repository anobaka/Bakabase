using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace Bakabase.Modules.Acquisition.Renaming;

internal sealed record NamingGroup(ResourceNamingItem View, IReadOnlyList<NamingSource> Sources, int? ManagedId = null,
    ResourceNamingSuggestion? Suggestion = null, IReadOnlyDictionary<string, string>? RelativePaths = null,
    string? ExistingTarget = null, IReadOnlyList<string>? AuthorityPaths = null);
internal sealed record NamingPlan(string Root, Dictionary<string, NamingGroup> Groups, Dictionary<string, NamingSource> Entries);
internal sealed record NamingMove(string From, string To, string? Staged, bool Directory);

/// <summary>Only server-issued preview IDs can authorize their captured source groups.
/// A write-ahead manifest survives process termination and records every possible location.</summary>
public sealed class ResourceNamingPlanStore(string journalDirectory) : IDisposable
{
    private readonly MemoryCache _previews = new(new MemoryCacheOptions { SizeLimit = 100_000 });
    internal SemaphoreSlim ApplyGate { get; } = new(1, 1);

    internal void Save(string id, NamingPlan plan)
    {
        var entries = plan.Groups.Values.Sum(g => (long)g.Sources.Count + 1);
        if (entries > 100_000) throw new ArgumentException("The selection is too large. Scan a smaller folder.");
        _previews.Set(id, plan, new MemoryCacheEntryOptions()
            .SetSize(Math.Max(1, entries)).SetAbsoluteExpiration(TimeSpan.FromHours(4)));
        if (!_previews.TryGetValue(id, out _))
            throw new InvalidOperationException("The preview cache is full. Scan a smaller folder.");
    }

    internal NamingPlan Get(string id) =>
        _previews.TryGetValue<NamingPlan>(id, out var plan) && plan != null
            ? plan : throw new ArgumentException("RN_PLAN");

    internal void Forget(string id) => _previews.Remove(id);

    internal void Record(string planId, string root, string groupId, string target, IReadOnlyList<NamingMove> moves)
    {
        Directory.CreateDirectory(journalDirectory);
        var path = Path.Combine(journalDirectory, $"{planId}-{groupId}.json");
        using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.Read);
        JsonSerializer.Serialize(file, new { Root = root, Target = target, Moves = moves, Created = DateTimeOffset.UtcNow },
            new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true });
        file.Flush(true);
    }

    public void Dispose()
    {
        _previews.Dispose();
        ApplyGate.Dispose();
    }
}
