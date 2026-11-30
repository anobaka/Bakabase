using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Modules.Acquisition.Renaming;
using Bakabase.Modules.AI.Components.Providers;
using Bakabase.Modules.AI.Models.Domain;
using Bakabase.Modules.AI.Services;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging;

namespace Bakabase.Service.Components.ResourceNaming;

public sealed class AnimeNamingProvider(AnimeTitleCatalog catalog, ILlmService llm, ILlmProviderService providers,
    IAiFeatureService features, ILogger<AnimeNamingProvider> logger) : IResourceNamingProvider
{
    public string Id => "anime";
    private (int Provider, string Model)? _model;
    private bool _modelChecked;

    public async Task<IReadOnlyList<string>> GetLanguagesAsync(CancellationToken ct) =>
        (await catalog.GetAsync(ct))?.Languages ?? [];

    public async Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestAsync(ResourceNamingEntry entry, bool useAi,
        CancellationToken ct)
    {
        if (!entry.IsDirectory && !AnimeGrouping.IsPlayable(entry.Name) && !AnimeGrouping.IsSubtitle(entry.Name)) return [];
        var index = await catalog.GetAsync(ct);
        IReadOnlyList<AnimeGroup>? byGuide = null;
        if (AnimeEpisodeGrouping.FindSeries(entry, OfficialAnimeEpisodeCatalog.Series) is { } candidate)
            byGuide = await CheckEpisodeGuide(entry, candidate, index, ct);
        return await MakeSuggestions(entry, byGuide ?? AnimeGrouping.Groups(entry, index), index, useAi, byGuide != null, ct);
    }

    public async Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestLooseAsync(string directoryName, IReadOnlyList<string> files, CancellationToken ct)
    {
        var all = new List<ResourceNamingSuggestion>();
        foreach (var (series, entry) in AnimeEpisodeGrouping.LooseEntries(directoryName, files, OfficialAnimeEpisodeCatalog.Series))
        {
            var index = await catalog.GetAsync(ct);
            var byGuide = await CheckEpisodeGuide(entry, series, index, ct);
            if (byGuide == null) continue;
            // There is no enclosing series folder for files lying directly under the selected library root.
            var groups = byGuide.Select(g => g.Paths is [""] ? g with { Paths = entry.Descendants.ToList() } : g).ToArray();
            all.AddRange(await MakeSuggestions(entry, groups, index, false, true, ct));
        }
        return all;
    }

    private async Task<IReadOnlyList<AnimeGroup>?> CheckEpisodeGuide(ResourceNamingEntry entry, OfficialAnimeSeries candidate,
        AnimeTitleIndex? index, CancellationToken ct)
    {
        var suggested = AnimeEpisodeGrouping.Suggest(entry, candidate, index);
        if (suggested == null) return null;
        var verified = await catalog.GetEpisodeGuideAsync(candidate, ct);
        return ReferenceEquals(verified, candidate) ? suggested : AnimeEpisodeGrouping.Suggest(entry, verified, index);
    }

    private async Task<IReadOnlyList<ResourceNamingSuggestion>> MakeSuggestions(ResourceNamingEntry entry,
        IReadOnlyList<AnimeGroup> groups, AnimeTitleIndex? index, bool useAi, bool byGuide, CancellationToken ct)
    {
        var result = new List<ResourceNamingSuggestion>();
        var videos = entry.IsDirectory ? entry.Descendants.Where(AnimeGrouping.IsPlayable).ToArray() : [];
        foreach (var group in groups)
        {
            ct.ThrowIfCancellationRequested();
            var work = group.Work;
            if (work == null && index != null && useAi && group.AllowLookup)
                work = await MatchWithLocalModelAsync(group.Release, index, ct);
            var note = group.Note ?? (index == null ? "Catalog unavailable" : "No unique catalog match");
            var media = videos.Where(video => group.Paths.Any(source => source.Length == 0 || video == source ||
                video.StartsWith(source + "/", StringComparison.Ordinal))).Select(Path.GetFileNameWithoutExtension).OfType<string>().ToArray();
            var reviewChange = work != null && entry.IsDirectory && group.Paths is [var source] &&
                AnimeRelease.HasOrganizedFolderName(source.Length == 0 ? entry.Name : Path.GetFileName(source));
            var year = work?.Year?.ToString(CultureInfo.InvariantCulture);
            var season = work == null ? null : AnimeRelease.SeasonLabel(group.Release, work);
            var type = work == null ? null : AnimeRelease.TypeLabel(work);
            var technical = work == null ? [] : AnimeRelease.TechnicalTags(group.Release, media);
            result.Add(new ResourceNamingSuggestion(group.Paths, work?.Title, work?.Chinese,
                new[] {year, season ?? type}.OfType<string>().Concat(technical).ToArray(),
                group.EpisodeGuide?.Episodes.FirstOrDefault()?.EvidenceUrl ?? work?.Url,
                work == null || group.EpisodeGuide != null ? note : null, WorkId: work?.Url,
                IsCompanion: !entry.IsDirectory && AnimeGrouping.IsSubtitle(entry.Name),
                ReviewNameChangeReason: reviewChange ? "RN_EXISTING_NAME" : null, LocalizedTitles: work?.LocalizedTitles,
                Year: year, Season: season, Type: type, TechnicalAttributes: technical, EpisodeGuide: group.EpisodeGuide,
                RequiresUnboundEntry: byGuide));
        }
        return result;
    }

    private async Task<AnimeWork?> MatchWithLocalModelAsync(string release, AnimeTitleIndex index, CancellationToken ct)
    {
        try
        {
            if (!_modelChecked)
            {
                var enabled = await providers.GetEnabledLlmProvidersAsync(ct);
                var configs = await features.GetAllConfigsAsync(ct);
                foreach (var config in configs.OrderBy(c => c.Feature != AiFeature.Default).ThenBy(c => c.Feature))
                {
                    if (config.UseDefault && config.Feature != AiFeature.Default || config.ModelId is not { Length: > 0 } model) continue;
                    var provider = enabled.FirstOrDefault(p => p.Id == config.ProviderConfigId && LocalModelEndpoint.IsConfiguredLocalLlm(p));
                    if (provider == null) continue;
                    _model = (provider.Id, model);
                    break;
                }
                _modelChecked = true;
            }
            if (_model is not { } selected) return null;
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(45));
            var answer = await llm.CompleteAsync(selected.Provider, selected.Model,
                [new ChatMessage(ChatRole.System, "Extract one anime title copied verbatim from the release name. Keep sequel and movie identifiers. Reply only with the title, or an empty string if unclear."),
                 new ChatMessage(ChatRole.User, release)], new LlmModelParameters { Temperature = 0, MaxTokens = 100 }, ct: deadline.Token);
            // Even a configured model cannot invent an identity: the extracted alias must occur in the release and resolve uniquely.
            return index.Match(release, answer.Text.Trim().Trim('"'));
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // One offline model should cost at most one attempted request per preview.
            _model = null;
            _modelChecked = true;
            logger.LogWarning(ex, "The configured local model could not extract an anime title");
            return null;
        }
    }
}

