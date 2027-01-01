using System.Collections.Generic;
using Bakabase.Modules.PluginHost.Abstractions.Services;
using Bakabase.Modules.PluginHost.Loading;
using System.Linq;

namespace Bakabase.InsideWorld.Business.Components.PostParser.Fetchers;

/// <summary>
/// Picks the reader for a reference: the highest-priority one that says it can read it. Site-aware
/// readers sit above the general page reader, which sits above the pasted-text reader.
/// </summary>
public class SharedContentReaderResolver(IEnumerable<ISharedContentReader> readers, IPluginHostService? plugins = null)
{
    private readonly List<ISharedContentReader> _ordered =
        readers.OrderByDescending(r => r.Priority).ToList();

    public ISharedContentReader? Resolve(string reference) =>
        _ordered.FirstOrDefault(r => PackageIntegrationCatalog.IsEnabled(r.GetType().Assembly, plugins) && r.CanRead(reference));
}
