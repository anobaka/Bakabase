using System.Text.Json;
using System.Text.Json.Nodes;

namespace Bakabase.Modules.AI.Components.Aigc.Invokers;

/// <summary>
/// Small helpers shared across AIGC invokers.
/// </summary>
internal static class AigcInvokerHelpers
{
    /// <summary>
    /// JSON parse options that tolerate `//` comments in user-supplied config payloads.
    /// The frontend may also strip them before save, but backend tolerance keeps things robust.
    /// </summary>
    public static readonly JsonDocumentOptions LenientJsonDocumentOptions = new()
    {
        CommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
    };

    public static JsonNode? ParseLenient(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try { return JsonNode.Parse(json, documentOptions: LenientJsonDocumentOptions); }
        catch { return null; }
    }

    /// <summary>
    /// Parse provider-level AIGC request defaults from <c>AiProviderDbModel.AigcConfigJson</c>.
    /// Prefers the canonical nested <c>{ "defaults": { ... } }</c> object so provider-level
    /// settings outside <c>defaults</c> never leak into request payloads; falls back to the
    /// root object for legacy flat/aliased configs.
    /// </summary>
    public static JsonObject? ParseConfigDefaults(string? aigcConfigJson)
    {
        if (ParseLenient(aigcConfigJson) is not JsonObject root) return null;
        if (root.TryGetPropertyIgnoreCase("defaults", out var nested) && nested is JsonObject defaultsObj)
        {
            return defaultsObj;
        }
        return root;
    }

    public static bool TryGetPropertyIgnoreCase(this JsonObject obj, string key, out JsonNode? value)
    {
        if (obj.TryGetPropertyValue(key, out value)) return true;
        foreach (var kv in obj)
        {
            if (string.Equals(kv.Key, key, StringComparison.OrdinalIgnoreCase))
            {
                value = kv.Value;
                return true;
            }
        }
        value = null;
        return false;
    }

    public static string? ResolveString(
        IReadOnlyDictionary<string, object?> parameters,
        JsonObject? providerDefaults,
        string paramKey,
        params string[] providerKeys)
    {
        var fromParam = parameters.GetParam<string?>(paramKey);
        if (!string.IsNullOrWhiteSpace(fromParam)) return fromParam.Trim();

        if (providerDefaults is not null)
        {
            var keys = providerKeys.Length > 0 ? providerKeys : [paramKey];
            foreach (var key in keys)
            {
                if (!providerDefaults.TryGetPropertyIgnoreCase(key, out var node) || node is null) continue;
                try
                {
                    var s = node.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(s)) return s.Trim();
                }
                catch
                {
                    // Ignore non-string value
                }
            }
        }

        return null;
    }

    public static T? ResolveParam<T>(
        IReadOnlyDictionary<string, object?> parameters,
        JsonObject? providerDefaults,
        string paramKey,
        params string[] providerKeys)
    {
        if (parameters.TryGetValue(paramKey, out var raw) && raw is not null &&
            raw is not JsonElement { ValueKind: JsonValueKind.Null or JsonValueKind.Undefined })
        {
            var converted = parameters.GetParam<T>(paramKey);
            if (converted is not null) return converted;
        }

        if (providerDefaults is not null)
        {
            var keys = providerKeys.Length > 0 ? providerKeys : [paramKey];
            foreach (var key in keys)
            {
                if (!providerDefaults.TryGetPropertyIgnoreCase(key, out var node) || node is null) continue;
                try
                {
                    return node.Deserialize<T>();
                }
                catch
                {
                    // Ignore incompatible value
                }
            }
        }

        return default;
    }

    public static JsonNode? ToJsonNode(object? raw)
    {
        if (raw is null) return null;
        return raw switch
        {
            JsonNode jn => jn.DeepClone(),
            JsonElement je => je.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined
                ? null
                : JsonNode.Parse(je.GetRawText()),
            _ => JsonSerializer.SerializeToNode(raw)
        };
    }

    public static T? GetParam<T>(this IReadOnlyDictionary<string, object?> parameters, string key, T? fallback = default)
    {
        if (!parameters.TryGetValue(key, out var raw) || raw is null) return fallback;

        if (raw is T direct) return direct;

        try
        {
            if (raw is JsonElement je)
            {
                return je.Deserialize<T>();
            }

            return (T?)Convert.ChangeType(raw, typeof(T));
        }
        catch
        {
            return fallback;
        }
    }

    public static string ResolveTemplate(string? template, IReadOnlyDictionary<string, string?> tokens)
    {
        if (string.IsNullOrEmpty(template)) return string.Empty;
        var result = template;
        foreach (var (k, v) in tokens)
        {
            result = result.Replace("{" + k + "}", v ?? string.Empty);
        }
        return result;
    }

    /// <summary>
    /// Resolve a simple JSONPath-like expression against a JsonNode.
    /// Supports: $.a.b, $.a[0], $.a[*].b. Returns flattened list of leaf nodes.
    /// </summary>
    public static List<JsonNode?> SelectNodes(JsonNode? root, string path)
    {
        var results = new List<JsonNode?> { root };
        if (string.IsNullOrEmpty(path)) return results;

        var trimmed = path.StartsWith("$.") ? path[2..]
            : path.StartsWith("$") ? path[1..]
            : path;

        // Tokenize on '.' but treat '[...]' as part of the previous segment
        var i = 0;
        while (i < trimmed.Length)
        {
            // Read property name up to '.' or '['
            var start = i;
            while (i < trimmed.Length && trimmed[i] != '.' && trimmed[i] != '[') i++;
            var name = trimmed[start..i];
            if (!string.IsNullOrEmpty(name))
            {
                results = results.Select(n => n is JsonObject jo && jo.TryGetPropertyValue(name, out var v) ? v : null).ToList();
            }

            // Handle bracket index segments
            while (i < trimmed.Length && trimmed[i] == '[')
            {
                var endIdx = trimmed.IndexOf(']', i);
                if (endIdx < 0) break;
                var idx = trimmed[(i + 1)..endIdx];
                if (idx == "*")
                {
                    results = results.SelectMany(n => n is JsonArray arr ? arr.AsEnumerable() : []).ToList();
                }
                else if (int.TryParse(idx, out var iv))
                {
                    results = results.Select(n => n is JsonArray arr && iv < arr.Count ? arr[iv] : null).ToList();
                }
                i = endIdx + 1;
            }

            if (i < trimmed.Length && trimmed[i] == '.') i++;
        }

        return results;
    }

    public static byte[]? DecodeBase64Loose(string? value)
    {
        if (string.IsNullOrEmpty(value)) return null;
        // Tolerate "data:image/png;base64,..." prefix
        var commaIdx = value.IndexOf(',');
        if (value.StartsWith("data:") && commaIdx > 0) value = value[(commaIdx + 1)..];
        try { return Convert.FromBase64String(value); } catch { return null; }
    }

    public static string GuessExtensionFromMime(string? mime, string fallback)
    {
        if (string.IsNullOrEmpty(mime)) return fallback;
        return mime.ToLowerInvariant() switch
        {
            "image/png" => "png",
            "image/jpeg" or "image/jpg" => "jpg",
            "image/webp" => "webp",
            "image/gif" => "gif",
            "video/mp4" => "mp4",
            "video/webm" => "webm",
            "audio/mpeg" => "mp3",
            "audio/wav" or "audio/x-wav" => "wav",
            "text/plain" => "txt",
            "application/json" => "json",
            _ => fallback
        };
    }
}
