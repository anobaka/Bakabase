using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.Input;

/// <summary>The preview is a precondition. Only rediscovered directories may receive marks.</summary>
public record PathMarkExampleInputModel(string[] MatchedPaths, bool CreateLayerRule, PathMarkExampleSource[] Sources,
    string? Revision = null);

/// <summary>Compare the selected definitions with the saved versions before copying them.</summary>
public record PathMarkExampleSource(int Id, PathMarkType Type, int Priority, int? ExpiresInSeconds, string ConfigJson);
