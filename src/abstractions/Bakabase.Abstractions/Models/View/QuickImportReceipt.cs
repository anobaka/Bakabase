using Bakabase.Abstractions.Models.Domain;

namespace Bakabase.Abstractions.Models.View;

/// <summary>Directory matches and existing resource paths observed before the requested marks were queued.</summary>
public record QuickImportReceipt(List<PathMark> Marks, int MatchedPathCount, int AlreadyCollectedCount);
