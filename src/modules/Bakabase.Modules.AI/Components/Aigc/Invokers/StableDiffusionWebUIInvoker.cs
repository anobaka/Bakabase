using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.AI.Models.Domain;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.AI.Components.Aigc.Invokers;

/// <summary>
/// Auto1111 / SD WebUI compatible. POST {endpoint}/sdapi/v1/txt2img.
/// </summary>
public class StableDiffusionWebUIInvoker(IHttpClientFactory httpClientFactory, ILogger<StableDiffusionWebUIInvoker> logger)
    : IAigcProviderInvoker
{
    public AiProviderKind Kind => AiProviderKind.StableDiffusionWebUI;
    public AigcMediaType[] SupportedMediaTypes => [AigcMediaType.Image];

    public async Task<bool> TestConnectionAsync(AiProviderDbModel config, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(config.Endpoint)) return false;
        try
        {
            using var client = CreateClient(config);
            var resp = await client.GetAsync("/sdapi/v1/sd-models", ct);
            return resp.IsSuccessStatusCode;
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "SD WebUI test connection failed for {Endpoint}", config.Endpoint);
            return false;
        }
    }

    public async Task<AigcInvocationResult> InvokeAsync(AiProviderDbModel config,
        AigcInvocationRequest request, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(config.Endpoint))
            throw new InvalidOperationException("SD WebUI endpoint is not configured.");

        var providerDefaults = AigcInvokerHelpers.ParseConfigDefaults(config.AigcConfigJson);

        var body = new JsonObject
        {
            ["prompt"] = request.Prompt ?? string.Empty,
            ["negative_prompt"] = request.NegativePrompt ?? string.Empty,
            ["steps"] = AigcInvokerHelpers.ResolveParam<int?>(request.Parameters, providerDefaults, "steps") ?? 20,
            ["cfg_scale"] = AigcInvokerHelpers.ResolveParam<double?>(request.Parameters, providerDefaults, "cfg_scale") ?? 7.0,
            ["width"] = AigcInvokerHelpers.ResolveParam<int?>(request.Parameters, providerDefaults, "width") ?? 512,
            ["height"] = AigcInvokerHelpers.ResolveParam<int?>(request.Parameters, providerDefaults, "height") ?? 512,
            ["batch_size"] = AigcInvokerHelpers.ResolveParam<int?>(request.Parameters, providerDefaults, "batch_size") ?? 1,
            ["n_iter"] = AigcInvokerHelpers.ResolveParam<int?>(request.Parameters, providerDefaults, "n_iter") ?? 1
        };

        var sampler = AigcInvokerHelpers.ResolveString(request.Parameters, providerDefaults, "sampler_name");
        if (!string.IsNullOrEmpty(sampler)) body["sampler_name"] = sampler;
        var seed = AigcInvokerHelpers.ResolveParam<long?>(request.Parameters, providerDefaults, "seed");
        if (seed.HasValue) body["seed"] = seed.Value;
        var modelName = AigcInvokerHelpers.ResolveString(request.Parameters, providerDefaults, "model", "model", "defaultModel");
        if (!string.IsNullOrEmpty(modelName))
        {
            body["override_settings"] = new JsonObject { ["sd_model_checkpoint"] = modelName };
        }

        var rawReq = body.ToJsonString();

        using var client = CreateClient(config);
        var resp = await client.PostAsJsonAsync("/sdapi/v1/txt2img", body, ct);
        var rawResp = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
        {
            throw new InvalidOperationException($"SD WebUI returned {(int)resp.StatusCode}: {rawResp}");
        }

        var json = JsonNode.Parse(rawResp);
        var images = json?["images"] as JsonArray ?? [];
        var outputs = new List<AigcGenerationOutput>();
        foreach (var img in images)
        {
            var b64 = img?.GetValue<string>();
            var bytes = AigcInvokerHelpers.DecodeBase64Loose(b64);
            if (bytes == null) continue;
            outputs.Add(new AigcGenerationOutput
            {
                MediaType = AigcMediaType.Image,
                Content = bytes,
                SuggestedExtension = "png"
            });
        }

        return new AigcInvocationResult
        {
            Outputs = outputs,
            RawRequestPayload = rawReq,
            RawResponsePayload = TruncatePayload(rawResp)
        };
    }

    private HttpClient CreateClient(AiProviderDbModel config)
    {
        var client = httpClientFactory.CreateClient("aigc-sd-webui");
        client.BaseAddress = new Uri(config.Endpoint!);
        client.Timeout = TimeSpan.FromMinutes(10);
        if (!string.IsNullOrEmpty(config.ApiKey))
        {
            client.DefaultRequestHeaders.Authorization =
                new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", config.ApiKey);
        }
        return client;
    }

    /// <summary>SD WebUI responses include base64 images that bloat the DB; trim them for storage.</summary>
    private static string TruncatePayload(string raw)
    {
        if (raw.Length <= 8 * 1024) return raw;
        return raw[..(8 * 1024)] + "...[truncated]";
    }
}
