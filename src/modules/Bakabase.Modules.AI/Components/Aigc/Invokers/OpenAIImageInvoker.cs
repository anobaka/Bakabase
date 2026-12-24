using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.AI.Models.Domain;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.AI.Components.Aigc.Invokers;

/// <summary>
/// OpenAI-compatible Images API: POST {endpoint}/v1/images/generations.
/// Resolves request parameters from generator <c>ParametersJson</c> with fallback to provider
/// <c>AigcConfigJson["defaults"]</c> (also accepting legacy flat/aliased keys such as <c>defaultModel</c>).
/// Requires a configured model (no hardcoded model fallback). Handles both <c>b64_json</c> and <c>url</c> outputs.
/// </summary>
public class OpenAIImageInvoker(
    IHttpClientFactory httpClientFactory,
    ILogger<OpenAIImageInvoker> logger,
    IBakabaseLocalizer localizer)
    : IAigcProviderInvoker
{
    public AiProviderKind Kind => AiProviderKind.OpenAI;
    public AigcMediaType[] SupportedMediaTypes => [AigcMediaType.Image];

    private const string DefaultEndpoint = "https://api.openai.com";

    private static readonly Dictionary<string, string> ProviderDefaultAliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["defaultModel"] = "model",
        ["defaultSize"] = "size",
        ["defaultQuality"] = "quality",
        ["defaultN"] = "n",
        ["defaultOutputFormat"] = "output_format",
        ["defaultResponseFormat"] = "response_format",
        ["defaultStyle"] = "style",
        ["defaultBackground"] = "background",
        ["defaultModeration"] = "moderation",
        ["defaultOutputCompression"] = "output_compression",
    };

    public async Task<bool> TestConnectionAsync(AiProviderDbModel config, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(config.ApiKey)) return false;
        try
        {
            using var client = CreateClient(config);
            var resp = await client.GetAsync("/v1/models", ct);
            return resp.IsSuccessStatusCode;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "OpenAI Image test connection failed");
            return false;
        }
    }

    public async Task<AigcInvocationResult> InvokeAsync(AiProviderDbModel config,
        AigcInvocationRequest request, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(config.ApiKey))
            throw new InvalidOperationException("OpenAI Image API key is not configured.");

        var providerDefaults = AigcInvokerHelpers.ParseConfigDefaults(config.AigcConfigJson);
        var body = BuildRequestBody(providerDefaults, request);

        var model = TryGetNonEmptyString(body, "model");
        if (string.IsNullOrEmpty(model))
        {
            var providerLabel = string.IsNullOrWhiteSpace(config.Name) ? config.Kind.ToString() : config.Name;
            throw TaskError(
                "BTask_Error_AigcModelMissing",
                $"No image model configured for OpenAI provider '{providerLabel}'. Set \"model\" in generator parameters or \"defaults.model\" in provider AIGC config.",
                providerLabel);
        }

        body["model"] = model;
        body["prompt"] = request.Prompt ?? string.Empty;
        if (!body.ContainsKey("n"))
        {
            body["n"] = 1;
        }

        var defaultExt = NormalizeExtension(TryGetNonEmptyString(body, "output_format")) ?? "png";
        var rawReq = body.ToJsonString();

        using var client = CreateClient(config);
        var resp = await client.PostAsJsonAsync("/v1/images/generations", body, ct);
        var rawResp = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"OpenAI Image returned {(int)resp.StatusCode}: {rawResp}");
        }

        var json = JsonNode.Parse(rawResp);
        var data = json?["data"] as JsonArray ?? [];
        var outputs = new List<AigcGenerationOutput>();
        HttpClient? downloadClient = null;
        try
        {
            foreach (var item in data)
            {
                byte[]? bytes = null;
                var ext = defaultExt;

                var b64 = item?["b64_json"]?.GetValue<string>();
                if (!string.IsNullOrEmpty(b64))
                {
                    bytes = AigcInvokerHelpers.DecodeBase64Loose(b64);
                }
                else
                {
                    var url = item?["url"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(url) &&
                        Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
                        (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps))
                    {
                        downloadClient ??= CreateDownloadClient();
                        using var dlResp = await downloadClient.GetAsync(uri, ct);
                        dlResp.EnsureSuccessStatusCode();
                        bytes = await dlResp.Content.ReadAsByteArrayAsync(ct);
                        var contentType = dlResp.Content.Headers.ContentType?.MediaType;
                        ext = AigcInvokerHelpers.GuessExtensionFromMime(contentType, defaultExt);
                    }
                }

                if (bytes == null) continue;
                outputs.Add(new AigcGenerationOutput
                {
                    MediaType = AigcMediaType.Image,
                    Content = bytes,
                    SuggestedExtension = ext,
                    Metadata = item?["revised_prompt"]?.GetValue<string>() is { } rp
                        ? new Dictionary<string, string> { ["revised_prompt"] = rp }
                        : null
                });
            }
        }
        finally
        {
            downloadClient?.Dispose();
        }

        return new AigcInvocationResult
        {
            Outputs = outputs,
            RawRequestPayload = rawReq,
            RawResponsePayload = rawResp.Length > 8 * 1024 ? rawResp[..(8 * 1024)] + "...[truncated]" : rawResp
        };
    }

    private static JsonObject BuildRequestBody(JsonObject? providerDefaults, AigcInvocationRequest request)
    {
        var body = new JsonObject();

        if (providerDefaults is not null)
        {
            // Apply aliased defaults (e.g. defaultModel -> model) first so explicit keys in the same object win.
            foreach (var (key, value) in providerDefaults)
            {
                if (!ProviderDefaultAliases.TryGetValue(key, out var targetKey)) continue;
                TrySetValue(body, targetKey, value?.DeepClone());
            }

            foreach (var (key, value) in providerDefaults)
            {
                if (ProviderDefaultAliases.ContainsKey(key)) continue;
                if (string.Equals(key, "prompt", StringComparison.OrdinalIgnoreCase)) continue;
                TrySetValue(body, key, value?.DeepClone());
            }
        }

        foreach (var (key, raw) in request.Parameters)
        {
            if (string.Equals(key, "prompt", StringComparison.OrdinalIgnoreCase)) continue;
            TrySetValue(body, key, AigcInvokerHelpers.ToJsonNode(raw));
        }

        return body;
    }

    private static void TrySetValue(JsonObject body, string key, JsonNode? value)
    {
        if (value is null) return;
        if (value is JsonValue jv && jv.TryGetValue<string>(out var s))
        {
            if (string.IsNullOrWhiteSpace(s)) return;
            body[key] = s.Trim();
            return;
        }
        body[key] = value;
    }

    private static string? TryGetNonEmptyString(JsonObject body, string key)
    {
        if (!body.TryGetPropertyIgnoreCase(key, out var node) || node is null) return null;
        try
        {
            var s = node.GetValue<string>();
            return string.IsNullOrWhiteSpace(s) ? null : s.Trim();
        }
        catch
        {
            return null;
        }
    }

    private static string? NormalizeExtension(string? outputFormat)
    {
        if (string.IsNullOrWhiteSpace(outputFormat)) return null;
        return outputFormat.Trim().ToLowerInvariant() switch
        {
            "jpeg" or "jpg" => "jpg",
            "png" => "png",
            "webp" => "webp",
            _ => null
        };
    }

    private HttpClient CreateClient(AiProviderDbModel config)
    {
        var client = httpClientFactory.CreateClient("aigc-openai-image");
        client.BaseAddress = new Uri(string.IsNullOrEmpty(config.Endpoint) ? DefaultEndpoint : config.Endpoint);
        client.Timeout = TimeSpan.FromMinutes(5);
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", config.ApiKey);
        return client;
    }

    private HttpClient CreateDownloadClient()
    {
        var client = httpClientFactory.CreateClient("aigc-openai-image-download");
        client.Timeout = TimeSpan.FromMinutes(5);
        return client;
    }

    private BTaskException TaskError(string key, string detail, params object?[] arguments) =>
        new(detail, detail) { BriefText = BTaskText.Localize(localizer, key, arguments) };
}
