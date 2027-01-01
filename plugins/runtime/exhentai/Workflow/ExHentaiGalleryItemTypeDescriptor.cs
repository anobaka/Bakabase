using Bakabase.InsideWorld.Business.Workflow;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.Workflow.Abstractions.Components;

namespace Bakabase.Service.Components.Workflow;

public class ExHentaiGalleryItemTypeDescriptor : IWorkflowItemTypeDescriptor
{
    public string ItemType => WorkflowItemTypes.ExHentaiGallery;
    public string DisplayName => "ExHentai gallery";
    public System.Type ClrType => typeof(SubscriptionItem);
}
