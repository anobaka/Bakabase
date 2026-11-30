using System.Text;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;

namespace Bakabase.Modules.Acquisition.Renaming;

public sealed partial class ResourceNamingService(IEnumerable<IResourceNamingProvider> providers,
    ResourceNamingPlanStore store, IUserStoragePolicy storage, IResourceNamingLibrary library, ResourceMoveGuard reservations)
{
    private readonly Dictionary<string, IResourceNamingProvider> _providers = providers.ToDictionary(p => p.Id);
    private readonly ResourceNamingInventory _inventory = new(storage);
    public List<string> ProviderIds => _providers.Keys.Order(StringComparer.Ordinal).ToList();
    private async Task<ResourceNamingBindings> BindingsAsync(CancellationToken ct) =>
        new(await library.GetBindingsAsync(ct), await library.GetRootPathsAsync(ct));

    public async Task<List<string>> GetLanguagesAsync(string providerId, CancellationToken ct)
    {
        if (!_providers.TryGetValue(providerId, out var provider)) throw new ArgumentException("RN_PROVIDER");
        return (await provider.GetLanguagesAsync(ct)).ToList();
    }

    public async Task<ResourceNamingPreview> PreviewAsync(ResourceNamingPreviewInput input, CancellationToken ct)
    {
        var root = _inventory.Root(input.RootPath);
        if (!_providers.TryGetValue(input.ProviderId, out var provider)) throw new ArgumentException("RN_PROVIDER");
        var template = new ResourceNamingTemplate(input);
        var groups = new List<NamingGroup>();
        var entries = new Dictionary<string, NamingSource>(StringComparer.Ordinal);
        foreach (var path in Directory.EnumerateFileSystemEntries(root).Order(StringComparer.Ordinal))
        {
            ct.ThrowIfCancellationRequested();
            var name = Path.GetFileName(path);
            if (name.StartsWith(".bakabase-renaming-", StringComparison.Ordinal))
            {
                groups.Add(Blocked([name], "RN_RECOVERY"));
                continue;
            }
            if (ResourceNamingInventory.IsMetadata(name)) continue;
            try
            {
                var nodes = new Dictionary<string, NamingSource>(StringComparer.Ordinal);
                var top = _inventory.Capture(root, name, ct, nodes);
                entries[name] = top;
                var descendants = nodes.Values.Where(n => n.Path != name)
                    .Select(n => n.Path[(name.Length + 1)..] + (n.Directory ? "/" : "")).ToArray();
                var entry = new ResourceNamingEntry(name, top.Directory, descendants);
                var suggestions = await provider.SuggestAsync(entry, input.UseAi, ct);
                groups.AddRange(GroupEntry(top, nodes, suggestions, template));
            }
            catch (Exception ex) when (ex is IOException or InvalidDataException or UnauthorizedAccessException or ArgumentException or HttpRequestException)
            {
                groups.Add(Blocked([name], ex.Message));
            }
        }

        var singleFiles = groups.Where(g => g.Sources is [{ Directory: false } s] && !s.Path.Contains('/'))
            .ToDictionary(g => g.Sources[0].Path, StringComparer.Ordinal);
        if (singleFiles.Count > 0)
        {
            var proposed = await provider.SuggestLooseAsync(Path.GetFileName(root), singleFiles.Keys.ToArray(), ct);
            if (proposed.Count > 0)
            {
                var paths = proposed.SelectMany(s => s.Sources).Distinct(StringComparer.Ordinal).ToArray();
                if (paths.Any(p => !singleFiles.ContainsKey(p))) throw new InvalidDataException("RN_GROUP");
                var nodes = paths.ToDictionary(p => p, p => singleFiles[p].Sources[0], StringComparer.Ordinal);
                var replacements = GroupEntry(new("", true, ""), nodes, proposed, template);
                var replaced = paths.Select(p => singleFiles[p].View.Id).ToHashSet();
                groups.RemoveAll(g => replaced.Contains(g.View.Id));
                groups.AddRange(replacements);
            }
        }

        // Loose files identified as the same work can share one newly created folder.
        // Directories are separate releases and always remain separate rows for collision review.
        var loose = groups.Where(g => g.Suggestion is { WorkId: not null, OriginalTitle: not null, EpisodeGuide: null } &&
            g.Sources is [{Directory: false} s] && !s.Path.Contains('/')).ToLookup(g => g.Suggestion!.WorkId);
        foreach (var batch in loose.Where(b => b.Count() > 1))
        {
            var sources = batch.SelectMany(g => g.Sources).ToArray();
            var payload = batch.Where(g => !g.Suggestion!.IsCompanion).ToArray();
            if (payload.Length == 0) continue;
            var first = payload[0];
            var work = first.Suggestion!;
            var common = work with
            {
                Attributes = work.Attributes.Where(a => payload.All(g => g.Suggestion!.Attributes.Contains(a))).ToArray(),
                TechnicalAttributes = work.TechnicalAttributes?.Where(a => payload.All(g =>
                    g.Suggestion!.TechnicalAttributes?.Contains(a) == true)).ToArray(),
                Season = payload.All(g => g.Suggestion!.Season == work.Season) ? work.Season : null
            };
            var name = template.Render(common);
            var item = first.View with { Sources = sources.Select(s => s.Path).ToArray(), SuggestedName = name,
                Status = name == null ? "review" : "ready" };
            foreach (var g in batch) groups.Remove(g);
            groups.Add(new(item, sources));
        }

        var bound = await BindingsAsync(ct);
        var occupied = OccupiedNames(root);
        var duplicates = groups.Where(g => g.View.SuggestedName != null)
            .GroupBy(g => ResourceNamingBindings.Key(g.View.SuggestedName!), StringComparer.OrdinalIgnoreCase)
            .Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var final = groups.Select(g =>
        {
            var v = g.View;
            if (v.Status == "blocked") return g;
            var name = v.SuggestedName;
            g = g with { ManagedId = bound.SingleDirectory(root, g.Sources) };
            if (g.ManagedId == null && g.Sources.Select(s => s.Path).Concat(g.AuthorityPaths ?? [])
                    .Any(p => bound.Overlaps(Path.Combine(root, p))))
                return g with { View = v with { Status = "blocked", Note = "RN_MANAGED" } };
            v = v with { CanRegroup = g.ManagedId == null && g.Sources.Count != 0 };
            g = g with { View = v };
            if (name != null && g.Sources is [{ Directory: true } single] && single.Path.Normalize() == name.Normalize())
                return g with { View = v with { Status = "unchanged" } };
            if (g.Suggestion?.IsCompanion == true) return g with { View = v with { Status = "review", Note = "RN_COMPANION" } };
            if (name == null) return g;
            var key = ResourceNamingBindings.Key(name);
            if (duplicates.Contains(key) || occupied.Contains(key) || bound.Overlaps(Path.Combine(root, name)))
                return g with { View = v with { Status = "conflict", Note = "RN_COLLISION" } };
            if (!ValidName(name))
                return g with { View = v with { Status = "conflict", Note = "RN_NAME" } };
            return g;
        }).OrderBy(g => g.View.Sources[0], StringComparer.Ordinal).ToDictionary(g => g.View.Id);
        var id = Guid.NewGuid().ToString("N");
        store.Save(id, new(root, final, entries));
        return new(id, root, final.Values.Select(g => g.View).ToArray());
    }

    private static IReadOnlyList<NamingGroup> GroupEntry(NamingSource top, Dictionary<string, NamingSource> nodes,
        IReadOnlyList<ResourceNamingSuggestion> suggestions, ResourceNamingTemplate template)
    {
        var claimed = new HashSet<string>(StringComparer.Ordinal);
        var groups = new List<NamingGroup>();
        foreach (var suggestion in suggestions)
        {
            var sources = new List<NamingSource>();
            foreach (var relative in suggestion.Sources)
            {
                var key = SourcePath(top.Path, relative);
                if (!nodes.TryGetValue(key, out var source) || !claimed.Add(key))
                    throw new InvalidDataException("RN_GROUP");
                sources.Add(source);
            }
            if (sources.Count == 0) throw new InvalidDataException("RN_GROUP");
            var name = template.Render(suggestion);
            var reviewChange = suggestion.ReviewNameChangeReason != null && name != null &&
                sources is [{Directory: true} directory] && Path.GetFileName(directory.Path).Normalize() != name.Normalize();
            var guide = suggestion.EpisodeGuide;
            if (guide != null)
            {
                var paths = sources.Select(s => s.Path).ToHashSet(StringComparer.Ordinal);
                var episodes = guide.Episodes.Select(e => e with { Source = SourcePath(top.Path, e.Source) }).ToArray();
                if (episodes.Any(e => !paths.Contains(e.Source))) throw new InvalidDataException("RN_GROUP");
                guide = guide with { Episodes = episodes };
            }
            var item = new ResourceNamingItem(Guid.NewGuid().ToString("N"), sources.Select(s => s.Path).ToArray(),
                name, suggestion.EvidenceUrl, reviewChange ? suggestion.ReviewNameChangeReason : suggestion.Note,
                name == null || reviewChange || guide != null ? "review" : "ready", sources is [{Directory: true}], EpisodeGuide: guide);
            groups.Add(new(item, sources, Suggestion: suggestion, AuthorityPaths:
                suggestion.RequiresUnboundEntry && top.Path.Length > 0 && sources.All(s => s.Path != top.Path) ? [top.Path] : null));
        }
        // Never partially offer a directory along with one of its own children.
        if (claimed.Any(path => Parents(path).Any(claimed.Contains))) throw new InvalidDataException("RN_GROUP");
        var ancestors = claimed.SelectMany(Parents).ToHashSet(StringComparer.Ordinal);
        var unclaimed = nodes.Keys.Where(path => !claimed.Contains(path) && !ancestors.Contains(path) &&
            (path == top.Path || ancestors.Contains(Parent(path)))).Order(StringComparer.Ordinal).ToArray();
        if (unclaimed.Length > 0) groups.Add(Blocked(unclaimed, "RN_UNGROUPED"));
        return groups;
    }

    private static string SourcePath(string top, string relative) => relative.Length == 0 ? top :
        top.Length == 0 ? relative.TrimEnd('/') : top + "/" + relative.TrimEnd('/');

    internal static string FormatPart(string value)
    {
        const string invalid = "/\\:*?\"<>|";
        const string replacements = "／＼：＊？＂〈〉｜";
        var chars = value.ToCharArray();
        for (var i = 0; i < chars.Length; i++)
        {
            var index = invalid.IndexOf(chars[i]);
            if (index >= 0) chars[i] = replacements[index];
        }
        return FileNameSanitizer.Sanitize(new string(chars));
    }

    private static NamingGroup Blocked(IReadOnlyList<string> paths, string note) =>
        new(new(Guid.NewGuid().ToString("N"), paths, null, null, note, "blocked"), []);

    private static string Parent(string relative)
    {
        var separator = relative.LastIndexOf('/');
        return separator < 0 ? "" : relative[..separator];
    }
    private static IEnumerable<string> Parents(string relative)
    {
        for (var parent = Parent(relative); parent.Length > 0; parent = Parent(parent)) yield return parent;
    }

    private static HashSet<string> OccupiedNames(string root) => Directory.EnumerateFileSystemEntries(root)
        .Select(p => ResourceNamingBindings.Key(Path.GetFileName(p))).ToHashSet(StringComparer.OrdinalIgnoreCase);

    private static bool ValidName(string name) => !string.IsNullOrWhiteSpace(name) &&
        !ResourceNamingInventory.IsMetadata(name) && name == FileNameSanitizer.Sanitize(name) &&
        Encoding.UTF8.GetByteCount(name) <= 255;
}
