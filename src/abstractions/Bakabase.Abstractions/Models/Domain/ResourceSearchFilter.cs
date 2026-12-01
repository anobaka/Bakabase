using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.Domain;

public record ResourceSearchFilter
{
    public ResourceSearchOwner? Owner { get; set; }
    public PropertyPool PropertyPool { get; set; }
    public int PropertyId { get; set; }
    public SearchOperation Operation { get; set; }
    public object? DbValue { get; set; }
    public Property Property { get; set; } = null!;
    /// <summary>Display order among sibling filters and groups in a saved query.</summary>
    public int? Position { get; set; }
    public bool Disabled { get; set; }
}