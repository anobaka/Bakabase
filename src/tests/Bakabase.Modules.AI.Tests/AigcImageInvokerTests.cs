using System.Net;
using System.Net.Http.Headers;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Bakabase.Abstractions.Components.Localization;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.Modules.AI.Components.Aigc;
using Bakabase.Modules.AI.Components.Aigc.Invokers;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.AI.Models.Domain;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Logging.Abstractions;

namespace Bakabase.Modules.AI.Tests;

[TestClass]
public sealed class AigcImageInvokerTests
{
    private static readonly byte[] SamplePngBytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    [TestMethod]
    public async Task OpenAI_UsesNestedDefaultsObjectAndIgnoresOuterProviderMetadata()
    {
        JsonNode? capturedBody = null;
        var factory = new StubHttpClientFactory((_, req, _) =>
        {
            var raw = req.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
            capturedBody = JsonNode.Parse(raw);
            var payload = JsonSerializer.Serialize(new
            {
                data = new[] { new { b64_json = Convert.ToBase64String(SamplePngBytes) } }
            });
            return Task.FromResult(JsonResponse(payload));
        });

        var invoker = new OpenAIImageInvoker(factory, NullLogger<OpenAIImageInvoker>.Instance, CreateLocalizer());
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.OpenAI,
            Name = "OpenAI Nested",
            ApiKey = "sk-test",
            AigcConfigJson = """
            {
              "providerNote": "must-not-leak",
              "defaults": {
                "model": "gpt-image-nested",
                "size": "1536x1024",
                "quality": "high"
              }
            }
            """
        };
        var request = new AigcInvocationRequest
        {
            Prompt = "mountains",
            Parameters = new Dictionary<string, object?> { ["model"] = "" }
        };

        var result = await invoker.InvokeAsync(provider, request, CancellationToken.None);

