using System.Collections.Generic;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Models.Constants;

namespace Bakabase.Service.Models.View;

/// <summary>
/// Server-classified, naturally ordered media manifest for a single resource.
/// Keeps extension classification, nested archive expansion, natural sorting,
/// sidecar subtitle matching and stream delivery selection on the server.
/// </summary>
public record ResourceMediaManifestViewModel
{
    public int ResourceId { get; set; }
    public bool HasLocalPath { get; set; }
    public List<ResourceMediaChapterViewModel> ImageChapters { get; set; } = [];
    public List<ResourceMediaItemViewModel> Videos { get; set; } = [];
    public List<ResourceMediaItemViewModel> Audios { get; set; } = [];
    public List<ResourceMediaItemViewModel> Texts { get; set; } = [];
    public List<ResourceMediaItemViewModel> Others { get; set; } = [];
}

public record ResourceMediaChapterViewModel
{
    public string Title { get; set; } = string.Empty;
    public string? ArchivePath { get; set; }
    public List<ResourceMediaItemViewModel> Pages { get; set; } = [];
}

public record ResourceMediaItemViewModel
{
    public string Key { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public MediaType MediaType { get; set; }
    public DataOrigin Origin { get; set; } = DataOrigin.FileSystem;
    public bool IsArchiveEntry { get; set; }
    public bool Seekable { get; set; }
    /// <summary>Recommended streaming endpoint kind: "raw" or "play".</summary>
    public string Delivery { get; set; } = "raw";
    public long? SizeBytes { get; set; }
    public List<ResourceSubtitleViewModel> Subtitles { get; set; } = [];
}

public record ResourceSubtitleViewModel
{
    public string Key { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string? LanguageHint { get; set; }
    public string Delivery { get; set; } = "raw";
}
