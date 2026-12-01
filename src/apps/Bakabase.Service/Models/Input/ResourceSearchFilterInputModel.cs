using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Service.Models.Input;

public record ResourceSearchFilterInputModel
{
    public ResourceSearchOwner? Owner { get; set; }
    public PropertyPool? PropertyPool { get; set; }
    public int? PropertyId { get; set; }
    public SearchOperation? Operation { get; set; }
    /// <summary>
    /// Serialized
    /// </summary>
    public string? DbValue { get; set; }
    /// <summary>Display order among sibling filters and groups in a saved query.</summary>
    public int? Position { get; set; }
    public bool Disabled { get; set; }
}