internal sealed record AnimeGroup(List<string> Paths, string Release, AnimeWork? Work, bool AllowLookup = true, string? Note = null,
    ResourceNamingEpisodeGuide? EpisodeGuide = null);

internal static class AnimeGrouping
{
    private static readonly Regex Extra = new(@"^(?:extras?|special\s*features|disc\s*art|menu|fonts?|subtitles?|subs?|scans?|booklets?|bonus|ncop|nced|特典|映像特典|字体|字幕|备用字幕)(?:$|[\s._\-\d])", RegexOptions.IgnoreCase);
    private static readonly Regex BareSeason = new(@"^(?:(?:season|s)\s*\d+|第[一二三四五六七八九十\d]+[季期])$", RegexOptions.IgnoreCase);
    private static readonly Regex PackTail = new(@"(?:\bS\d+|\bSeason\s*\d+|第[一二三四五六七八九十\d]+[期季])\s*[-~+]", RegexOptions.IgnoreCase);
    private static readonly HashSet<string> Subtitles = new(StringComparer.OrdinalIgnoreCase) { ".ass", ".ssa", ".srt", ".vtt", ".sup", ".sub", ".idx" };

    internal static bool IsPlayable(string path) => InternalOptions.VideoExtensions.Contains(Path.GetExtension(path)) ||
        Path.GetExtension(path).ToLowerInvariant() is ".m4v" or ".m2ts" or ".iso";
    internal static bool IsSubtitle(string path) => Subtitles.Contains(Path.GetExtension(path));

