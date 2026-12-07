using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Net;
using System.Threading.Tasks;
using Bakabase.Modules.RemoteAccess.Abstractions.Services;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Bakabase.Service.Components.Federation;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace Bakabase.Service.Components.Mcp;

internal static class BakabaseMcp
{
    internal static void AddBakabaseMcp(this IServiceCollection services)
    {
        services.AddHttpContextAccessor();
        services.AddSingleton<McpApiCatalog>();
        services.AddSingleton<McpApiDispatcher>();
        services.AddMcpServer(o => o.ServerInfo = new Implementation
            { Name = "Bakabase", Version = typeof(BakabaseStartup).Assembly.GetName().Version!.ToString() })
            .WithHttpTransport()
            .WithListToolsHandler((context, _) =>
            {
                var request = HttpContext(context).Request;
                var chinese = McpApiDescriptions.IsChinese(request.Query["lang"], request.GetTypedHeaders().AcceptLanguage);
                return ValueTask.FromResult(context.Services!.GetRequiredService<McpApiCatalog>().List(context.Params.Cursor, chinese));
            })
            .WithCallToolHandler(async (context, ct) =>
            {
                var services = context.Services!;
                var op = services.GetRequiredService<McpApiCatalog>().Find(context.Params.Name);
                return await services.GetRequiredService<McpApiDispatcher>()
                    .CallAsync(HttpContext(context), op, context.Params.Arguments ?? new Dictionary<string, JsonElement>(), ct);
            });
    }

    private static HttpContext HttpContext(MessageContext context) =>
        context.Services!.GetRequiredService<IHttpContextAccessor>().HttpContext
            ?? throw new InvalidOperationException("Missing MCP HTTP request.");

    internal static void UseBakabaseMcp(this IApplicationBuilder app)
    {
        var dispatcher = app.ApplicationServices.GetRequiredService<McpApiDispatcher>();
        app.Use(next =>
        {
            dispatcher.Pipeline = next;
            return async context =>
            {
                if (context.Request.Path.StartsWithSegments("/mcp"))
                {
                    var req = context.Request;
                    var origin = req.Headers.Origin.ToString();
                    if (!AcceptsOrigin(context, origin) ||
                        req.Query.ContainsKey(SignedMediaUrl.QueryKey))
                    {
                        context.Response.StatusCode = StatusCodes.Status403Forbidden;
                        return;
                    }
                    // A device signature must cover the selected operation and its arguments.
                    if (RemoteRequestSignature.TryParseHeader(req.Headers.Authorization.ToString()) != null &&
                        HttpMethods.IsPost(req.Method) && req.ContentLength is not (> 0 and <= RemoteRequestSignature.MaxHashedBodyBytes))
                    {
                        context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                        return;
                    }
                }
                await next(context);
            };
        });
    }

    private static bool AcceptsOrigin(HttpContext context, string origin)
    {
        if (origin.Length == 0) return FederationAdministrationMiddleware.IsOwnOrigin(context);
        // An explicitly advertised origin also works behind a TLS-terminating reverse proxy.
        if (string.Equals(origin, context.RequestServices.GetRequiredService<IRemoteAccessService>().GetAdvertisedAddress(),
                StringComparison.OrdinalIgnoreCase)) return true;
        var host = context.Request.Host.Host.Trim('[', ']');
        return (IPAddress.TryParse(host, out _) || host.Equals("localhost", StringComparison.OrdinalIgnoreCase)) &&
               FederationAdministrationMiddleware.IsOwnOrigin(context);
    }
}
