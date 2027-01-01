using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Feeds;
using Bakabase.Modules.PluginHost.Loading;
using Bakabase.Modules.PluginHost.Packaging;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Bakabase.Plugin.Abstractions.Slots;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Services;

public sealed class PluginHostService : IPluginHostService, IHostedService, IDisposable
{
    private static readonly JsonSerializerOptions StateJsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private readonly PluginDirectoryLayout _layout;
    private readonly PackageIntegrationCatalog? _integrations;
    private readonly IProviderSlotRegistry _slots;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly PluginPackageInstaller _installer;
    private readonly PluginFeedManager _feeds;
    private readonly IReadOnlyList<BuiltInPluginDescriptor> _builtInPlugins;
    private readonly IServiceProvider? _serviceProvider;
    private readonly PluginHostToolsOptions? _toolsOptions;
    private readonly ILoggerFactory _loggerFactory;
    private readonly ILogger<PluginHostService> _logger;
    private readonly SemaphoreSlim _gate = new(1, 1);

    private readonly Dictionary<string, LoadedPluginInstance> _installed = new(StringComparer.Ordinal);
    private readonly HashSet<string> _builtInIds = new(StringComparer.Ordinal);
    private readonly Dictionary<string, PluginManifest> _stagedInstalls = new(StringComparer.Ordinal);
    private readonly HashSet<string> _stagedUninstalls = new(StringComparer.Ordinal);
    private PluginHostLocalState _state = new();
    private bool _initialized;

    [ActivatorUtilitiesConstructor]
    public PluginHostService(
        PluginDirectoryLayout layout,
        IProviderSlotRegistry slots,
        IHttpClientFactory httpClientFactory,
        ILoggerFactory loggerFactory,
        IEnumerable<BuiltInPluginDescriptor>? builtInPlugins = null,
        IServiceProvider? serviceProvider = null,
        PluginHostToolsOptions? toolsOptions = null,
        PackageIntegrationCatalog? integrations = null)
    {
        _layout = layout;
        _integrations = integrations;
        _slots = slots;
        _httpClientFactory = httpClientFactory;
        _loggerFactory = loggerFactory;
        _builtInPlugins = builtInPlugins?.ToList() ?? [];
        _serviceProvider = serviceProvider;
        _toolsOptions = toolsOptions;
        _logger = loggerFactory.CreateLogger<PluginHostService>();
        _installer = new PluginPackageInstaller(layout, _logger);
        _feeds = new PluginFeedManager(layout, httpClientFactory);
    }

    public bool IsInitialized => _initialized;

    public Task StartAsync(CancellationToken cancellationToken) => InitializeAsync(cancellationToken);

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    public void Dispose() => _gate.Dispose();

