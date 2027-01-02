using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Packaging;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Loading;

/// <summary>
/// Optional, host-version-specific .NET adapters for packages implementing native application services.
/// Prepare the same installed set before the service provider and controller catalogue are frozen.
/// Only database registration and plugin activation wait for the hosted service.
/// </summary>
public sealed class PackageIntegrationCatalog
{
    private readonly Dictionary<string, PluginLoadContext> _contexts = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _errors = new(StringComparer.Ordinal);
    public IReadOnlyList<Assembly> Assemblies { get; }
    internal PluginLoadContext? Context(string id) => _contexts.GetValueOrDefault(id);
    internal string? StateError { get; }
    internal string? Error(string id) => StateError ?? _errors.GetValueOrDefault(id);

    public static bool IsEnabled(Assembly assembly, IPluginHostService? host) =>
        AssemblyLoadContext.GetLoadContext(assembly) is not PluginLoadContext context ||
        host?.TryGetLoadedPlugin(context.PluginId) is { State: PluginLoadState.Loaded };

    private PackageIntegrationCatalog(IServiceCollection services, PluginDirectoryLayout layout, ILogger logger)
    {
        var installed = new List<Assembly>();
        Assemblies = installed;
        layout.EnsureDirectories();
        PluginHostLocalState state;
        try
        {
            state = File.Exists(layout.StateFilePath)
                ? JsonSerializer.Deserialize<PluginHostLocalState>(File.ReadAllBytes(layout.StateFilePath),
                    new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!
                : new PluginHostLocalState();
            if (state?.DisabledPlugins == null || state.PinnedKeyFingerprints == null)
                throw new JsonException("Missing plugin settings.");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            StateError = "Unable to read plugin state. Restore host-state.json and restart.";
            logger.LogError(ex, "Cannot load plugin state. External packages are inactive.");
            return;
        }

        new PluginPackageInstaller(layout, logger).ReconcileStagedOperationsAsync(state).GetAwaiter().GetResult();
        foreach (var directory in Directory.EnumerateDirectories(layout.InstalledRoot).Order(StringComparer.Ordinal))
        {
            var id = Path.GetFileName(directory);
            if (!PluginIdentity.TryParse(id, out var identity) || state.DisabledPlugins.Contains(id)) continue;
            if (!File.Exists(Path.Combine(directory, PluginPackageInstaller.ManifestFileName))) continue;
            try
            {
                var manifest = PluginPackageInstaller.ReadManifestFileAsync(
                    Path.Combine(directory, PluginPackageInstaller.ManifestFileName)).GetAwaiter().GetResult();
                if (manifest.IntegrationFile == null) continue;
                var name = Path.GetFileNameWithoutExtension(manifest.IntegrationFile);
                var path = Path.Combine(directory, manifest.IntegrationFile);
                if (state.PinnedKeyFingerprints.TryGetValue(id, out var expected) &&
                    (string.IsNullOrWhiteSpace(manifest.PublicKey) ||
                     expected != PluginDirectoryLayout.ComputePublicKeyFingerprint(manifest.PublicKey)))
                    throw new InvalidDataException("Integration publisher differs from the installed package.");
                var entry = PluginLoader.ResolveContainedFile(directory, manifest.EntryFile);
                if (manifest.Id != id || identity.Publisher == "core" ||
                    manifest.RuntimeKind != PluginRuntimeKind.DotNetAssembly ||
                    !PluginContractVersion.IsCompatible(manifest.ApiVersion) || entry == null || !File.Exists(entry))
                    throw new InvalidDataException("Invalid integration package.");
                var context = new PluginLoadContext(id, entry);
                var assembly = context.LoadAssemblyWithoutFileLock(path);
                if (assembly.GetName().Name != name) throw new InvalidDataException("Incorrect adapter identity.");
                RegisterServices(services, assembly);
                _contexts.Add(id, context);
                installed.Add(assembly);
            }
            catch (Exception exception)
            {
                _errors[id] = exception.GetBaseException().Message;
                logger.LogError(exception, "Cannot register integration for {PluginId}", id);
            }
        }
    }

    public static PackageIntegrationCatalog Prepare(IServiceCollection services, string appData, ILogger logger)
    {
        var layout = new PluginDirectoryLayout(appData);
        // Reading the packages is asynchronous, while the service collection needs them now. The
        // desktop app builds its host on the UI thread: waiting there for reads that resume on that
        // same thread never ends. A pool thread has no context to resume on, so prepare them there.
        var catalog = Task.Run(() => new PackageIntegrationCatalog(services, layout, logger)).GetAwaiter().GetResult();
        services.AddSingleton(layout);
        services.AddSingleton(catalog);
        return catalog;
    }

    // HttpClientFactory and options registration share service collection state. Give
    // adapters the real collection, restoring its descriptors if registration fails.
    public static void RegisterServices(IServiceCollection services, Assembly assembly)
    {
        var before = services.ToArray();
        var methods = assembly.GetExportedTypes()
            .Where(t => t.IsAbstract && t.IsSealed)
            .Select(t => t.GetMethod("Register", BindingFlags.Public | BindingFlags.Static, [typeof(IServiceCollection)]))
            .Where(m => m?.ReturnType == typeof(void) && !m.ContainsGenericParameters).ToList();
        if (methods.Count == 0) throw new InvalidDataException("Integration has no service registrations.");
        try
        {
            foreach (var method in methods) method!.Invoke(null, [services]);
        }
        catch
        {
            services.Clear();
            foreach (var descriptor in before) services.Add(descriptor);
            throw;
        }
    }
}
