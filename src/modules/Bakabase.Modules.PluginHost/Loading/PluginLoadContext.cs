using System.Reflection;
using System.Runtime.Loader;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;
using Bakabase.Plugin.Abstractions.Manifest;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.PluginHost.Loading;

/// <summary>
/// Per-plugin <see cref="AssemblyLoadContext"/> that isolates private third-party dependencies
/// while forwarding all shared host and contract assemblies back to <see cref="AssemblyLoadContext.Default"/>
/// to guarantee CLR type identity across the plugin boundary.
/// </summary>
public sealed class PluginLoadContext : AssemblyLoadContext
{
    public string PluginId { get; }
    private readonly AssemblyDependencyResolver _resolver;
    private readonly string _pluginDirectory;

    public PluginLoadContext(string pluginId, string mainAssemblyPath)
        : base($"BakabasePlugin:{pluginId}", isCollectible: false)
    {
        PluginId = pluginId;
        _resolver = new AssemblyDependencyResolver(mainAssemblyPath);
        _pluginDirectory = Path.GetDirectoryName(Path.GetFullPath(mainAssemblyPath))!;
    }

    protected override Assembly? Load(AssemblyName assemblyName)
    {
        var simpleName = assemblyName.Name;
        if (string.IsNullOrEmpty(simpleName))
        {
            return null;
        }

        if (IsSharedHostAssembly(simpleName))
        {
            return null;
        }

        var resolvedPath = _resolver.ResolveAssemblyToPath(assemblyName);
        if (resolvedPath != null && File.Exists(resolvedPath))
        {
            return LoadAssemblyWithoutFileLock(resolvedPath);
        }

        var siblingCandidate = Path.Combine(_pluginDirectory, simpleName + ".dll");
        return File.Exists(siblingCandidate) ? LoadAssemblyWithoutFileLock(siblingCandidate) : null;
    }

