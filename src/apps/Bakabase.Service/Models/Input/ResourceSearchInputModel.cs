using System;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Input;
using Bootstrap.Models.RequestModels;

namespace Bakabase.Service.Models.Input;

public record ResourceSearchInputModel
{
    public ResourceSearchOwner? Owner { get; set; }
    public string[]? DeviceIds { get; set; }
    public ResourceSearchFilterGroupInputModel? Group { get; set; }
    public ResourceSearchOrderInputModel[]? Orders { get; set; }
    public string? Keyword { get; set; }
    /// <summary>Optional browsing session for stable paging of list appearance filters.</summary>
    public Guid? ListSessionId { get; set; }
    public int PageSize { get; set; }
    public int Page { get; set; }
    public ResourceTag[]? Tags { get; set; }

    public void StandardPageable()
    {
        if (PageSize <= 0)
        {
            PageSize = InternalOptions.DefaultSearchPageSize;
        }

        if (Page <= 0)
        {
            Page = 1;
        }
    }
}
