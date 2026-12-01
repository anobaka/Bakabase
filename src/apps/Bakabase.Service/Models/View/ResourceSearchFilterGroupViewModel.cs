using System.Collections.Generic;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Service.Models.View;

public record ResourceSearchFilterGroupViewModel
{
    public SearchCombinator Combinator { get; set; }
    public List<ResourceSearchFilterGroupViewModel>? Groups { get; set; }
    public List<ResourceSearchFilterViewModel>? Filters { get; set; }
    /// <summary>Display order among sibling filters and groups in a saved query.</summary>
    public int? Position { get; set; }
    public bool Disabled { get; set; }
}