    /// <summary>
    /// Reads the managed assembly into memory from stream so Windows does not hold an open
    /// memory-mapped file lock on <c>installed/{pluginId}/*.dll</c>.
    /// </summary>
    public Assembly LoadAssemblyWithoutFileLock(string assemblyPath)
    {
        using var fs = new FileStream(assemblyPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var pdbPath = Path.ChangeExtension(assemblyPath, ".pdb");
        if (File.Exists(pdbPath))
        {
            using var pdbStream = new FileStream(pdbPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            return LoadFromStream(fs, pdbStream);
        }

        return LoadFromStream(fs);
    }

    protected override IntPtr LoadUnmanagedDll(string unmanagedDllName) =>
        throw new NotSupportedException(
            $"Portable Bakabase plugins must be pure managed IL assemblies; native library '{unmanagedDllName}' is not allowed.");

    private static bool IsSharedHostAssembly(string simpleName)
    {
        if (string.Equals(simpleName, typeof(IBakabasePlugin).Assembly.GetName().Name, StringComparison.OrdinalIgnoreCase) ||
            simpleName.StartsWith("System.", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(simpleName, "System", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(simpleName, "netstandard", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(simpleName, "mscorlib", StringComparison.OrdinalIgnoreCase) ||
            simpleName.StartsWith("Microsoft.Extensions.", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        foreach (var loaded in Default.Assemblies)
        {
            var loadedName = loaded.GetName().Name;
            if (string.Equals(loadedName, simpleName, StringComparison.OrdinalIgnoreCase) &&
                loadedName != null &&
                loadedName.StartsWith("Bakabase.Plugin.", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
        }

        return false;
    }
}

internal sealed class PluginRegistrationContainer : IPluginRegistrationBuilder
{
    public IPluginAuthHttpContributor? AuthHttp { get; private set; }
    public IPluginIdentityLookupContributor? IdentityLookup { get; private set; }
    public IPluginEnhancerContributor? Enhancer { get; private set; }
    public IPluginPlatformContributor? Platform { get; private set; }
    public IPluginDownloaderContributor? Downloader { get; private set; }
    public List<IPluginSubscriptionContributor> Subscriptions { get; } = [];
    public List<IPluginPostParserContributor> PostParsers { get; } = [];
    public IPluginWorkflowContributor? Workflow { get; private set; }
    public IPluginUserscriptContributor? Userscript { get; private set; }
    public IPluginActionHandler? ActionHandler { get; private set; }

    public IPluginRegistrationBuilder AddAuthHttp(IPluginAuthHttpContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        AuthHttp = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddIdentityLookup(IPluginIdentityLookupContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        IdentityLookup = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddEnhancer(IPluginEnhancerContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Enhancer = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddPlatform(IPluginPlatformContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Platform = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddDownloader(IPluginDownloaderContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Downloader = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddSubscription(IPluginSubscriptionContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Subscriptions.Add(contributor);
        return this;
    }

    public IPluginRegistrationBuilder AddPostParser(IPluginPostParserContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        PostParsers.Add(contributor);
        return this;
    }

    public IPluginRegistrationBuilder AddWorkflow(IPluginWorkflowContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Workflow = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddUserscript(IPluginUserscriptContributor contributor)
    {
        ArgumentNullException.ThrowIfNull(contributor);
        Userscript = contributor;
        return this;
    }

    public IPluginRegistrationBuilder AddActionHandler(IPluginActionHandler handler)
    {
        ArgumentNullException.ThrowIfNull(handler);
        ActionHandler = handler;
        return this;
    }

    public PluginCapabilityFlags ComputeCapabilities()
    {
        var flags = PluginCapabilityFlags.None;
        if (AuthHttp != null) flags |= PluginCapabilityFlags.AuthHttp;
        if (IdentityLookup != null) flags |= PluginCapabilityFlags.IdentityLookup;
        if (Enhancer != null) flags |= PluginCapabilityFlags.Enhancer;
        if (Platform != null) flags |= PluginCapabilityFlags.PlatformHoldings;
        if (Downloader != null) flags |= PluginCapabilityFlags.Downloader;
        if (Subscriptions.Count > 0) flags |= PluginCapabilityFlags.Subscription;
        if (PostParsers.Count > 0) flags |= PluginCapabilityFlags.PostParser;
        if (Workflow != null) flags |= PluginCapabilityFlags.Workflow;
        if (Userscript != null) flags |= PluginCapabilityFlags.Userscript;
        if (ActionHandler != null) flags |= PluginCapabilityFlags.Actions;
        return flags;
    }
}

public static class PluginLoader
{
    public static LoadedPluginInstance LoadBuiltInPlugin(
        PluginManifest manifest,
        PluginIdentity identity,
        Func<IBakabasePlugin> factory,
        string dataDirectory,
        ILoggerFactory loggerFactory,
        IPluginHostTools tools)
    {
        var logger = loggerFactory.CreateLogger($"Bakabase.PluginHost.{identity.Id}");
        try
        {
            var pluginInstance = factory();
            Directory.CreateDirectory(dataDirectory);
            var hostContext = new PluginHostContext(identity.Id, AppContext.BaseDirectory, dataDirectory, loggerFactory, tools);
            var builder = new PluginRegistrationContainer();
            pluginInstance.Register(builder, hostContext);

            return BuildLoadedInstance(manifest, identity, AppContext.BaseDirectory, isBuiltIn: true, builder);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to initialize built-in plugin {PluginId}", identity.Id);
            return Failed(manifest, identity, AppContext.BaseDirectory, ex.Message, isBuiltIn: true);
        }
    }

    public static LoadedPluginInstance LoadInstalledPlugin(
        PluginManifest manifest,
        PluginIdentity identity,
        string installDirectory,
        string dataDirectory,
        ILoggerFactory loggerFactory,
        IPluginHostTools tools,
        PluginLoadContext? preparedContext = null)
    {
        var logger = loggerFactory.CreateLogger($"Bakabase.PluginHost.{identity.Id}");
        try
        {
            if (!PluginContractVersion.IsCompatible(manifest.ApiVersion))
            {
                return Failed(manifest, identity, installDirectory,
                    $"Incompatible plugin apiVersion '{manifest.ApiVersion}' (host speaks '{PluginContractVersion.Current}').");
            }

            var entryPath = ResolveContainedFile(installDirectory, manifest.EntryFile);
            if (entryPath == null || !File.Exists(entryPath))
            {
                return Failed(manifest, identity, installDirectory,
                    $"Plugin entry file '{manifest.EntryFile}' does not exist.");
            }

            if (manifest.RuntimeKind == PluginRuntimeKind.JavaScriptRule)
            {
                Directory.CreateDirectory(dataDirectory);
                var jsContext = new PluginHostContext(identity.Id, installDirectory, dataDirectory, loggerFactory, tools);
                var jsBuilder = new PluginRegistrationContainer();
                JavaScript.JsScraperHost.RegisterJavaScriptRulePlugin(manifest, installDirectory, entryPath, jsBuilder, jsContext);
                return BuildLoadedInstance(manifest, identity, installDirectory, isBuiltIn: false, jsBuilder);
            }

            var loadContext = preparedContext ?? new PluginLoadContext(identity.Id, entryPath);
            var assembly = loadContext.LoadAssemblyWithoutFileLock(entryPath);
            var pluginType = ResolvePluginEntryType(assembly, manifest.EntryType);
            if (Activator.CreateInstance(pluginType) is not IBakabasePlugin pluginInstance)
            {
                return Failed(manifest, identity, installDirectory,
                    $"Entry type '{pluginType.FullName}' could not be instantiated as IBakabasePlugin.");
            }

            Directory.CreateDirectory(dataDirectory);
            var hostContext = new PluginHostContext(identity.Id, installDirectory, dataDirectory, loggerFactory, tools);
            var builder = new PluginRegistrationContainer();
            pluginInstance.Register(builder, hostContext);

            return BuildLoadedInstance(manifest, identity, installDirectory, isBuiltIn: false, builder);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to load plugin {PluginId} from {Directory}", identity.Id, installDirectory);
            return Failed(manifest, identity, installDirectory, ex.Message);
        }
    }

    private static LoadedPluginInstance BuildLoadedInstance(
        PluginManifest manifest,
        PluginIdentity identity,
        string installDirectory,
        bool isBuiltIn,
        PluginRegistrationContainer builder) =>
        new(
            manifest,
            identity,
            installDirectory,
            PluginLoadState.Loaded,
            builder.ComputeCapabilities(),
            IsBuiltIn: isBuiltIn,
            ErrorMessage: null,
            AuthHttp: builder.AuthHttp,
            IdentityLookup: builder.IdentityLookup,
            Enhancer: builder.Enhancer,
            Platform: builder.Platform,
            Downloader: builder.Downloader,
            Subscriptions: builder.Subscriptions,
            PostParsers: builder.PostParsers,
            Workflow: builder.Workflow,
            Userscript: builder.Userscript,
            ActionHandler: builder.ActionHandler);

    private static Type ResolvePluginEntryType(Assembly assembly, string? explicitTypeName)
    {
        if (!string.IsNullOrWhiteSpace(explicitTypeName))
        {
            var explicitType = assembly.GetType(explicitTypeName.Trim(), throwOnError: false, ignoreCase: false)
                               ?? throw new InvalidOperationException(
                                   $"Declared entryType '{explicitTypeName}' was not found in '{assembly.GetName().Name}'.");
            if (!typeof(IBakabasePlugin).IsAssignableFrom(explicitType) || explicitType.IsAbstract)
            {
                throw new InvalidOperationException(
                    $"Declared entryType '{explicitTypeName}' must be a concrete class implementing IBakabasePlugin.");
            }

            return explicitType;
        }

        var candidates = assembly.GetExportedTypes()
            .Where(t => !t.IsAbstract && !t.IsInterface && typeof(IBakabasePlugin).IsAssignableFrom(t))
            .ToList();

        return candidates.Count switch
        {
            1 => candidates[0],
            0 => throw new InvalidOperationException(
                $"Assembly '{assembly.GetName().Name}' contains no public IBakabasePlugin implementation."),
            _ => throw new InvalidOperationException(
                $"Assembly '{assembly.GetName().Name}' contains multiple IBakabasePlugin types; specify 'entryType' in plugin.json.")
        };
    }

    internal static string? ResolveContainedFile(string rootDirectory, string? relativePath)
    {
        if (string.IsNullOrWhiteSpace(relativePath))
        {
            return null;
        }

        var normalized = relativePath.Replace('\\', '/').Trim();
        if (normalized.StartsWith('/') || normalized.Contains("..", StringComparison.Ordinal) || normalized.Contains(':'))
        {
            return null;
        }

        var fullRoot = Path.GetFullPath(rootDirectory)
                           .TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
                       + Path.DirectorySeparatorChar;
        var candidate = Path.GetFullPath(Path.Combine(rootDirectory, normalized));
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        return candidate.StartsWith(fullRoot, comparison) ? candidate : null;
    }

    private static LoadedPluginInstance Failed(
        PluginManifest manifest,
        PluginIdentity identity,
        string installDirectory,
        string error,
        bool isBuiltIn = false) =>
        new(manifest, identity, installDirectory, PluginLoadState.Failed, PluginCapabilityFlags.None, isBuiltIn, error);
}
