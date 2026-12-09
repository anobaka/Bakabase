using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Abstractions.Models.Domain;

public record ResourceSearchFilter
{
    public ResourceSearchOwner? Owner { get; set; }
    public PropertyPool PropertyPool { get; set; }
    public int PropertyId { get; set; }
    public SearchOperation Operation { get; set; }
    public object? DbValue { get; set; }
    /// <summary>For the seen-in-list predicate, keep the current list's own first appearances
    /// out of "already seen" until the next search. Never persist this browsing context.</summary>
    [Newtonsoft.Json.JsonIgnore, System.Text.Json.Serialization.JsonIgnore]
    public Guid? ListSessionId { get; set; }
    public Property Property { get; set; } = null!;
    /// <summary>Display order among sibling filters and groups in a saved query.</summary>
    public int? Position { get; set; }
    public bool Disabled { get; set; }
}