    public async Task InitializeAsync(CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            if (_initialized)
            {
                return;
            }

            _layout.EnsureDirectories();
            _state = _integrations?.StateError == null ? await LoadLocalStateAsync(ct) : new PluginHostLocalState();
            if (_integrations?.StateError is { } stateError) _logger.LogError("{Error}", stateError);
            if (_integrations == null) await _installer.ReconcileStagedOperationsAsync(_state, ct);
            await _slots.InitializeAsync(ct);

            _installed.Clear();
            _builtInIds.Clear();
            _stagedInstalls.Clear();
            _stagedUninstalls.Clear();

            var activeIds = new HashSet<string>(StringComparer.Ordinal);
            var latestDisplayNames = new Dictionary<string, string>(StringComparer.Ordinal);

            // 1. Register built-in / in-tree IBakabasePlugin descriptors through the unified pipeline.
            foreach (var descriptor in _builtInPlugins)
            {
                PluginIdentity identity;
                try
                {
                    PluginPackageInstaller.ValidateManifest(descriptor.Manifest, requireEntryFile: false);
                    identity = PluginIdentity.Parse(descriptor.Manifest.Id);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Skipping invalid built-in plugin manifest '{PluginId}'", descriptor.Manifest.Id);
                    continue;
                }

                _builtInIds.Add(identity.Id);
                latestDisplayNames[identity.Id] = descriptor.Manifest.Name;
                var dataDir = _layout.GetDataDirectory(identity.Id);
                await LegacyOptionsClaimer.TrySeedFromLegacyOptionsAsync(
                    _layout,
                    identity.Id,
                    descriptor.Manifest.LegacyBindings?.LegacyOptionsJsonKey,
                    _logger,
                    ct);

                if (_state.DisabledPlugins.Contains(identity.Id))
                {
                    _installed[identity.Id] = new LoadedPluginInstance(
                        descriptor.Manifest,
                        identity,
                        AppContext.BaseDirectory,
                        PluginLoadState.Disabled,
                        PluginCapabilityFlags.None,
                        IsBuiltIn: true);
                    await _slots.EnsurePluginSlotsAsync(descriptor.Manifest, PluginCapabilityFlags.None, isBuiltIn: true, ct);
                    continue;
                }

                var tools = CreateHostTools(identity.Id);
                var loaded = PluginLoader.LoadBuiltInPlugin(
                    descriptor.Manifest,
                    identity,
                    () => descriptor.Factory(_serviceProvider ?? EmptyServiceProvider.Instance),
                    dataDir,
                    _loggerFactory,
                    tools);

                _installed[identity.Id] = loaded;
                await _slots.EnsurePluginSlotsAsync(descriptor.Manifest, loaded.Capabilities, isBuiltIn: true, ct);
                if (loaded.State == PluginLoadState.Loaded)
                {
                    activeIds.Add(identity.Id);
                }
            }

            // 2. Load external .bkp packages from AppData/plugins/installed/.
            foreach (var dir in Directory.EnumerateDirectories(_layout.InstalledRoot).OrderBy(d => d, StringComparer.Ordinal))
            {
                var manifestPath = Path.Combine(dir, PluginPackageInstaller.ManifestFileName);
                if (!File.Exists(manifestPath))
                {
                    continue;
                }

                PluginManifest manifest;
                PluginIdentity identity;
                try
                {
                    manifest = await PluginPackageInstaller.ReadManifestFileAsync(manifestPath, ct);
                    identity = PluginIdentity.Parse(manifest.Id);
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Skipping invalid plugin manifest at {ManifestPath}", manifestPath);
                    continue;
                }

                if (Path.GetFileName(dir) != identity.Id) continue;
                if (_integrations?.StateError != null)
                {
                    _installed[identity.Id] = new LoadedPluginInstance(manifest, identity, dir, PluginLoadState.Failed,
                        PluginCapabilityFlags.None, ErrorMessage: _integrations.StateError);
                    continue;
                }
                if (_builtInIds.Contains(identity.Id))
                {
                    _logger.LogWarning(
                        "Skipping external package at {Directory} because built-in plugin '{PluginId}' owns that identity",
                        dir, identity.Id);
                    continue;
                }

                if (!string.IsNullOrWhiteSpace(manifest.PublicKey) &&
                    !_state.PinnedKeyFingerprints.ContainsKey(identity.Id))
                {
                    _state.PinnedKeyFingerprints[identity.Id] =
                        PluginDirectoryLayout.ComputePublicKeyFingerprint(manifest.PublicKey);
                    await SaveLocalStateAsync(ct);
                }

                latestDisplayNames[identity.Id] = manifest.Name;
                var dataDir = _layout.GetDataDirectory(identity.Id);
                await LegacyOptionsClaimer.TrySeedFromLegacyOptionsAsync(
                    _layout,
                    identity.Id,
                    manifest.LegacyBindings?.LegacyOptionsJsonKey,
                    _logger,
                    ct);

                if (_state.DisabledPlugins.Contains(identity.Id))
                {
                    _installed[identity.Id] = new LoadedPluginInstance(
                        manifest, identity, dir, PluginLoadState.Disabled, PluginCapabilityFlags.None);
                    await _slots.EnsurePluginSlotsAsync(manifest, PluginCapabilityFlags.None, isBuiltIn: false, ct);
                    continue;
                }

                var tools = CreateHostTools(identity.Id);
                var registrationError = _integrations?.Error(identity.Id);
                if (manifest.IntegrationFile != null && _integrations?.Context(identity.Id) == null)
                    registrationError ??= "The required integration is unavailable. Reinstall this package and restart.";
                if (manifest.EntryFile.Equals("Bakabase.Plugins.External.dll", StringComparison.OrdinalIgnoreCase))
                    registrationError = "This preview package is obsolete. Install the single-site package and restart.";
                var loaded = registrationError is { } error
                    ? new LoadedPluginInstance(manifest, identity, dir, PluginLoadState.Failed, PluginCapabilityFlags.None, ErrorMessage: error)
                    : PluginLoader.LoadInstalledPlugin(manifest, identity, dir, dataDir, _loggerFactory, tools,
                        _integrations?.Context(identity.Id));
                _installed[identity.Id] = loaded;
                await _slots.EnsurePluginSlotsAsync(manifest, loaded.Capabilities, isBuiltIn: false, ct);
                if (loaded.State == PluginLoadState.Loaded)
                {
                    activeIds.Add(identity.Id);
                }
            }

            await _slots.SetActivePluginsAsync(activeIds, latestDisplayNames, ComputeManagedPluginIds(), ct);
            _initialized = true;
        }
        finally
        {
            _gate.Release();
        }
    }

    public IReadOnlyList<PluginStatusSummary> GetPluginStatuses(string? locale = null)
    {
        var disambiguatedNames = ComputeDisambiguatedNames(locale);
        var allIds = _installed.Keys
            .Concat(_stagedInstalls.Keys)
            .Distinct(StringComparer.Ordinal)
            .OrderBy(id => id, StringComparer.Ordinal);

        var list = new List<PluginStatusSummary>();
        foreach (var id in allIds)
        {
            list.Add(BuildStatusSummary(id, locale, disambiguatedNames));
        }

        return list;
    }

    public IReadOnlyList<PluginUiDescriptor> GetActiveUiDescriptors(string? locale = null)
    {
        var disambiguatedNames = ComputeDisambiguatedNames(locale);
        var allSlots = _slots.GetAllSlots();
        var list = new List<PluginUiDescriptor>();

        foreach (var instance in _installed.Values
                     .Where(p => p.State == PluginLoadState.Loaded &&
                                 !_state.DisabledPlugins.Contains(p.Identity.Id) &&
                                 !_stagedUninstalls.Contains(p.Identity.Id))
                     .OrderBy(p => p.Identity.Id, StringComparer.Ordinal))
        {
            var id = instance.Identity.Id;
            var manifest = instance.Manifest;
            var localizedName = ResolveLocalized(manifest.Name, manifest.LocalizedNames, locale);
            var localizedDesc = ResolveLocalized(manifest.Description, manifest.LocalizedDescriptions, locale);
            var bindings = allSlots
                .Where(s => string.Equals(s.PluginId, id, StringComparison.Ordinal))
                .Select(s => new PluginSlotBindingSummary(s.Kind, s.SlotId, s.IsLegacySlot))
                .ToList();

            list.Add(new PluginUiDescriptor
            {
                Id = id,
                Ui = instance.IsBuiltIn ? null : ReadUi(instance.InstallDirectory),
                Publisher = instance.Identity.Publisher,
                Name = localizedName,
                EffectiveDisplayName = disambiguatedNames.GetValueOrDefault(id, localizedName),
                Description = string.IsNullOrEmpty(localizedDesc) ? null : localizedDesc,
                Version = manifest.Version,
                RuntimeKind = manifest.RuntimeKind,
                IsBuiltIn = instance.IsBuiltIn,
                Capabilities = instance.Capabilities,
                HasIcon = ResolveIconPath(instance) != null,
                SupportsProxy = instance.AuthHttp?.SupportsProxy ?? false,
                CookieCaptureStartUrl = instance.AuthHttp?.CookieCaptureStartUrl,
                ConfigurationSchema = instance.AuthHttp?.ConfigurationSchema,
                EnhancerTargets = instance.Enhancer?.Targets ?? [],
                EnhancerOptionsSchema = instance.Enhancer?.OptionsSchema,
                HoldingTableSchema = instance.Platform?.HoldingTableSchema,
                DownloaderTaskTypes = instance.Downloader?.TaskTypes ?? [],
                Subscriptions = instance.Subscriptions?
                                    .Select(s => new PluginSubscriptionDescriptorSummary(s.Kind, s.Label, s.TargetSchema))
                                    .ToList() ?? [],
                WorkflowItemTypes = instance.Workflow?.ItemTypes ?? [],
                WorkflowActivities = instance.Workflow?.Activities ?? [],
                SlotBindings = bindings
            });
        }

        return list;
    }

    private JsonElement? ReadUi(string directory)
    {
        try
        {
            var path = PluginLoader.ResolveContainedFile(directory, "ui.json");
            if (path == null || !File.Exists(path)) return null;
            using var stream = File.OpenRead(path);
            if (stream.Length > 256 * 1024) return null;
            using var doc = JsonDocument.Parse(stream, new JsonDocumentOptions { MaxDepth = 32 });
            return doc.RootElement.ValueKind == JsonValueKind.Object ? doc.RootElement.Clone() : null;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException)
        {
            _logger.LogWarning(e, "Ignoring invalid plugin UI metadata");
            return null;
        }
    }

    public LoadedPluginInstance? TryGetLoadedPlugin(string pluginId) =>
        string.IsNullOrWhiteSpace(pluginId) || _state.DisabledPlugins.Contains(pluginId.Trim()) ||
        _stagedUninstalls.Contains(pluginId.Trim()) ? null : _installed.GetValueOrDefault(pluginId.Trim());

    public (Stream Stream, string ContentType)? OpenPluginIcon(string pluginId)
    {
        var instance = TryGetLoadedPlugin(pluginId);
        var path = instance == null ? null : ResolveIconPath(instance);
        if (path == null || !File.Exists(path))
        {
            return null;
        }

        var contentType = Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".svg" => "image/svg+xml",
            ".webp" => "image/webp",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".ico" => "image/x-icon",
            _ => "image/png"
        };

        var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read);
        return (stream, contentType);
    }

    public async Task<PluginStatusSummary> StagePackageAsync(Stream packageStream, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(packageStream);
        await _gate.WaitAsync(ct);
        try
        {
            var (manifest, fingerprint) =
                await _installer.StagePackageStreamAsync(packageStream, _state.PinnedKeyFingerprints, ct);
            if (_builtInIds.Contains(manifest.Id))
            {
                var stagedDir = _layout.GetStagingInstallDirectory(manifest.Id);
                if (Directory.Exists(stagedDir))
                {
                    Directory.Delete(stagedDir, recursive: true);
                }

                throw new InvalidOperationException(
                    $"Cannot overwrite built-in plugin '{manifest.Id}' with an external package.");
            }

            if (fingerprint != null)
            {
                _state.PinnedKeyFingerprints[manifest.Id] = fingerprint;
                await SaveLocalStateAsync(ct);
            }

            _stagedUninstalls.Remove(manifest.Id);
            _stagedInstalls[manifest.Id] = manifest;
            return BuildStatusSummary(manifest.Id, locale: null, ComputeDisambiguatedNames(null));
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<PluginStatusSummary> SetPluginEnabledAsync(string pluginId, bool enabled, CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        await _gate.WaitAsync(ct);
        try
        {
            if (!_installed.ContainsKey(identity.Id) && !_stagedInstalls.ContainsKey(identity.Id))
            {
                throw new KeyNotFoundException($"Plugin '{identity.Id}' is not installed.");
            }

            var changed = enabled
                ? _state.DisabledPlugins.Remove(identity.Id)
                : _state.DisabledPlugins.Add(identity.Id);

            if (changed)
            {
                await SaveLocalStateAsync(ct);
                await _slots.SetActivePluginsAsync(
                    ComputeActivePluginIds(),
                    managedPluginIds: ComputeManagedPluginIds(),
                    ct: ct);
            }

            return BuildStatusSummary(identity.Id, locale: null, ComputeDisambiguatedNames(null));
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task StageUninstallAsync(string pluginId, bool deleteData = false, CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        await _gate.WaitAsync(ct);
        try
        {
            if (_builtInIds.Contains(identity.Id))
            {
                throw new InvalidOperationException(
                    $"Built-in plugin '{identity.Id}' cannot be uninstalled; disable it instead.");
            }

            if (!_installed.ContainsKey(identity.Id) && !_stagedInstalls.ContainsKey(identity.Id))
            {
                throw new KeyNotFoundException($"Plugin '{identity.Id}' is not installed.");
            }

            var stagedDir = _layout.GetStagingInstallDirectory(identity.Id);
            if (Directory.Exists(stagedDir))
            {
                Directory.Delete(stagedDir, recursive: true);
            }

            _stagedInstalls.Remove(identity.Id);

            if (_installed.ContainsKey(identity.Id))
            {
                var markerPath = _layout.GetStagingUninstallMarkerPath(identity.Id);
                await PluginDirectoryLayout.WriteJsonAtomicAsync(
                    markerPath,
                    new StagedUninstallMarker(identity.Id, deleteData),
                    StateJsonOptions,
                    ct);
                _stagedUninstalls.Add(identity.Id);
                await _slots.SetActivePluginsAsync(
                    ComputeActivePluginIds(),
                    managedPluginIds: ComputeManagedPluginIds(),
                    ct: ct);
            }
        }
        finally
        {
            _gate.Release();
        }
    }

    public IReadOnlyList<ProviderSlotEntry> GetMissingPluginSlots()
    {
        var missing = _slots.GetAllSlots()
            .Where(s => !s.IsBuiltin && !s.IsUserCustom && !s.IsActive &&
                        (string.IsNullOrEmpty(s.PluginId) ||
                         (!_installed.ContainsKey(s.PluginId) && !_stagedInstalls.ContainsKey(s.PluginId))));
        var candidates = _installed.Values
            .Where(p => !p.IsBuiltIn && p.State == PluginLoadState.Loaded &&
                        !_state.DisabledPlugins.Contains(p.Identity.Id) &&
                        !_stagedUninstalls.Contains(p.Identity.Id) &&
                        !_stagedInstalls.ContainsKey(p.Identity.Id) &&
                        p.Manifest.LegacyBindings != null)
            .Select(p => (p.Identity.Id, Claims: p.Manifest.LegacyBindings!.EnumerateSlotClaims().ToHashSet()))
            .ToList();

        // Unowned records have no shared identity. Never combine them by display name.
        var result = new List<ProviderSlotEntry>();
        foreach (var group in missing.GroupBy(s => s.PluginId ?? $"{s.Kind}:{s.SlotId}"))
        {
            var compatible = candidates
                .Where(p => group.All(s => s.IsLegacySlot && p.Claims.Contains((s.Kind, s.SlotId))))
                .Select(p => p.Id).ToArray();
            result.AddRange(group.Select(s => s with { CompatiblePluginIds = compatible }));
        }
        return result;
    }

    public async Task<ProviderSlotEntry> RebindLegacySlotAsync(
        ProviderSlotKind kind,
        int legacySlotId,
        string targetPluginId,
        CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(targetPluginId);
        await _gate.WaitAsync(ct);
        try
        {
            var missing = GetMissingPluginSlots();
            var selected = missing.FirstOrDefault(s => s.Kind == kind && s.SlotId == legacySlotId);
            if (selected?.CompatiblePluginIds?.Contains(identity.Id) != true)
                throw new InvalidOperationException("The missing plugin or compatible replacement has changed.");

            // Treat all contributions from the same missing plugin as one recovery.
            var group = new List<ProviderSlotEntry> { selected };
            if (!string.IsNullOrEmpty(selected.PluginId))
                group.AddRange(missing.Where(s => s.PluginId == selected.PluginId && s != selected));
            return await _slots.RebindLegacySlotsAsync(group, identity.Id, _installed[identity.Id].Manifest.Name, ct);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<JsonElement?> InvokePluginActionAsync(
        string pluginId,
        string actionName,
        JsonElement payload,
        CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        ArgumentException.ThrowIfNullOrWhiteSpace(actionName);

        if (!_installed.TryGetValue(identity.Id, out var instance) ||
            instance.State != PluginLoadState.Loaded ||
            (_state.DisabledPlugins.Contains(identity.Id) || _stagedUninstalls.Contains(identity.Id)))
        {
            throw new InvalidOperationException($"Plugin '{identity.Id}' is not loaded or is currently disabled.");
        }

        if (instance.ActionHandler == null)
        {
            throw new NotSupportedException($"Plugin '{identity.Id}' does not expose custom actions.");
        }

        return await instance.ActionHandler.InvokeActionAsync(actionName.Trim(), payload, ct);
    }

    public async Task<JsonElement> GetPluginOptionsAsync(string pluginId, CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        if (!_installed.ContainsKey(identity.Id) && !_stagedInstalls.ContainsKey(identity.Id))
        {
            throw new KeyNotFoundException($"Plugin '{identity.Id}' is not installed.");
        }

        var optionsPath = Path.Combine(_layout.GetDataDirectory(identity.Id), "options.json");
        if (!File.Exists(optionsPath))
        {
            using var emptyDoc = JsonDocument.Parse("{}");
            return emptyDoc.RootElement.Clone();
        }

        await using var stream = new FileStream(optionsPath, FileMode.Open, FileAccess.Read, FileShare.Read);
        using var doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        return doc.RootElement.Clone();
    }

    public async Task<JsonElement> SavePluginOptionsAsync(string pluginId, JsonElement options,
        CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        if (options.ValueKind != JsonValueKind.Object)
        {
            throw new ArgumentException("Plugin options payload must be a JSON object.", nameof(options));
        }

        LoadedPluginInstance? loaded;
        await _gate.WaitAsync(ct);
        try
        {
            if (!_installed.TryGetValue(identity.Id, out loaded) && !_stagedInstalls.ContainsKey(identity.Id))
            {
                throw new KeyNotFoundException($"Plugin '{identity.Id}' is not installed.");
            }

            var dataDir = _layout.GetDataDirectory(identity.Id);
            Directory.CreateDirectory(dataDir);
            var optionsPath = Path.Combine(dataDir, "options.json");
            await PluginDirectoryLayout.WriteJsonAtomicAsync(optionsPath, options, StateJsonOptions, ct);
        }
        finally
        {
            _gate.Release();
        }

        if (loaded is { State: PluginLoadState.Loaded, AuthHttp: not null })
        {
            await loaded.AuthHttp.OnOptionsUpdatedAsync(options, ct);
        }

        return options.Clone();
    }

    public Task<IReadOnlyList<PluginFeedSource>> GetFeedsAsync(CancellationToken ct = default) =>
        _feeds.GetFeedsAsync(ct);

    public Task<PluginFeedSource> AddFeedAsync(string url, string? name = null, CancellationToken ct = default) =>
        _feeds.AddFeedAsync(url, name, ct);

    public Task RemoveFeedAsync(string feedId, CancellationToken ct = default) =>
        _feeds.RemoveFeedAsync(feedId, ct);

    public Task<PluginFeedIndex> FetchFeedCatalogAsync(string feedId, CancellationToken ct = default) =>
        _feeds.FetchCatalogAsync(feedId, ct);

    public async Task<PluginStatusSummary> InstallFromFeedAsync(
        string feedId,
        string pluginId,
        CancellationToken ct = default)
    {
        var identity = PluginIdentity.Parse(pluginId);
        var feed = (await _feeds.GetFeedsAsync(ct))
                   .FirstOrDefault(f => string.Equals(f.Id, feedId, StringComparison.Ordinal))
                   ?? throw new KeyNotFoundException($"Plugin feed '{feedId}' was not found.");

        var catalog = await _feeds.FetchCatalogAsync(feedId, ct);
        var packageEntry = catalog.Packages
                               .FirstOrDefault(p => string.Equals(p.Id, identity.Id, StringComparison.Ordinal))
                           ?? throw new KeyNotFoundException($"Plugin '{identity.Id}' was not found in feed '{feedId}'.");

        await using var verifiedArchive = await _feeds.DownloadVerifiedPackageAsync(feed.Url, packageEntry, ct);
        return await StagePackageAsync(verifiedArchive, ct);
    }

    private HashSet<string> ComputeActivePluginIds() =>
        _installed.Values
            .Where(p => p.State == PluginLoadState.Loaded &&
                        !_state.DisabledPlugins.Contains(p.Identity.Id) &&
                        !_stagedUninstalls.Contains(p.Identity.Id))
            .Select(p => p.Identity.Id)
            .ToHashSet(StringComparer.Ordinal);

    private HashSet<string> ComputeManagedPluginIds() =>
        _builtInIds
            .Concat(_installed.Keys)
            .Concat(_stagedInstalls.Keys)
            .ToHashSet(StringComparer.Ordinal);

    private IPluginHostTools CreateHostTools(string pluginId) =>
        new DefaultPluginHostTools(pluginId, _layout, _httpClientFactory, _toolsOptions);

    private PluginStatusSummary BuildStatusSummary(
        string pluginId,
        string? locale,
        IReadOnlyDictionary<string, string> disambiguatedNames)
    {
        var hasInstalled = _installed.TryGetValue(pluginId, out var installed);
        var hasStaged = _stagedInstalls.TryGetValue(pluginId, out var stagedManifest);
        var pendingUninstall = _stagedUninstalls.Contains(pluginId);

        var manifest = installed?.Manifest ?? stagedManifest!;
        var identity = installed?.Identity ?? PluginIdentity.Parse(manifest.Id);
        var isDisabled = _state.DisabledPlugins.Contains(pluginId);
        var localizedName = ResolveLocalized(manifest.Name, manifest.LocalizedNames, locale);
        var localizedDesc = ResolveLocalized(manifest.Description, manifest.LocalizedDescriptions, locale);

        var state = pendingUninstall
            ? PluginLoadState.StagedForUninstall
            : !hasInstalled && hasStaged
                ? PluginLoadState.StagedForInstall
                : isDisabled
                    ? PluginLoadState.Disabled
                    : installed!.State;

        var pendingRestart = pendingUninstall ||
                             hasStaged ||
                             (hasInstalled && isDisabled && installed!.State == PluginLoadState.Loaded) ||
                             (hasInstalled && !isDisabled && installed!.State == PluginLoadState.Disabled);

        var bindings = _slots.GetAllSlots()
            .Where(s => string.Equals(s.PluginId, pluginId, StringComparison.Ordinal))
            .Select(s => new PluginSlotBindingSummary(s.Kind, s.SlotId, s.IsLegacySlot))
            .ToList();

        return new PluginStatusSummary
        {
            Id = pluginId,
            Publisher = identity.Publisher,
            Name = localizedName,
            EffectiveDisplayName = disambiguatedNames.GetValueOrDefault(pluginId, localizedName),
            Description = string.IsNullOrEmpty(localizedDesc) ? null : localizedDesc,
            Version = manifest.Version,
            StagedVersion = hasInstalled && hasStaged ? stagedManifest!.Version : null,
            ApiVersion = manifest.ApiVersion,
            RuntimeKind = manifest.RuntimeKind,
            IsBuiltIn = installed?.IsBuiltIn ?? _builtInIds.Contains(pluginId),
            State = state,
            Enabled = !isDisabled && !pendingUninstall,
            PendingRestart = pendingRestart,
            HasPinnedPublicKey = _state.PinnedKeyFingerprints.ContainsKey(pluginId),
            HasIcon = installed != null && ResolveIconPath(installed) != null,
            ErrorMessage = installed?.ErrorMessage,
            Capabilities = installed?.Capabilities ?? PluginCapabilityFlags.None,
            SlotBindings = bindings
        };
    }

    private Dictionary<string, string> ComputeDisambiguatedNames(string? locale)
    {
        var entries = new List<(string Id, string Publisher, string Name)>();
        foreach (var id in _installed.Keys.Concat(_stagedInstalls.Keys).Distinct(StringComparer.Ordinal))
        {
            var manifest = _installed.TryGetValue(id, out var inst) ? inst.Manifest : _stagedInstalls[id];
            var identity = PluginIdentity.Parse(id);
            entries.Add((id, identity.Publisher, ResolveLocalized(manifest.Name, manifest.LocalizedNames, locale)));
        }

        var collisions = entries
            .GroupBy(e => e.Name.Trim().ToLowerInvariant())
            .Where(g => g.Count() > 1)
            .Select(g => g.Key)
            .ToHashSet(StringComparer.Ordinal);

        return entries.ToDictionary(
            e => e.Id,
            e => collisions.Contains(e.Name.Trim().ToLowerInvariant()) ? $"{e.Name} ({e.Publisher})" : e.Name,
            StringComparer.Ordinal);
    }

    private static string ResolveLocalized(
        string? fallback,
        IReadOnlyDictionary<string, string>? translations,
        string? locale)
    {
        if (translations is { Count: > 0 } && !string.IsNullOrWhiteSpace(locale))
        {
            var normalized = locale.Trim();
            if (translations.TryGetValue(normalized, out var exact) && !string.IsNullOrWhiteSpace(exact))
            {
                return exact;
            }

            var langPrefix = normalized.Split('-', '_')[0];
            var partial = translations.FirstOrDefault(kv =>
                kv.Key.StartsWith(langPrefix, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrWhiteSpace(partial.Value))
            {
                return partial.Value;
            }
        }

        return fallback ?? string.Empty;
    }

    private static string? ResolveIconPath(LoadedPluginInstance instance) =>
        instance.IsBuiltIn || string.IsNullOrWhiteSpace(instance.Manifest.IconFile)
            ? null
            : PluginLoader.ResolveContainedFile(instance.InstallDirectory, instance.Manifest.IconFile);

    private async Task<PluginHostLocalState> LoadLocalStateAsync(CancellationToken ct)
    {
        if (!File.Exists(_layout.StateFilePath))
        {
            return new PluginHostLocalState();
        }

        try
        {
            await using var stream = new FileStream(_layout.StateFilePath, FileMode.Open, FileAccess.Read, FileShare.Read);
            return await JsonSerializer.DeserializeAsync<PluginHostLocalState>(stream, StateJsonOptions, ct)
                   ?? new PluginHostLocalState();
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Could not parse plugin host state file; starting with default state");
            return new PluginHostLocalState();
        }
    }

    private Task SaveLocalStateAsync(CancellationToken ct) =>
        PluginDirectoryLayout.WriteJsonAtomicAsync(_layout.StateFilePath, _state, StateJsonOptions, ct);

    private sealed class EmptyServiceProvider : IServiceProvider
    {
        public static readonly EmptyServiceProvider Instance = new();
        public object? GetService(Type serviceType) => null;
    }
}
