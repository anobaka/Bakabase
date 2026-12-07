using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Service.Components.RemoteAccess;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Extensions;
using Microsoft.AspNetCore.Http.Features;
using ModelContextProtocol.Protocol;

namespace Bakabase.Service.Components.Mcp;

/// <summary>Run a catalogued action through the host pipeline with the real caller's connection and origin.</summary>
internal sealed class McpApiDispatcher(IHttpContextAccessor accessor)
{
    internal RequestDelegate Pipeline { private get; set; } = null!;

    internal async Task<CallToolResult> CallAsync(HttpContext outer, McpApiOperation op,
        IDictionary<string, JsonElement> args, CancellationToken ct)
    {
        using var output = new McpResponseBuffer();
        var child = new DefaultHttpContext { RequestServices = outer.RequestServices, User = outer.User, RequestAborted = ct };
        child.Features.Set(outer.Features.Get<IHttpConnectionFeature>());
        var response = new ToolResponseFeature(outer.Response);
        child.Features.Set<IHttpResponseFeature>(response);
        child.Response.Body = output;
        var source = outer.Request;
        var request = child.Request;
        request.Host = source.Host;
        request.Scheme = source.Scheme;
        request.Protocol = source.Protocol;
        request.PathBase = source.PathBase;
        foreach (var name in new[] { "Authorization", "Cookie", "Origin", "Referer", "Accept-Language", "User-Agent",
                     "Sec-Fetch-Site", "Sec-Fetch-Mode", "Sec-Fetch-Dest", "Sec-Fetch-User" })
            if (source.Headers.TryGetValue(name, out var value)) request.Headers[name] = value;
        request.Headers.Accept = "*/*";
        try
        {
            await McpApiRequest.BindAsync(request, op, args, ct);
            // A credential supplied for the actual operation always gets verified against
            // that operation (including its nonce, query and body).
            if (!args.TryGetValue("headers", out var headers) || !headers.TryGetProperty("Authorization", out _))
                RemoteAccessMiddleware.InheritMcpDevice(outer, child);
            child.Features.Set<IHttpMaxRequestBodySizeFeature>(new ToolBodyLimit(request));
            child.Features.Set<IHttpRequestBodyDetectionFeature>(new ToolBodyDetection(request.ContentLength > 0));
            // IHttpContextAccessor clears its current holder across every inherited async
            // context when reassigned. Isolate the child so outer middleware keeps its request.
            var culture = CultureInfo.CurrentCulture;
            var uiCulture = CultureInfo.CurrentUICulture;
            Task dispatch;
            using (ExecutionContext.SuppressFlow())
                dispatch = Task.Run(async () =>
                {
                    accessor.HttpContext = child;
                    CultureInfo.CurrentCulture = culture;
                    CultureInfo.CurrentUICulture = uiCulture;
                    try
                    {
                        await Pipeline(child);
                        await child.Response.BodyWriter.FlushAsync(ct);
                        await response.StartAsync();
                    }
                    catch (IOException) when (output.Exceeded) { }
                    finally { accessor.HttpContext = null; }
                }, ct);
            await dispatch;
            return Result(child, output);
        }
        finally { await request.Body.DisposeAsync(); }
    }

    private static CallToolResult Result(HttpContext child, McpResponseBuffer buffer)
    {
        var response = child.Response;
        var status = response.StatusCode;
        var mime = response.ContentType?.Split(';')[0] ?? "application/octet-stream";
        var result = new CallToolResult { IsError = status >= 400 };
        var uri = child.Request.GetEncodedUrl();
        if (buffer.Exceeded)
        {
            if (HttpMethods.IsGet(child.Request.Method))
                result.Content.Add(new ResourceLinkBlock { Uri = uri, Name = child.Request.Path, MimeType = mime });
            else
            {
                result.IsError = true;
                result.Content.Add(new TextContentBlock { Text = $"HTTP {status}. The operation ran, but its response exceeds the 8 MiB MCP limit." });
            }
            return result;
        }
        if (buffer.Length == 0 || status >= 300)
        {
            var meta = response.Headers.Where(h => h.Key is "Location" or "Content-Length" or "Content-Type" or "Content-Range" or "ETag" or "X-Bakabase-Remote-Access");
            result.Content.Add(new TextContentBlock { Text = $"HTTP {status}\n" + string.Join("\n", meta.Select(h => h.Key + ": " + h.Value)) });
        }
        if (buffer.Length == 0) return result;
        var bytes = buffer.GetBuffer().AsMemory(0, (int)buffer.Length);
        if (mime.StartsWith("text/", StringComparison.OrdinalIgnoreCase) || mime.Contains("json", StringComparison.OrdinalIgnoreCase)
            || mime.Contains("xml", StringComparison.OrdinalIgnoreCase))
        {
            var text = Encoding.UTF8.GetString(bytes.Span);
            result.Content.Add(new TextContentBlock { Text = text });
            if (mime.Contains("json", StringComparison.OrdinalIgnoreCase))
            {
                using var doc = JsonDocument.Parse(bytes);
                if (doc.RootElement.ValueKind == JsonValueKind.Object && doc.RootElement.TryGetProperty("code", out var code) &&
                    code.ValueKind == JsonValueKind.Number && code.TryGetInt32(out var number) && number >= 400) result.IsError = true;
            }
        }
        else result.Content.Add(new EmbeddedResourceBlock { Resource = BlobResourceContents.FromBytes(bytes, uri, mime) });
        return result;
    }

    private sealed record ToolBodyDetection(bool CanHaveBody) : IHttpRequestBodyDetectionFeature;

    private sealed class ToolBodyLimit(HttpRequest request) : IHttpMaxRequestBodySizeFeature
    {
        private long? _limit;
        public bool IsReadOnly => false;
        public long? MaxRequestBodySize
        {
            get => _limit;
            set
            {
                if (request.ContentLength > value)
                    throw new BadHttpRequestException("API request body exceeds the action's size limit.", 413);
                _limit = value;
            }
        }
    }

    // MVC uses OnCompleted for actions such as workspace switching and updating. Run them
    // when the actual response is delivered, while this request's services are still alive.
    private sealed class ToolResponseFeature(HttpResponse outer) : HttpResponseFeature
    {
        private readonly Stack<(Func<object, Task> Callback, object State)> _starting = new();
        public override void OnCompleted(Func<object, Task> callback, object state) => outer.OnCompleted(callback, state);
        public override void OnStarting(Func<object, Task> callback, object state) => _starting.Push((callback, state));
        public async Task StartAsync()
        {
            while (_starting.TryPop(out var item)) await item.Callback(item.State);
        }
    }

    private sealed class McpResponseBuffer : MemoryStream
    {
        internal bool Exceeded { get; private set; }
        private void Check(int count)
        {
            if (Length + count <= 8 * 1024 * 1024 && !Exceeded) return;
            Exceeded = true;
            throw new IOException("Response too large to embed.");
        }
        public override void Write(byte[] buffer, int offset, int count) { Check(count); base.Write(buffer, offset, count); }
        public override void Write(ReadOnlySpan<byte> buffer) { Check(buffer.Length); base.Write(buffer); }
        public override void WriteByte(byte value) { Check(1); base.WriteByte(value); }
        public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken ct)
        { Check(count); return base.WriteAsync(buffer, offset, count, ct); }
        public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken ct = default)
        { Check(buffer.Length); return base.WriteAsync(buffer, ct); }
    }
}
