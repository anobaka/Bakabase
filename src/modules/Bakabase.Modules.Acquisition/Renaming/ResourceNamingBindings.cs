namespace Bakabase.Modules.Acquisition.Renaming;

public sealed record ResourceNamingBinding(int Id, string Path);

public interface IResourceNamingLibrary
{
    Task<IReadOnlyList<ResourceNamingBinding>> GetBindingsAsync(CancellationToken ct);
    Task<IReadOnlyCollection<string>> GetRootPathsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyCollection<string>>([]);
    Task<string> QueueRenameAsync(int id, string expectedSource, string destinationParent, string name, string requestId);
}

internal sealed class ResourceNamingBindings
{
    private readonly Dictionary<string, List<ResourceNamingBinding>> _exact = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _ancestors = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _protected = new(StringComparer.OrdinalIgnoreCase);

    public ResourceNamingBindings(IEnumerable<ResourceNamingBinding> bindings, IEnumerable<string> rootPaths)
    {
        foreach (var path in rootPaths)
        {
            var key = Key(path);
            _protected.Add(key);
            _protected.UnionWith(Ancestors(key));
        }
        foreach (var binding in bindings)
        {
            var key = Key(binding.Path);
            if (!_exact.TryGetValue(key, out var atPath)) _exact.Add(key, atPath = []);
            atPath.Add(binding);
            foreach (var ancestor in Ancestors(key)) _ancestors.Add(ancestor);
        }
    }

    internal static string Key(string path) => path.Replace('\\', '/').TrimEnd('/').Normalize();

    public bool Overlaps(string path)
    {
        var key = Key(path);
        return _protected.Contains(key) || _exact.ContainsKey(key) || _ancestors.Contains(key) || Ancestors(key).Any(_exact.ContainsKey);
    }

    public int? SingleDirectory(string root, IReadOnlyList<NamingSource> sources)
    {
        if (sources is not [{ Directory: true } source]) return null;
        var path = Path.Combine(root, source.Path).Replace('\\', '/');
        var key = Key(path);
        if (_protected.Contains(key) || _ancestors.Contains(key) || Ancestors(key).Any(_exact.ContainsKey)) return null;
        return _exact.TryGetValue(key, out var resources) && resources is [var sole] &&
            sole.Path.Replace('\\', '/').TrimEnd('/') == path ? sole.Id : null;
    }

    private static IEnumerable<string> Ancestors(string path)
    {
        for (var index = path.LastIndexOf('/'); index >= 0; index = index == 0 ? -1 : path.LastIndexOf('/', index - 1))
            yield return path[..index];
    }
}
