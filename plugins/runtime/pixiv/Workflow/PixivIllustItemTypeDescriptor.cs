using Bakabase.InsideWorld.Business.Workflow;
using Bakabase.Modules.Subscription.Abstractions.Models.Domain;
using Bakabase.Modules.Workflow.Abstractions.Components;

namespace Bakabase.Service.Components.Workflow;

public class PixivIllustItemTypeDescriptor : IWorkflowItemTypeDescriptor
{
    public string ItemType => WorkflowItemTypes.PixivIllust;
    public string DisplayName => "Pixiv illustration";
    public System.Type ClrType => typeof(SubscriptionItem);
}
