using System.ComponentModel.DataAnnotations;

namespace Bakabase.Modules.PluginHost.Models.Db;

/// <summary>
/// Unified digital-platform holding table replacing per-site <c>SteamApps</c>, <c>DLsiteWorks</c>,
/// and <c>ExHentaiGalleries</c> schemas while keeping zero site-specific columns in Core.
/// </summary>
public class PlatformHoldingDbModel
{
    [Key]
    public int Id { get; set; }

    /// <summary>
    /// <see cref="Bakabase.Plugin.Abstractions.Slots.ProviderSlotKind.ResourceSource"/> integer slot ID.
    /// </summary>
    public int SourceSlotId { get; set; }

    [MaxLength(128)]
    public string? PluginId { get; set; }

    [Required]
    [MaxLength(256)]
    public string SourceKey { get; set; } = string.Empty;

    [MaxLength(128)]
    public string? Account { get; set; }

    [MaxLength(512)]
    public string? Title { get; set; }

    [MaxLength(512)]
    public string? Subtitle { get; set; }

    [MaxLength(128)]
    public string? Category { get; set; }

    [MaxLength(2048)]
    public string? CoverUrl { get; set; }

    public bool IsLocalAvailable { get; set; }

    [MaxLength(2048)]
    public string? LocalPath { get; set; }

    public int? ResourceId { get; set; }

    public bool IsHidden { get; set; }

    public DateTime? AcquiredAtUtc { get; set; }

    /// <summary>
    /// Platform-specific non-secret JSON attributes rendered declaratively via
    /// <see cref="Bakabase.Plugin.Abstractions.Schema.PluginHoldingTableSchema"/>.
    /// </summary>
    public string? AttributesJson { get; set; }

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }
}
