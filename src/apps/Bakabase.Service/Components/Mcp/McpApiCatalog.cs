using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.OpenApi.Writers;
using ModelContextProtocol;
using ModelContextProtocol.Protocol;
using Swashbuckle.AspNetCore.Swagger;

namespace Bakabase.Service.Components.Mcp;

internal sealed record McpApiOperation(string Name, string Method, string Path, JsonObject Definition,
    JsonObject? BodySchema, bool Multipart, JsonElement InputSchema);

/// <summary>One immutable catalog per running build, including routes contributed by application parts.</summary>
internal sealed class McpApiCatalog
{
    private readonly Dictionary<string, McpApiOperation> _byName = new(StringComparer.Ordinal);
    private readonly McpApiOperation[] _ordered;

    public McpApiCatalog(ISwaggerProvider swagger) : this(ReadDocument(swagger)) { }

    private static JsonObject ReadDocument(ISwaggerProvider swagger)
    {
        using var buffer = new StringWriter(CultureInfo.InvariantCulture);
        swagger.GetSwagger("v1").SerializeAsV3(new OpenApiJsonWriter(buffer));
        return JsonNode.Parse(buffer.ToString())!.AsObject();
    }

    internal McpApiCatalog(JsonObject document)
    {
        var schemas = document["components"]?["schemas"]?.AsObject() ?? new JsonObject();
        foreach (var (path, item) in document["paths"]!.AsObject().OrderBy(p => p.Key, StringComparer.Ordinal))
        foreach (var (verb, node) in item!.AsObject())
        {
            if (verb is not ("get" or "put" or "post" or "delete" or "patch" or "head" or "options" or "trace")) continue;
            var operation = node!.AsObject();
            var name = (string?)operation["operationId"] ?? Regex.Replace(verb + "_" + path.Trim('/'), "[^A-Za-z0-9_.-]+", "_").TrimEnd('_');
            if (!Regex.IsMatch(name, @"\A[A-Za-z0-9_.-]{1,64}\z") || _byName.ContainsKey(name))
            {
                var suffix = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(verb + " " + path)))[..12];
                var prefix = Regex.Replace(name, "[^A-Za-z0-9_.-]", "_");
                name = prefix[..Math.Min(prefix.Length, 51)] + "_" + suffix;
            }

