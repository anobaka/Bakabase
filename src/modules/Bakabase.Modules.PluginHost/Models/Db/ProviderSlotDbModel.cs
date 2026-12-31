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

    /// <summary>
    /// Instance-level activation flag. Allows users to tailor which <see cref="ProviderSlotKind.PropertyValueScope"/>
    /// layers participate in property resolution and UI pickers on this Bakabase instance without deleting data.
    /// </summary>
    public bool IsEnabled { get; set; } = true;

    /// <summary>
    /// True when the slot is a user-created pure-data manual <see cref="ProviderSlotKind.PropertyValueScope"/>
    /// layer (<c>user.scope-*</c>) rather than a built-in or plugin-owned slot.
    /// </summary>
    public bool IsUserCustom { get; set; }

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }
}
