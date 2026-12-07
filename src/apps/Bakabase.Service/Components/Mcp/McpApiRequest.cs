using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Modules.RemoteAccess.Components.Pairing;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Extensions;
using Microsoft.AspNetCore.Http.Features;
using ModelContextProtocol;

namespace Bakabase.Service.Components.Mcp;

internal static class McpApiRequest
{
    internal static readonly string[] OptionalHeaders =
        ["Range", "If-None-Match", "If-Modified-Since", "Authorization", ManagedSummaryEditProof.Header];

    internal static async Task BindAsync(HttpRequest request, McpApiOperation op,
        IDictionary<string, JsonElement> args, CancellationToken ct)
    {
        var inputs = op.InputSchema.GetProperty("properties");
        foreach (var key in args.Keys)
            if (!inputs.TryGetProperty(key, out _)) throw Invalid($"Unexpected argument '{key}'.");
        if (op.InputSchema.TryGetProperty("required", out var required))
            foreach (var key in required.EnumerateArray())
                if (!args.ContainsKey(key.GetString()!)) throw Invalid($"Missing '{key.GetString()}'.");

        request.Method = op.Method;
        var path = op.Path;
        var query = new QueryBuilder();
        foreach (var group in new[] { "path", "query", "headers" })
        {
            if (!args.TryGetValue(group, out var values)) continue;
            if (values.ValueKind != JsonValueKind.Object) throw Invalid($"'{group}' must be an object.");
            var schema = inputs.GetProperty(group);
            if (schema.TryGetProperty("required", out var fields))
                foreach (var name in fields.EnumerateArray())
                    if (!values.TryGetProperty(name.GetString()!, out _)) throw Invalid($"Missing {group}.{name.GetString()}.");
            foreach (var field in values.EnumerateObject())
            {
                if (group != "query" && !schema.GetProperty("properties").TryGetProperty(field.Name, out _))
                    throw Invalid($"Unknown {group} field '{field.Name}'.");
                if (group == "headers")
                {
                    var value = Scalar(field.Value);
                    if (value.Any(char.IsControl)) throw Invalid($"Invalid header '{field.Name}'.");
                    request.Headers[field.Name] = value;
                }
                else if (group == "path")
                {
                    var segment = Scalar(field.Value);
                    if (string.IsNullOrEmpty(segment) || segment is "." or ".." || segment.Any(char.IsControl) ||
                        segment.Contains('/') || segment.Contains('\\')) throw Invalid($"Invalid path segment '{field.Name}'.");
                    path = path.Replace("{" + field.Name + "}", Uri.EscapeDataString(segment), StringComparison.Ordinal);
                }
                else if (field.Value.ValueKind == JsonValueKind.Array)
                    foreach (var value in field.Value.EnumerateArray()) query.Add(field.Name, Scalar(value));
                else if (field.Value.ValueKind != JsonValueKind.Null) query.Add(field.Name, Scalar(field.Value));
            }
        }
        request.Path = PathString.FromUriComponent(path);
        request.QueryString = query.ToQueryString();
        request.HttpContext.Features.Get<IHttpRequestFeature>()!.RawTarget =
            request.PathBase.ToUriComponent() + path + request.QueryString;

        if (!args.TryGetValue("body", out var body)) return;
        if (!op.Multipart)
        {
            var bytes = Encoding.UTF8.GetBytes(body.GetRawText());
            request.Body = new MemoryStream(bytes, writable: false);
            request.ContentLength = bytes.Length;
            request.ContentType = "application/json";
            return;
        }

        if (body.ValueKind != JsonValueKind.Object) throw Invalid("A multipart body must be an object.");
        using var form = new MultipartFormDataContent();
        foreach (var field in body.EnumerateObject())
        {
            var schema = op.BodySchema?["properties"]?[field.Name];
            if (schema == null) throw Invalid($"Unknown form field '{field.Name}'.");
            if ((string?)schema["format"] == "binary")
            {
                if (field.Value.ValueKind != JsonValueKind.Object ||
                    !field.Value.TryGetProperty("base64", out var data) || data.ValueKind != JsonValueKind.String ||
                    !data.TryGetBytesFromBase64(out var bytes) ||
                    !field.Value.TryGetProperty("fileName", out var name) || name.ValueKind != JsonValueKind.String ||
                    string.IsNullOrWhiteSpace(name.GetString()) || name.GetString()!.Any(char.IsControl))
                    throw Invalid($"'{field.Name}' requires fileName and base64.");
                form.Add(new ByteArrayContent(bytes), field.Name, name.GetString()!);
            }
            else if (field.Value.ValueKind != JsonValueKind.Null)
                form.Add(new StringContent(Scalar(field.Value)), field.Name);
        }
        var buffer = new MemoryStream();
        request.Body = buffer;
        await form.CopyToAsync(buffer, ct);
        buffer.Position = 0;
        request.ContentLength = buffer.Length;
        request.ContentType = form.Headers.ContentType!.ToString();
    }

    private static string Scalar(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString()!,
        JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False => value.GetRawText(),
        _ => throw Invalid("Expected a string, number or boolean.")
    };

    private static McpProtocolException Invalid(string message) => new(message, McpErrorCode.InvalidParams);
}