            var content = operation["requestBody"]?["content"];
            var multipart = content?["multipart/form-data"] != null;
            var body = (content?[multipart ? "multipart/form-data" : "application/json"]?["schema"]
                ?? content?.AsObject().FirstOrDefault().Value?["schema"])?.AsObject();
            var input = BuildInput(operation, body, multipart, schemas);
            _byName.Add(name, new(name, verb.ToUpperInvariant(), path, operation, body, multipart, input));
        }
        _ordered = _byName.Values.OrderBy(op => op.Name, StringComparer.Ordinal).ToArray();
    }

    internal McpApiOperation Find(string name) => _byName.TryGetValue(name, out var op) ? op
        : throw new McpProtocolException($"Unknown Bakabase tool '{name}'.", McpErrorCode.InvalidParams);

    internal ListToolsResult List(string? cursor, bool chinese)
    {
        const int pageSize = 32;
        var offset = 0;
        if (cursor != null && (!int.TryParse(cursor, NumberStyles.None, CultureInfo.InvariantCulture, out offset)
                               || offset >= _ordered.Length))
            throw new McpProtocolException("Invalid tools/list cursor.", McpErrorCode.InvalidParams);
        var tools = _ordered.Skip(offset).Take(pageSize).Select(op => new Tool
        {
            Name = op.Name,
            Description = McpApiDescriptions.Describe(op, chinese) + $" ({op.Method} {op.Path})",
            InputSchema = op.InputSchema
        }).ToList();
        var next = offset + tools.Count;
        return new() { Tools = tools, NextCursor = next < _ordered.Length ? next.ToString(CultureInfo.InvariantCulture) : null };
    }

    private static JsonElement BuildInput(JsonObject operation, JsonObject? body, bool multipart, JsonObject schemas)
    {
        var properties = new JsonObject();
        var required = new JsonArray();
        var parameters = operation["parameters"]?.AsArray() ?? [];
        foreach (var group in parameters.GroupBy(p => (string)p!["in"]!))
        {
            var fields = new JsonObject();
            var requiredFields = new JsonArray();
            foreach (var param in group)
            {
                var name = (string)param!["name"]!;
                var field = param["schema"]?.DeepClone() ?? new JsonObject();
                if (param["description"] != null) field["description"] = param["description"]!.DeepClone();
                fields[name] = field;
                if ((bool?)param["required"] == true || group.Key == "path") requiredFields.Add(name);
            }
            var section = ObjectSchema(fields);
            if (requiredFields.Count > 0)
            {
                section["required"] = requiredFields;
                required.Add(group.Key);
            }
            properties[group.Key] = section;
        }
        // Several signed management routes read version and epoch from the raw query.
        // MVC's API explorer describes only model-bound query fields.
        properties["query"] ??= ObjectSchema(new JsonObject());
        properties["query"]!["additionalProperties"] = true;
        if (body != null)
        {
            properties["body"] = body.DeepClone();
            if ((bool?)operation["requestBody"]?["required"] == true) required.Add("body");
        }

        // Range reads and endpoints with their own signed protocol can receive the same
        // headers as a direct client. Connection, browser origin and identity stay with HTTP.
        properties["headers"] = ObjectSchema(new JsonObject(McpApiRequest.OptionalHeaders.Select(h =>
            KeyValuePair.Create<string, JsonNode?>(h, new JsonObject { ["type"] = "string" }))));
        var root = ObjectSchema(properties);
        if (required.Count > 0) root["required"] = required;
        var definitions = new JsonObject();
        ConvertSchema(root, definitions, schemas, multipart);
        if (definitions.Count > 0) root["$defs"] = definitions;
        return JsonSerializer.SerializeToElement(root);
    }

    private static JsonObject ObjectSchema(JsonObject properties) =>
        new() { ["type"] = "object", ["properties"] = properties, ["additionalProperties"] = false };

    // OpenAPI 3.0 references are document-relative. Give each MCP tool a standalone JSON
    // Schema, retaining shared and recursive types without expanding cycles.
    private static void ConvertSchema(JsonNode? node, JsonObject defs, JsonObject schemas, bool multipart)
    {
        if (node is JsonArray array)
        {
            foreach (var child in array) ConvertSchema(child, defs, schemas, multipart);
            return;
        }
        if (node is not JsonObject obj) return;
        const string prefix = "#/components/schemas/";
        if ((string?)obj["$ref"] is { } reference && reference.StartsWith(prefix, StringComparison.Ordinal))
        {
            var id = reference[prefix.Length..];
            obj["$ref"] = "#/$defs/" + id;
            if (!defs.ContainsKey(id))
            {
                var schema = schemas[id]?.DeepClone() ?? throw new InvalidOperationException($"Unknown OpenAPI schema {id}.");
                defs[id] = schema;
                ConvertSchema(schema, defs, schemas, multipart);
            }
        }
        if (multipart && (string?)obj["format"] == "binary")
        {
            obj.Clear();
            obj["type"] = "object";
            obj["properties"] = new JsonObject
            {
                ["fileName"] = new JsonObject { ["type"] = "string" },
                ["base64"] = new JsonObject { ["type"] = "string", ["contentEncoding"] = "base64" }
            };
            obj["required"] = new JsonArray("fileName", "base64");
        }
        // Visit schema positions only: a DTO may itself have properties named 'type' or 'format'.
        foreach (var (_, child) in obj["properties"] as JsonObject ?? []) ConvertSchema(child, defs, schemas, multipart);
        foreach (var key in new[] { "items", "additionalProperties", "allOf", "oneOf", "anyOf" })
            ConvertSchema(obj[key], defs, schemas, multipart);
        if (obj.Remove("nullable", out var nullable) && (bool?)nullable == true)
        {
            var nonNull = obj.DeepClone();
            obj.Clear();
            obj["anyOf"] = new JsonArray(nonNull, new JsonObject { ["type"] = "null" });
        }
    }
}
