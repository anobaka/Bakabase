using System.Collections.Frozen;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Models.Db;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Bakabase.Modules.PluginHost.Registry;

/// <summary>
/// Persists and caches bidirectional mappings between canonical namespaced plugin IDs
/// (<c>{publisher}.{slug}</c>) and integer SQLite slot IDs (<see cref="ProviderSlotKind"/>),
/// plus instance-level <see cref="ProviderSlotKind.PropertyValueScope"/> activation and user custom scopes.
/// </summary>
public sealed class ProviderSlotRegistry<TDbContext> : IProviderSlotRegistry, IDisposable
    where TDbContext : DbContext
{
    public const int ManualScopeSlotId = 0;

    private sealed record BuiltinSeed(ProviderSlotKind Kind, int SlotId, string CanonicalId, string DisplayName);

    // Strictly neutral core capabilities; zero sensitive third-party literals exist here.
    private static readonly BuiltinSeed[] BuiltinSeeds =
    [
        new(ProviderSlotKind.PropertyValueScope, ManualScopeSlotId, "core.manual", "Manual"),
        new(ProviderSlotKind.PropertyValueScope, 1, "core.synchronization", "Synchronization"),
        new(ProviderSlotKind.PropertyValueScope, 1000, "core.bakabase", "Bakabase"),
        new(ProviderSlotKind.PropertyValueScope, 1004, "core.regex", "Regex"),
        new(ProviderSlotKind.PropertyValueScope, 1005, "core.kodi", "Kodi"),
        new(ProviderSlotKind.PropertyValueScope, 1006, "core.tmdb", "TMDB"),
        new(ProviderSlotKind.PropertyValueScope, 1008, "core.ai", "AI"),
        new(ProviderSlotKind.PropertyValueScope, 1009, "core.steam", "Steam"),

        new(ProviderSlotKind.Enhancer, 1, "core.bakabase", "Bakabase"),
        new(ProviderSlotKind.Enhancer, 5, "core.regex", "Regex"),
        new(ProviderSlotKind.Enhancer, 6, "core.kodi", "Kodi"),
        new(ProviderSlotKind.Enhancer, 7, "core.tmdb", "TMDB"),
        new(ProviderSlotKind.Enhancer, 9, "core.ai", "AI"),

        new(ProviderSlotKind.ResourceSource, 1, "core.path-mark", "PathMark"),
        new(ProviderSlotKind.ResourceSource, 2, "core.steam", "Steam"),
        new(ProviderSlotKind.ResourceSource, 5, "core.aigc", "AIGC"),

        new(ProviderSlotKind.ThirdParty, 11, "core.tmdb", "TMDB"),
        new(ProviderSlotKind.ThirdParty, 12, "core.steam", "Steam")
    ];

    private sealed record Snapshot(
        IReadOnlyList<ProviderSlotEntry> All,
        IReadOnlyList<ProviderSlotEntry> EnabledValueScopes,
        FrozenDictionary<(ProviderSlotKind Kind, int SlotId), ProviderSlotEntry> BySlot,
        FrozenDictionary<(ProviderSlotKind Kind, string PluginId), ProviderSlotEntry> ByPlugin);

    private readonly IServiceScopeFactory? _scopeFactory;
    private readonly IDbContextFactory<TDbContext>? _dbFactory;
    private readonly SemaphoreSlim _gate = new(1, 1);
    private HashSet<string> _activePluginIds = new(StringComparer.Ordinal);
    private HashSet<string> _managedPluginIds = new(StringComparer.Ordinal);
    private volatile Snapshot _snapshot = CreateEmptySnapshot();

    [ActivatorUtilitiesConstructor]
    public ProviderSlotRegistry(IServiceScopeFactory scopeFactory)
    {
        ArgumentNullException.ThrowIfNull(scopeFactory);
        _scopeFactory = scopeFactory;
    }

    public ProviderSlotRegistry(IDbContextFactory<TDbContext> dbFactory)
    {
        ArgumentNullException.ThrowIfNull(dbFactory);
        _dbFactory = dbFactory;
    }

    public void Dispose() => _gate.Dispose();

    private async ValueTask<DbLease> OpenDbAsync(CancellationToken ct)
    {
        if (_scopeFactory != null)
        {
            var scope = _scopeFactory.CreateAsyncScope();
            return new DbLease(scope.ServiceProvider.GetRequiredService<TDbContext>(), scope, ownsContext: false);
        }

        var db = await _dbFactory!.CreateDbContextAsync(ct);
        return new DbLease(db, scope: default, ownsContext: true);
    }

    private readonly struct DbLease(TDbContext context, AsyncServiceScope scope, bool ownsContext) : IAsyncDisposable
    {
        public TDbContext Context { get; } = context;

        public async ValueTask DisposeAsync()
        {
            if (ownsContext)
            {
                await Context.DisposeAsync();
            }
            else
            {
                await scope.DisposeAsync();
            }
        }
    }

    public async Task InitializeAsync(CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);
            var existingByKey = rows.ToDictionary(r => (r.Kind, r.SlotId));
            var now = DateTime.UtcNow;
            var changed = false;

            foreach (var seed in BuiltinSeeds)
            {
                if (!existingByKey.TryGetValue((seed.Kind, seed.SlotId), out var existing))
                {
                    var added = new ProviderSlotDbModel
                    {
                        Kind = seed.Kind,
                        SlotId = seed.SlotId,
                        PluginId = seed.CanonicalId,
                        DisplayName = seed.DisplayName,
                        IsBuiltin = true,
                        IsEnabled = true,
                        IsUserCustom = false,
                        CreatedAt = now,
                        UpdatedAt = now
                    };
                    set.Add(added);
                    rows.Add(added);
                    changed = true;
                }
                else if (!existing.IsBuiltin || existing.PluginId != seed.CanonicalId ||
                         (seed is { Kind: ProviderSlotKind.PropertyValueScope, SlotId: ManualScopeSlotId } && !existing.IsEnabled))
                {
                    existing.PluginId = seed.CanonicalId;
                    existing.DisplayName = seed.DisplayName;
                    existing.IsBuiltin = true;
                    if (seed is { Kind: ProviderSlotKind.PropertyValueScope, SlotId: ManualScopeSlotId })
                    {
                        existing.IsEnabled = true;
                    }

                    existing.UpdatedAt = now;
                    changed = true;
                }
            }

            if (changed)
            {
                await db.SaveChangesAsync(ct);
            }

            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
        }
        finally
        {
            _gate.Release();
        }
    }

    public IReadOnlyList<ProviderSlotEntry> GetAllSlots(ProviderSlotKind? kind = null)
    {
        var all = _snapshot.All;
        return kind == null ? all : all.Where(s => s.Kind == kind.Value).ToList();
    }

    public IReadOnlyList<ProviderSlotEntry> GetEnabledValueScopes() => _snapshot.EnabledValueScopes;

    public ProviderSlotEntry ResolveBySlotId(ProviderSlotKind kind, int slotId)
    {
        if (_snapshot.BySlot.TryGetValue((kind, slotId), out var entry))
        {
            return entry;
        }

        // Unbound historical slot fallback: preserves pre-existing user data in read-only mode
        // even before the corresponding plugin has been installed.
        var fallbackLabel = $"#{slotId}";
        return new ProviderSlotEntry(
            Kind: kind,
            SlotId: slotId,
            PluginId: null,
            DisplayName: fallbackLabel,
            EffectiveDisplayName: fallbackLabel,
            IsBuiltin: false,
            IsLegacySlot: ProviderSlotRanges.IsLegacySlotRange(slotId),
            IsActive: false,
            IsUnboundLegacy: true,
            IsEnabled: true,
            IsUserCustom: false);
    }

    public ProviderSlotEntry? TryGetByPluginId(ProviderSlotKind kind, string pluginId) =>
        string.IsNullOrWhiteSpace(pluginId)
            ? null
            : _snapshot.ByPlugin.GetValueOrDefault((kind, pluginId.Trim()));

    public async Task<IReadOnlyList<ProviderSlotEntry>> EnsurePluginSlotsAsync(
        PluginManifest manifest,
        PluginCapabilityFlags capabilities,
        bool isBuiltIn = false,
        CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(manifest.Id);
        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);
            var now = DateTime.UtcNow;
            var changed = false;

            var neededKinds = new HashSet<ProviderSlotKind>();
            if ((capabilities & PluginCapabilityFlags.Enhancer) != 0)
            {
                neededKinds.Add(ProviderSlotKind.Enhancer);
                neededKinds.Add(ProviderSlotKind.PropertyValueScope);
            }

            if ((capabilities & PluginCapabilityFlags.PlatformHoldings) != 0)
            {
                neededKinds.Add(ProviderSlotKind.ResourceSource);
                neededKinds.Add(ProviderSlotKind.PropertyValueScope);
            }

            if ((capabilities & (PluginCapabilityFlags.AuthHttp |
                                 PluginCapabilityFlags.IdentityLookup |
                                 PluginCapabilityFlags.Downloader |
                                 PluginCapabilityFlags.Subscription |
                                 PluginCapabilityFlags.PostParser |
                                 PluginCapabilityFlags.Workflow |
                                 PluginCapabilityFlags.Userscript)) != 0)
            {
                neededKinds.Add(ProviderSlotKind.ThirdParty);
            }

            var legacyClaims = new Dictionary<ProviderSlotKind, int>();
            if (manifest.LegacyBindings != null)
            {
                foreach (var (claimKind, claimSlotId) in manifest.LegacyBindings.EnumerateSlotClaims())
                {
                    if (ProviderSlotRanges.IsLegacySlotRange(claimSlotId))
                    {
                        legacyClaims[claimKind] = claimSlotId;
                        neededKinds.Add(claimKind);
                    }
                }
            }

            foreach (var kind in neededKinds.OrderBy(k => k))
            {
                var existingForPlugin = rows.FirstOrDefault(r =>
                    r.Kind == kind && string.Equals(r.PluginId, identity.Id, StringComparison.Ordinal));
                if (existingForPlugin != null)
                {
                    if (!string.Equals(existingForPlugin.DisplayName, manifest.Name, StringComparison.Ordinal))
                    {
                        existingForPlugin.DisplayName = manifest.Name;
                        existingForPlugin.UpdatedAt = now;
                        changed = true;
                    }

                    continue;
                }

                // Attempt to claim the declared historical slot if it is not owned by another plugin
                // (external plugins cannot hijack built-in slots).
                if (legacyClaims.TryGetValue(kind, out var requestedLegacyId))
                {
                    var slotRow = rows.FirstOrDefault(r => r.Kind == kind && r.SlotId == requestedLegacyId);
                    if (slotRow == null)
                    {
                        var claimed = new ProviderSlotDbModel
                        {
                            Kind = kind,
                            SlotId = requestedLegacyId,
                            PluginId = identity.Id,
                            DisplayName = manifest.Name,
                            IsBuiltin = isBuiltIn,
                            IsEnabled = true,
                            IsUserCustom = false,
                            CreatedAt = now,
                            UpdatedAt = now
                        };
                        set.Add(claimed);
                        rows.Add(claimed);
                        changed = true;
                        continue;
                    }

                    if (!slotRow.IsBuiltin && string.IsNullOrEmpty(slotRow.PluginId))
                    {
                        slotRow.PluginId = identity.Id;
                        slotRow.DisplayName = manifest.Name;
                        slotRow.UpdatedAt = now;
                        changed = true;
                        continue;
                    }
                }

                // Otherwise allocate a fresh dynamic slot >= 10000 so two plugins targeting the same site coexist cleanly.
                var maxDynamic = rows
                    .Where(r => r.Kind == kind && r.SlotId >= ProviderSlotRanges.DynamicMinSlotId)
                    .Select(r => r.SlotId)
                    .DefaultIfEmpty(ProviderSlotRanges.DynamicMinSlotId - 1)
                    .Max();
                var allocated = new ProviderSlotDbModel
                {
                    Kind = kind,
                    SlotId = maxDynamic + 1,
                    PluginId = identity.Id,
                    DisplayName = manifest.Name,
                    IsBuiltin = isBuiltIn,
                    IsEnabled = true,
                    IsUserCustom = false,
                    CreatedAt = now,
                    UpdatedAt = now
                };
                set.Add(allocated);
                rows.Add(allocated);
                changed = true;
            }

            if (changed)
            {
                await db.SaveChangesAsync(ct);
            }

            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
            return _snapshot.All.Where(s => string.Equals(s.PluginId, identity.Id, StringComparison.Ordinal)).ToList();
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task SetActivePluginsAsync(
        IReadOnlySet<string> activePluginIds,
        IReadOnlyDictionary<string, string>? latestDisplayNames = null,
        IReadOnlySet<string>? managedPluginIds = null,
        CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            _activePluginIds = new HashSet<string>(activePluginIds, StringComparer.Ordinal);
            if (managedPluginIds != null)
            {
                _managedPluginIds = new HashSet<string>(managedPluginIds, StringComparer.Ordinal);
            }

            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);

            if (latestDisplayNames is { Count: > 0 })
            {
                var changed = false;
                var now = DateTime.UtcNow;
                foreach (var row in rows)
                {
                    if (row.PluginId != null &&
                        !row.IsBuiltin &&
                        !row.IsUserCustom &&
                        latestDisplayNames.TryGetValue(row.PluginId, out var name) &&
                        !string.IsNullOrWhiteSpace(name) &&
                        !string.Equals(row.DisplayName, name, StringComparison.Ordinal))
                    {
                        row.DisplayName = name;
                        row.UpdatedAt = now;
                        changed = true;
                    }
                }

                if (changed)
                {
                    await db.SaveChangesAsync(ct);
                }
            }

            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<ProviderSlotEntry> SetSlotEnabledAsync(
        ProviderSlotKind kind,
        int slotId,
        bool enabled,
        CancellationToken ct = default)
    {
        if (kind == ProviderSlotKind.PropertyValueScope && slotId == ManualScopeSlotId && !enabled)
        {
            throw new InvalidOperationException("The Manual (0) property value scope is required and cannot be disabled.");
        }

        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);
            var now = DateTime.UtcNow;

            var row = rows.FirstOrDefault(r => r.Kind == kind && r.SlotId == slotId);
            if (row is { IsUserCustom: true, PluginId: null })
                throw new KeyNotFoundException("This custom source was removed.");
            if (row == null)
            {
                if (!ProviderSlotRanges.IsLegacySlotRange(slotId))
                {
                    throw new KeyNotFoundException($"Slot {kind}:{slotId} does not exist.");
                }

                // Materialize an unbound legacy slot row so the user's instance-level visibility toggle persists.
                row = new ProviderSlotDbModel
                {
                    Kind = kind,
                    SlotId = slotId,
                    PluginId = null,
                    DisplayName = $"#{slotId}",
                    IsBuiltin = false,
                    IsEnabled = enabled,
                    IsUserCustom = false,
                    CreatedAt = now,
                    UpdatedAt = now
                };
                set.Add(row);
                rows.Add(row);
            }
            else
            {
                row.IsEnabled = enabled;
                row.UpdatedAt = now;
            }

            await db.SaveChangesAsync(ct);
            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
            return _snapshot.BySlot[(kind, slotId)];
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<ProviderSlotEntry> CreateCustomValueScopeAsync(
        string displayName,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(displayName) || displayName.Trim().Length > 120)
        {
            throw new ArgumentException("Custom scope displayName is required and must not exceed 120 characters.",
                nameof(displayName));
        }

        var normalizedName = displayName.Trim();
        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);
            var now = DateTime.UtcNow;

            var nextSlotId = rows
                .Where(r => r.Kind == ProviderSlotKind.PropertyValueScope && r.SlotId >= ProviderSlotRanges.DynamicMinSlotId)
                .Select(r => r.SlotId)
                .DefaultIfEmpty(ProviderSlotRanges.DynamicMinSlotId - 1)
                .Max() + 1;

            var created = new ProviderSlotDbModel
            {
                Kind = ProviderSlotKind.PropertyValueScope,
                SlotId = nextSlotId,
                PluginId = $"user.scope-{nextSlotId}",
                DisplayName = normalizedName,
                IsBuiltin = false,
                IsEnabled = true,
                IsUserCustom = true,
                CreatedAt = now,
                UpdatedAt = now
            };
            set.Add(created);
            rows.Add(created);

            await db.SaveChangesAsync(ct);
            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
            return _snapshot.BySlot[(ProviderSlotKind.PropertyValueScope, nextSlotId)];
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<ProviderSlotEntry> RenameCustomValueScopeAsync(
        int slotId,
        string displayName,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(displayName) || displayName.Trim().Length > 120)
        {
            throw new ArgumentException("Custom scope displayName is required and must not exceed 120 characters.",
                nameof(displayName));
        }

        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);

            var row = rows.FirstOrDefault(r => r.Kind == ProviderSlotKind.PropertyValueScope && r.SlotId == slotId)
                      ?? throw new KeyNotFoundException($"PropertyValueScope slot {slotId} does not exist.");

            if (!row.IsUserCustom || row.PluginId == null)
            {
                throw new InvalidOperationException("Only user-created custom value scopes can be renamed.");
            }

            row.DisplayName = displayName.Trim();
            row.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);

            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
            return _snapshot.BySlot[(ProviderSlotKind.PropertyValueScope, slotId)];
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task DeleteCustomValueScopeAsync(int slotId, CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var set = db.Set<ProviderSlotDbModel>();
            var rows = await set.ToListAsync(ct);

            var row = rows.FirstOrDefault(r => r.Kind == ProviderSlotKind.PropertyValueScope && r.SlotId == slotId)
                      ?? throw new KeyNotFoundException($"PropertyValueScope slot {slotId} does not exist.");

            if (!row.IsUserCustom || row.PluginId == null)
            {
                throw new InvalidOperationException("Only user-created custom value scopes can be deleted.");
            }

            // Reserve the number permanently: a saved rule or a property value can
            // outlive its custom source. Reusing the number would silently redirect it.
            row.IsEnabled = false;
            row.PluginId = null;
            row.DisplayName = string.Empty;
            row.UpdatedAt = DateTime.UtcNow;
            await db.SaveChangesAsync(ct);

            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<ProviderSlotEntry> RebindLegacySlotsAsync(
        IReadOnlyList<ProviderSlotEntry> group,
        string targetPluginId,
        string targetDisplayName,
        CancellationToken ct = default)
    {
        if (group.Count == 0 || group.Any(s => !ProviderSlotRanges.IsLegacySlotRange(s.SlotId)) ||
            group.DistinctBy(s => s.Kind).Count() != group.Count)
            throw new ArgumentException("Expected distinct historical plugin bindings.", nameof(group));

        var identity = PluginIdentity.Parse(targetPluginId);
        await _gate.WaitAsync(ct);
        try
        {
            await using var lease = await OpenDbAsync(ct);
            var db = lease.Context;
            var rows = await db.Set<ProviderSlotDbModel>().ToListAsync(ct);
            var now = DateTime.UtcNow;

            foreach (var slot in group)
            {
                var row = rows.SingleOrDefault(r => r.Kind == slot.Kind && r.SlotId == slot.SlotId);
                if (row == null || row.IsBuiltin || row.IsUserCustom || row.PluginId != slot.PluginId ||
                    (row.PluginId != null && _activePluginIds.Contains(row.PluginId)))
                    throw new InvalidOperationException("The original plugin binding is no longer available.");

                foreach (var previous in rows.Where(r => r.Kind == slot.Kind && r.PluginId == identity.Id))
                {
                    if (previous.IsBuiltin || previous.IsUserCustom)
                        throw new InvalidOperationException("Cannot reassign a protected binding.");
                    previous.PluginId = null;
                    previous.UpdatedAt = now;
                }
                row.PluginId = identity.Id;
                row.DisplayName = targetDisplayName;
                row.UpdatedAt = now;
            }

            // A single EF transaction prevents a partial transfer across kinds.
            await db.SaveChangesAsync(ct);
            _snapshot = BuildSnapshot(rows, _activePluginIds, _managedPluginIds);
            return _snapshot.BySlot[(group[0].Kind, group[0].SlotId)];
        }
        finally
        {
            _gate.Release();
        }
    }

    private static Snapshot BuildSnapshot(
        IReadOnlyList<ProviderSlotDbModel> rows,
        HashSet<string> activePluginIds,
        HashSet<string> managedPluginIds)
    {
        var nameCollisions = new HashSet<(ProviderSlotKind Kind, string NormalizedName)>();
        foreach (var group in rows
                     .Where(r => !string.IsNullOrEmpty(r.PluginId))
                     .GroupBy(r => (r.Kind, Name: r.DisplayName.Trim().ToLowerInvariant())))
        {
            if (group.Select(g => g.PluginId!).Distinct(StringComparer.Ordinal).Count() > 1)
            {
                nameCollisions.Add(group.Key);
            }
        }

        var entries = new List<ProviderSlotEntry>(rows.Count);
        var enabledValueScopes = new List<ProviderSlotEntry>();
        var bySlot = new Dictionary<(ProviderSlotKind, int), ProviderSlotEntry>(rows.Count);
        var byPlugin = new Dictionary<(ProviderSlotKind, string), ProviderSlotEntry>(rows.Count);

        foreach (var row in rows.OrderBy(r => r.Kind).ThenBy(r => r.SlotId))
        {
            var effectiveName = row.DisplayName;
            if (!string.IsNullOrEmpty(row.PluginId) &&
                !row.IsUserCustom &&
                nameCollisions.Contains((row.Kind, row.DisplayName.Trim().ToLowerInvariant())) &&
                PluginIdentity.TryParse(row.PluginId, out var parsed))
            {
                effectiveName = $"{row.DisplayName} ({parsed.Publisher})";
            }
            else if (string.IsNullOrEmpty(effectiveName))
            {
                effectiveName = $"#{row.SlotId}";
            }

            var isEnabled = (row.Kind == ProviderSlotKind.PropertyValueScope && row.SlotId == ManualScopeSlotId) || row.IsEnabled;
            var isManagedPlugin = !string.IsNullOrEmpty(row.PluginId) && managedPluginIds.Contains(row.PluginId);
            var isActive = (row.IsUserCustom ||
                            (isManagedPlugin
                                ? activePluginIds.Contains(row.PluginId!)
                                : row.IsBuiltin || (!string.IsNullOrEmpty(row.PluginId) && activePluginIds.Contains(row.PluginId))))
                           && isEnabled;

            var entry = new ProviderSlotEntry(
                Kind: row.Kind,
                SlotId: row.SlotId,
                PluginId: row.PluginId,
                DisplayName: string.IsNullOrEmpty(row.DisplayName) ? $"#{row.SlotId}" : row.DisplayName,
                EffectiveDisplayName: effectiveName,
                IsBuiltin: row.IsBuiltin,
                IsLegacySlot: ProviderSlotRanges.IsLegacySlotRange(row.SlotId),
                IsActive: isActive,
                IsUnboundLegacy: string.IsNullOrEmpty(row.PluginId),
                IsEnabled: isEnabled,
                IsUserCustom: row.IsUserCustom);

            // A retired custom source still resolves as disabled for old references.
            bySlot[(row.Kind, row.SlotId)] = entry;
            if (row.IsUserCustom && row.PluginId == null) continue;

            entries.Add(entry);
            if (row.Kind == ProviderSlotKind.PropertyValueScope && isEnabled)
            {
                enabledValueScopes.Add(entry);
            }

            if (!string.IsNullOrEmpty(row.PluginId))
            {
                byPlugin[(row.Kind, row.PluginId)] = entry;
            }
        }

        return new Snapshot(entries, enabledValueScopes, bySlot.ToFrozenDictionary(), byPlugin.ToFrozenDictionary());
    }

    private static Snapshot CreateEmptySnapshot() =>
        new([], [], FrozenDictionary<(ProviderSlotKind, int), ProviderSlotEntry>.Empty,
            FrozenDictionary<(ProviderSlotKind, string), ProviderSlotEntry>.Empty);
}
