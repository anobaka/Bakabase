using System.Collections.Generic;

namespace Bakabase.Service.Components.ResourceNaming;

internal sealed record OfficialAnimeSeries(string Title, IReadOnlyList<string> Aliases, IReadOnlyList<OfficialAnimeSeason> Seasons);
internal sealed record OfficialAnimeSeason(int Season, string OriginalTitle, string CatalogUrl, int? Year, IReadOnlyList<OfficialAnimeEpisode> Episodes);
internal sealed record OfficialAnimeEpisode(int Number, int? AbsoluteNumber, string EvidenceUrl);
