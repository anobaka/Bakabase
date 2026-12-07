using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.AspNetCore.SignalR;

namespace Bakabase.Service.Components.Access;

/// <summary>Enforce expiry and logout on established connections, including the desktop's own hub.</summary>
public sealed class InstanceAccessHubFilter : IHubFilter
{
    private static readonly object Registration = new();

    public async Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next)
    {
        var http = context.Context.GetHttpContext();
        if (http?.Items.ContainsKey(InstanceAccessMiddleware.DeviceKey) != true)
        {
            if (http?.Items[InstanceAccessMiddleware.AdmissionKey] is not InstanceAccessSessions.Admission admission ||
                admission.State == "locked" || admission.Revoked.IsCancellationRequested)
            {
                context.Context.Abort();
                return;
            }
            context.Context.Items[Registration] = admission.Revoked.Register(context.Context.Abort);
        }
        await next(context);
    }

    public async Task OnDisconnectedAsync(HubLifetimeContext context, Exception? error,
        Func<HubLifetimeContext, Exception?, Task> next)
    {
        if (context.Context.Items.TryGetValue(Registration, out var value) && value is CancellationTokenRegistration registration)
            registration.Dispose();
        await next(context, error);
    }
}