        Assert.IsNotNull(capturedBody);
        Assert.AreEqual("gpt-image-nested", capturedBody["model"]?.GetValue<string>());
        Assert.AreEqual("1536x1024", capturedBody["size"]?.GetValue<string>());
        Assert.AreEqual("high", capturedBody["quality"]?.GetValue<string>());
        Assert.IsNull(capturedBody["providerNote"], "Outer provider metadata outside defaults must not leak into request body");
        Assert.IsNull(capturedBody["defaults"], "defaults wrapper must not be sent verbatim");
        Assert.IsNull(capturedBody["response_format"]);
        Assert.AreEqual(1, result.Outputs.Count);
    }

    [TestMethod]
    public async Task GeminiAndSdWebUI_SupportNestedDefaultsObject()
    {
        string? geminiUrl = null;
        JsonNode? sdBody = null;
        var factory = new StubHttpClientFactory((name, req, _) =>
        {
            if (name == "aigc-gemini-image")
            {
                geminiUrl = req.RequestUri?.PathAndQuery;
                var payload = JsonSerializer.Serialize(new
                {
                    candidates = new[]
                    {
                        new
                        {
                            content = new
                            {
                                parts = new[]
                                {
                                    new
                                    {
                                        inlineData = new
                                        {
                                            mimeType = "image/png",
                                            data = Convert.ToBase64String(SamplePngBytes)
                                        }
                                    }
                                }
                            }
                        }
                    }
                });
                return Task.FromResult(JsonResponse(payload));
            }

            sdBody = JsonNode.Parse(req.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
            return Task.FromResult(JsonResponse(JsonSerializer.Serialize(new
            {
                images = new[] { Convert.ToBase64String(SamplePngBytes) }
            })));
        });

        var gemini = new GeminiImageInvoker(factory, NullLogger<GeminiImageInvoker>.Instance, CreateLocalizer());
        await gemini.InvokeAsync(
            new AiProviderDbModel
            {
                Kind = AiProviderKind.Gemini,
                Name = "Gemini",
                ApiKey = "AIza-test",
                AigcConfigJson = """{"defaults": {"model": "gemini-nested-image"}}"""
            },
            new AigcInvocationRequest { Prompt = "ocean" },
            CancellationToken.None);
        StringAssert.Contains(geminiUrl!, "/v1beta/models/gemini-nested-image:generateContent");

        var sd = new StableDiffusionWebUIInvoker(factory, NullLogger<StableDiffusionWebUIInvoker>.Instance);
        await sd.InvokeAsync(
            new AiProviderDbModel
            {
                Kind = AiProviderKind.StableDiffusionWebUI,
                Name = "SD",
                Endpoint = "http://127.0.0.1:7860",
                AigcConfigJson = """{"defaults": {"steps": 32, "width": 896, "model": "nested.safetensors"}}"""
            },
            new AigcInvocationRequest { Prompt = "forest" },
            CancellationToken.None);
        Assert.IsNotNull(sdBody);
        Assert.AreEqual(32, sdBody["steps"]?.GetValue<int>());
        Assert.AreEqual(896, sdBody["width"]?.GetValue<int>());
        Assert.AreEqual("nested.safetensors", sdBody["override_settings"]?["sd_model_checkpoint"]?.GetValue<string>());
    }

    [TestMethod]
    public async Task OpenAI_UsesProviderDefaultModelAndOmitsResponseFormatByDefault()
    {
        JsonNode? capturedBody = null;
        string? capturedPath = null;
        var factory = new StubHttpClientFactory((name, req, _) =>
        {
            capturedPath = req.RequestUri?.AbsolutePath;
            var raw = req.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
            capturedBody = JsonNode.Parse(raw);
            var payload = JsonSerializer.Serialize(new
            {
                data = new[] { new { b64_json = Convert.ToBase64String(SamplePngBytes) } }
            });
            return Task.FromResult(JsonResponse(payload));
        });

        var invoker = new OpenAIImageInvoker(factory, NullLogger<OpenAIImageInvoker>.Instance, CreateLocalizer());
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.OpenAI,
            Name = "My OpenAI",
            ApiKey = "sk-test",
            AigcConfigJson = """
            {
              // Provider defaults
              "defaultModel": "gpt-image-custom",
              "defaultSize": "1536x1024"
            }
            """
        };
        var request = new AigcInvocationRequest
        {
            Prompt = "a cat",
            Parameters = new Dictionary<string, object?> { ["model"] = "" }
        };

        var result = await invoker.InvokeAsync(provider, request, CancellationToken.None);

        Assert.AreEqual("/v1/images/generations", capturedPath);
        Assert.IsNotNull(capturedBody);
        Assert.AreEqual("gpt-image-custom", capturedBody["model"]?.GetValue<string>());
        Assert.AreEqual("1536x1024", capturedBody["size"]?.GetValue<string>());
        Assert.AreEqual("a cat", capturedBody["prompt"]?.GetValue<string>());
        Assert.AreEqual(1, capturedBody["n"]?.GetValue<int>());
        Assert.IsNull(capturedBody["response_format"], "response_format must not be sent unless explicitly configured");
        Assert.IsNull(capturedBody["defaultModel"], "provider alias keys must not leak into the request body");
        Assert.AreEqual(1, result.Outputs.Count);
        CollectionAssert.AreEqual(SamplePngBytes, result.Outputs[0].Content);
        Assert.AreEqual("png", result.Outputs[0].SuggestedExtension);
    }

    [TestMethod]
    public async Task OpenAI_GeneratorParametersOverrideProviderDefaultsAndForwardCustomFields()
    {
        JsonNode? capturedBody = null;
        var factory = new StubHttpClientFactory((_, req, _) =>
        {
            var raw = req.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
            capturedBody = JsonNode.Parse(raw);
            var payload = JsonSerializer.Serialize(new
            {
                data = new[] { new { b64_json = Convert.ToBase64String(SamplePngBytes) } }
            });
            return Task.FromResult(JsonResponse(payload));
        });

        var invoker = new OpenAIImageInvoker(factory, NullLogger<OpenAIImageInvoker>.Instance, CreateLocalizer());
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.OpenAI,
            Name = "OpenAI",
            ApiKey = "sk-test",
            AigcConfigJson = """{"defaultModel": "provider-model", "defaultSize": "1024x1024", "defaultResponseFormat": "b64_json"}"""
        };
        var request = new AigcInvocationRequest
        {
            Prompt = "a forest",
            Parameters = ParseParameters("""
            {
              "model": "generator-model",
              "quality": "high",
              "output_format": "webp",
              "background": "transparent"
            }
            """)
        };

        var result = await invoker.InvokeAsync(provider, request, CancellationToken.None);

        Assert.IsNotNull(capturedBody);
        Assert.AreEqual("generator-model", capturedBody["model"]?.GetValue<string>());
        Assert.AreEqual("1024x1024", capturedBody["size"]?.GetValue<string>());
        Assert.AreEqual("high", capturedBody["quality"]?.GetValue<string>());
        Assert.AreEqual("webp", capturedBody["output_format"]?.GetValue<string>());
        Assert.AreEqual("transparent", capturedBody["background"]?.GetValue<string>());
        Assert.AreEqual("b64_json", capturedBody["response_format"]?.GetValue<string>());
        Assert.AreEqual("webp", result.Outputs[0].SuggestedExtension);
    }

    [TestMethod]
    public async Task OpenAI_ThrowsLocalizedConfigErrorWhenNoModelConfigured()
    {
        var called = false;
        var factory = new StubHttpClientFactory((_, _, _) =>
        {
            called = true;
            return Task.FromResult(JsonResponse("{}"));
        });

        var invoker = new OpenAIImageInvoker(factory, NullLogger<OpenAIImageInvoker>.Instance, CreateLocalizer());
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.OpenAI,
            Name = "OpenAI Studio",
            ApiKey = "sk-test",
            AigcConfigJson = """{"defaultModel": "   "}"""
        };
        var request = new AigcInvocationRequest
        {
            Prompt = "a dog",
            Parameters = new Dictionary<string, object?>()
        };

        var ex = await Assert.ThrowsExactlyAsync<BTaskException>(() =>
            invoker.InvokeAsync(provider, request, CancellationToken.None));

        Assert.IsFalse(called, "Should fail before making any HTTP call when model is missing");
        Assert.IsNotNull(ex.BriefText);
        StringAssert.Contains(ex.Message, "OpenAI Studio");
    }

    [TestMethod]
    public async Task OpenAI_DownloadsUrlOutputWithoutLeakingAuthorizationHeader()
    {
        AuthenticationHeaderValue? downloadAuthHeader = null;
        var factory = new StubHttpClientFactory((clientName, req, _) =>
        {
            if (req.RequestUri!.AbsolutePath == "/v1/images/generations")
            {
                var payload = JsonSerializer.Serialize(new
                {
                    data = new[] { new { url = "https://cdn.example.com/generated/out.jpg" } }
                });
                return Task.FromResult(JsonResponse(payload));
            }

            Assert.AreEqual("aigc-openai-image-download", clientName);
            downloadAuthHeader = req.Headers.Authorization;
            var imgResp = new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(SamplePngBytes)
            };
            imgResp.Content.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
            return Task.FromResult(imgResp);
        });

        var invoker = new OpenAIImageInvoker(factory, NullLogger<OpenAIImageInvoker>.Instance, CreateLocalizer());
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.OpenAI,
            Name = "Compatible Proxy",
            ApiKey = "sk-secret",
            AigcConfigJson = """{"defaultModel": "proxy-image-1"}"""
        };

        var result = await invoker.InvokeAsync(provider, new AigcInvocationRequest { Prompt = "sky" }, CancellationToken.None);

        Assert.IsNull(downloadAuthHeader, "API key must not be sent when fetching signed image URLs");
        Assert.AreEqual(1, result.Outputs.Count);
        CollectionAssert.AreEqual(SamplePngBytes, result.Outputs[0].Content);
        Assert.AreEqual("jpg", result.Outputs[0].SuggestedExtension);
    }

    [TestMethod]
    public async Task Gemini_UsesProviderDefaultModelAndThrowsWhenMissing()
    {
        string? capturedUrl = null;
        var factory = new StubHttpClientFactory((_, req, _) =>
        {
            capturedUrl = req.RequestUri?.PathAndQuery;
            var payload = JsonSerializer.Serialize(new
            {
                candidates = new[]
                {
                    new
                    {
                        content = new
                        {
                            parts = new[]
                            {
                                new
                                {
                                    inlineData = new
                                    {
                                        mimeType = "image/png",
                                        data = Convert.ToBase64String(SamplePngBytes)
                                    }
                                }
                            }
                        }
                    }
                }
            });
            return Task.FromResult(JsonResponse(payload));
        });

        var invoker = new GeminiImageInvoker(factory, NullLogger<GeminiImageInvoker>.Instance, CreateLocalizer());
        var providerWithDefault = new AiProviderDbModel
        {
            Kind = AiProviderKind.Gemini,
            Name = "My Gemini",
            ApiKey = "AIza-test",
            AigcConfigJson = """{"defaultModel": "gemini-custom-image"}"""
        };

        var result = await invoker.InvokeAsync(
            providerWithDefault,
            new AigcInvocationRequest
            {
                Prompt = "sunset",
                Parameters = new Dictionary<string, object?> { ["model"] = "" }
            },
            CancellationToken.None);

        Assert.IsNotNull(capturedUrl);
        StringAssert.Contains(capturedUrl, "/v1beta/models/gemini-custom-image:generateContent");
        Assert.AreEqual(1, result.Outputs.Count);

        var providerWithoutModel = new AiProviderDbModel
        {
            Kind = AiProviderKind.Gemini,
            Name = "My Gemini",
            ApiKey = "AIza-test"
        };

        await Assert.ThrowsExactlyAsync<BTaskException>(() =>
            invoker.InvokeAsync(providerWithoutModel, new AigcInvocationRequest { Prompt = "sunset" }, CancellationToken.None));
    }

    [TestMethod]
    public async Task StableDiffusionWebUI_AppliesProviderDefaultsAndAllowsGeneratorOverrides()
    {
        JsonNode? capturedBody = null;
        var factory = new StubHttpClientFactory((_, req, _) =>
        {
            var raw = req.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
            capturedBody = JsonNode.Parse(raw);
            var payload = JsonSerializer.Serialize(new
            {
                images = new[] { Convert.ToBase64String(SamplePngBytes) }
            });
            return Task.FromResult(JsonResponse(payload));
        });

        var invoker = new StableDiffusionWebUIInvoker(factory, NullLogger<StableDiffusionWebUIInvoker>.Instance);
        var provider = new AiProviderDbModel
        {
            Kind = AiProviderKind.StableDiffusionWebUI,
            Name = "Local SD",
            Endpoint = "http://127.0.0.1:7860",
            AigcConfigJson = """
            {
              "sampler_name": "DPM++ 2M Karras",
              "cfg_scale": 6.5,
              "steps": 28,
              "width": 768,
              "height": 1024,
              "defaultModel": "base-checkpoint.safetensors"
            }
            """
        };
        var request = new AigcInvocationRequest
        {
            Prompt = "landscape",
            Parameters = ParseParameters("""{"steps": 35, "seed": 0}""")
        };

        var result = await invoker.InvokeAsync(provider, request, CancellationToken.None);

        Assert.IsNotNull(capturedBody);
        Assert.AreEqual(35, capturedBody["steps"]?.GetValue<int>());
        Assert.AreEqual(6.5, capturedBody["cfg_scale"]?.GetValue<double>());
        Assert.AreEqual(768, capturedBody["width"]?.GetValue<int>());
        Assert.AreEqual(1024, capturedBody["height"]?.GetValue<int>());
        Assert.AreEqual("DPM++ 2M Karras", capturedBody["sampler_name"]?.GetValue<string>());
        Assert.AreEqual(0L, capturedBody["seed"]?.GetValue<long>());
        Assert.AreEqual("base-checkpoint.safetensors", capturedBody["override_settings"]?["sd_model_checkpoint"]?.GetValue<string>());
        Assert.AreEqual(1, result.Outputs.Count);
    }

    private static Dictionary<string, object?> ParseParameters(string json) =>
        JsonSerializer.Deserialize<Dictionary<string, object?>>(json, new JsonSerializerOptions
        {
            ReadCommentHandling = JsonCommentHandling.Skip,
            AllowTrailingCommas = true
        }) ?? new Dictionary<string, object?>();

    private static HttpResponseMessage JsonResponse(string json, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static IBakabaseLocalizer CreateLocalizer() =>
        DispatchProxy.Create<IBakabaseLocalizer, StubLocalizerProxy>();

    private sealed class StubHttpClientFactory(
        Func<string, HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler)
        : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) =>
            new(new DelegateHandler(name, handler), disposeHandler: true);

        private sealed class DelegateHandler(
            string name,
            Func<string, HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler)
            : HttpMessageHandler
        {
            protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
                handler(name, request, cancellationToken);
        }
    }

    private class StubLocalizerProxy : DispatchProxy
    {
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args)
        {
            if (targetMethod?.ReturnType == typeof(LocalizedString))
            {
                var key = args?.FirstOrDefault()?.ToString() ?? string.Empty;
                return new LocalizedString(key, key, resourceNotFound: false);
            }
            return targetMethod?.ReturnType == typeof(string) ? string.Empty : null;
        }
    }
}
