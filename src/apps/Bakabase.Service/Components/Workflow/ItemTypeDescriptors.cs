using Bakabase.InsideWorld.Business.Workflow;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.Workflow.Abstractions.Components;

namespace Bakabase.Service.Components.Workflow;

/// <summary>Item type for the heterogeneous "any subscription source" fallback.</summary>
public class SubscriptionAnyItemTypeDescriptor : IWorkflowItemTypeDescriptor
{
    public string ItemType => WorkflowItemTypes.SubscriptionAny;
    public string DisplayName => "Subscription item (any source)";
    public System.Type ClrType => typeof(SubscriptionItem);
}

public class SearchQueryItemTypeDescriptor : IWorkflowItemTypeDescriptor
{
    public string ItemType => WorkflowItemTypes.SearchQuery;
    public string DisplayName => "Search query";
    public System.Type ClrType => typeof(WorkflowQueryItem);
}

public class DownloaderCompletedItemTypeDescriptor : IWorkflowItemTypeDescriptor
{
    public string ItemType => WorkflowItemTypes.DownloaderCompleted;
    public string DisplayName => "Downloader: completed task";
    public System.Type ClrType => typeof(DownloaderCompletedPayload);
}
