namespace Bakabase.Modules.Acquisition.Renaming;

/// <summary>Identifies works from one immediate entry of the selected directory.
/// Descendant names are relative, separated by '/', with a trailing '/' for directories.</summary>
public sealed record ResourceNamingEntry(string Name, bool IsDirectory, IReadOnlyList<string> Descendants);

/// <summary>Sources are disjoint descendants, or [""] for the whole entry. A missing title
/// leaves a group for human review. WorkId identifies one season, movie or other work across loose entries.
/// ReviewNameChangeReason requests confirmation before replacing an existing directory name.</summary>
public sealed record ResourceNamingSuggestion(IReadOnlyList<string> Sources, string? OriginalTitle,
    string? ChineseTitle, IReadOnlyList<string> Attributes, string? EvidenceUrl, string? Note, string? WorkId = null,
    bool IsCompanion = false, string? ReviewNameChangeReason = null,
    IReadOnlyDictionary<string, string>? LocalizedTitles = null, string? Year = null, string? Season = null,
    string? Type = null, IReadOnlyList<string>? TechnicalAttributes = null, ResourceNamingEpisodeGuide? EpisodeGuide = null,
    bool RequiresUnboundEntry = false);

public interface IResourceNamingProvider
{
    string Id { get; }
    Task<IReadOnlyList<string>> GetLanguagesAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<string>>([]);
    Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestLooseAsync(string directoryName, IReadOnlyList<string> files, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<ResourceNamingSuggestion>>([]);
    Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestAsync(ResourceNamingEntry entry, bool useAi,
        CancellationToken ct);
}
