using System.ComponentModel.DataAnnotations;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Modules.PluginHost.Models.Db;

public class ProviderSlotDbModel
{
    [Key]
    public int Id { get; set; }

    public ProviderSlotKind Kind { get; set; }

    public int SlotId { get; set; }

    [MaxLength(128)]
    public string? PluginId { get; set; }

    [MaxLength(200)]
    public string DisplayName { get; set; } = string.Empty;

    public bool IsBuiltin { get; set; }

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }
}