    internal static IReadOnlyList<AnimeGroup> Groups(ResourceNamingEntry entry, AnimeTitleIndex? index)
    {
        if (!entry.IsDirectory)
        {
            var release = Path.GetFileNameWithoutExtension(entry.Name);
            return [new AnimeGroup([""], release, index?.Match(release))];
        }
        // Build immediate-child lists once, so inspecting nested collections stays linear in the number of paths.
        var children = entry.Descendants.ToLookup(p => Parent(p.TrimEnd('/')), StringComparer.Ordinal);
        return Visit("", entry.Name);

        List<AnimeGroup> Visit(string path, string release)
        {
            var entries = children[path].ToArray();
            var isPack = AnimeRelease.IsPack(release);
            var parentSeason = isPack ? null : AnimeRelease.Season(release);
            var parentWork = isPack ? null : index?.Match(release);
            var groups = new List<AnimeGroup>();
            var ancillary = new List<string>();
            foreach (var item in entries)
            {
                var source = item.TrimEnd('/');
                var name = Path.GetFileName(source);
                if (Extra.IsMatch(name) || Regex.IsMatch(name, @"(?i)(?:^|[^a-z])(?:NCOP|NCED|PV|CM)(?:[^a-z]|$)")) { ancillary.Add(source); continue; }
                if (item.EndsWith('/'))
                {
                    // A subtitle/font/disc-art subtree belongs with its parent unless a split needs explicit attribution.
                    if (!ContainsVideo(source)) { ancillary.Add(source); continue; }
                    var childRelease = BareSeason.IsMatch(name) ? PackTail.Split(release, 2)[0].Trim('.', ' ') + " " + name : name;
                    groups.AddRange(Visit(source, childRelease));
                }
                else if (IsPlayable(item))
                {
                    var stem = Path.GetFileNameWithoutExtension(name);
                    var lookup = parentSeason.HasValue && AnimeRelease.Season(stem) == null ? $"{stem} S{parentSeason}" : stem;
                    groups.Add(new AnimeGroup([source], lookup, index?.Match(lookup)));
                }
                else ancillary.Add(source);
            }
            var identified = groups.Where(g => g.Work != null).Select(g => g.Work!.Url).Distinct().ToArray();
            var seasons = groups.Select(g => AnimeRelease.Season(g.Release)).OfType<int>().Distinct().ToArray();
            // Unknown work-like subfolders in a collection must not silently acquire their parent's identity.
            var childFolders = groups.Where(g => g.Paths.Any(s => entries.Contains(s + '/'))).ToArray();
            bool manyFolders = childFolders.Length > 1 && (identified.Length != 1 || childFolders.Any(g => g.Work == null));
            var movieFiles = groups.Count(g => g.Work?.Kind == "movie" || AnimeRelease.Kind(g.Release) == "movie");
            if (!isPack && !manyFolders && movieFiles == 0 && seasons is [var explicitSeason] && index != null &&
                (parentSeason.HasValue && parentSeason != explicitSeason ||
                 parentWork != null && !index.SupportsSeason(parentWork, explicitSeason) ||
                 groups.Any(g => g.Work != null && !index.SupportsSeason(g.Work, explicitSeason))))
                return [new AnimeGroup([path], release, null, false, "Folder and contents identify different works")];
            if (!isPack && parentWork != null && identified.Length == 1 && identified[0] != parentWork.Url &&
                seasons.Length < 2 && !manyFolders && movieFiles == 0)
                return [new AnimeGroup([path], release, null, false, "Folder and contents identify different works")];
            bool split = isPack || manyFolders || seasons.Length > 1 || identified.Length > 1 ||
                movieFiles > 0 && movieFiles < groups.Count || groups.Any(g => g.Note != null) ||
                (parentWork != null && identified.Any(id => id != parentWork.Url));
            if (!split)
            {
                var example = groups.FirstOrDefault(g => g.Work != null);
                var inferred = parentWork ?? example?.Work;
                if (inferred?.Kind == "movie" && groups.Select(g => AnimeRelease.EpisodeMarker(g.Release))
                        .OfType<string>().Distinct().Take(2).Count() > 1)
                    return [new AnimeGroup([path], release, null, false, "Folder and contents identify different works")];
                if (inferred != null && index != null &&
                    !index.AgreesWithTitle(inferred, AnimeRelease.Key(AnimeRelease.UnbracketedTitle(release))))
                    return [new AnimeGroup([path], release, null, false, "Folder and contents identify different works")];
                if (parentWork == null && (AnimeRelease.MidSeriesRange(release) || parentSeason is > 1) &&
                    example != null && index?.Match(example.Release + " " + release) != inferred) inferred = null;
                var season = AnimeRelease.Season(release) ?? seasons.FirstOrDefault();
                var label = season > 0 && AnimeRelease.Season(release) == null ? $"{release} S{season:00}" : release;
                if (inferred != null && parentWork == null && groups.Any(g => g.Work == null &&
                    !AnimeRelease.HasEpisode(g.Release) && !AnimeRelease.IsNumberedTitleOnly(g.Release))) inferred = null;
                return [new AnimeGroup([path], label, inferred)];
            }

            var combined = new List<AnimeGroup>();
            foreach (var group in groups)
            {
                // Keep nested directories intact. For loose files group episodes by verified identity or explicit season.
                bool file = group.Paths.Count == 1 && IsPlayable(group.Paths[0]);
                var existing = file ? combined.FirstOrDefault(g => g.Paths.All(IsPlayable) && SameRelease(g, group)) : null;
                if (existing != null) existing.Paths.AddRange(group.Paths);
                else combined.Add(group);
            }
            foreach (var file in ancillary)
            {
                var related = IsSubtitle(file) ? combined.Where(g => g.Paths.Where(IsPlayable).Any(video =>
                    Path.GetFileNameWithoutExtension(file).Equals(Path.GetFileNameWithoutExtension(video), StringComparison.OrdinalIgnoreCase) ||
                    Path.GetFileNameWithoutExtension(file).StartsWith(Path.GetFileNameWithoutExtension(video) + ".", StringComparison.OrdinalIgnoreCase))).ToArray() : [];
                if (related.Length == 1) related[0].Paths.Add(file);
                else combined.Add(new AnimeGroup([file], Path.GetFileName(file), null, false, "Unassigned companion file or folder"));
            }
            return combined.Count > 0 ? combined : [new AnimeGroup([path], release, null, false, "Multiple works need separation")];
        }

        bool ContainsVideo(string path) => children[path].Any(p => p.EndsWith('/') ? ContainsVideo(p.TrimEnd('/')) : IsPlayable(p));
    }

    private static bool SameRelease(AnimeGroup first, AnimeGroup second)
    {
        if (first.Work != null || second.Work != null) return first.Work != null && first.Work == second.Work;
        var series = AnimeRelease.EpisodeSeriesKey(first.Release);
        return series.Length > 0 && series == AnimeRelease.EpisodeSeriesKey(second.Release) &&
               AnimeRelease.Season(first.Release) == AnimeRelease.Season(second.Release);
    }

    private static string Parent(string path) => path.LastIndexOf('/') is var split && split >= 0 ? path[..split] : "";
}
