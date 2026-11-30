using System.ClientModel;
using System.ClientModel.Primitives;
using Bakabase.Modules.AI.Models.Db;
using Bakabase.Modules.AI.Models.Domain;
using Microsoft.Extensions.AI;
using OpenAI;
using OpenAI.Chat;

namespace Bakabase.Modules.AI.Components.Providers.OpenAI;

/// <summary>Transport for bounded, explicitly retried background model calls.</summary>
internal static class OpenAIBackgroundCompletion
{
    internal static readonly TimeSpan NetworkTimeout = TimeSpan.FromMinutes(5);

    internal static void ApplyThinking(ChatOptions options, bool enableThinking)
    {
        options.Reasoning ??= new ReasoningOptions();
        options.Reasoning.Effort = enableThinking ? ReasoningEffort.Low : ReasoningEffort.None;
        options.AdditionalProperties ??= new AdditionalPropertiesDictionary();
        options.AdditionalProperties.TryGetValue(OpenAIChatTemplateClient.TemplateKwargsKey, out var existing);
        var kwargs = OpenAIChatTemplateClient.MergeKwargs(existing);
        kwargs["enable_thinking"] = enableThinking;
        // Override CLI/saved template effort for Low. The template does not
        // accept "none" here, so its None mode controls only enable_thinking.
        if (enableThinking) kwargs["reasoning_effort"] = "low";
        else kwargs.Remove("reasoning_effort");
        options.AdditionalProperties[OpenAIChatTemplateClient.TemplateKwargsKey] = kwargs;
    }

    internal static bool UsesLocalQwenTemplate(AiProviderDbModel config, string modelId, IChatClient client)
    {
        if (config.Kind != AiProviderKind.OpenAI || !modelId.Contains("qwen", StringComparison.OrdinalIgnoreCase) ||
            client.GetService<ChatClient>() is not { } openAiClient) return false;
#pragma warning disable OPENAI001 // Inspect the effective endpoint selected by the provider factory.
        return UsesLocalQwenTemplate(config.Kind, modelId, openAiClient.Endpoint);
#pragma warning restore OPENAI001
    }

    internal static bool UsesLocalQwenTemplate(AiProviderKind kind, string modelId, Uri endpoint)
    {
        if (kind != AiProviderKind.OpenAI || !modelId.Contains("qwen", StringComparison.OrdinalIgnoreCase)) return false;
        return LocalModelEndpoint.IsLocal(endpoint);
    }

    internal static IChatClient ConfigureTransport(IChatClient client, AiProviderDbModel config, string modelId,
        TimeSpan? networkTimeout = null)
    {
        if (client.GetService<ChatClient>() is not { } openAiClient) return client;

        var options = new OpenAIClientOptions
        {
#pragma warning disable OPENAI001 // Preserve the endpoint resolved by the provider factory.
            Endpoint = openAiClient.Endpoint,
#pragma warning restore OPENAI001
            NetworkTimeout = networkTimeout ?? NetworkTimeout,
            // Retrying a timed-out generation repeats expensive work. Let the
            // task surface the failure and leave an explicit retry to the user.
            RetryPolicy = new ClientRetryPolicy(maxRetries: 0)
        };
        IChatClient configured = new OpenAIClient(new ApiKeyCredential(config.ApiKey!), options).GetChatClient(modelId).AsIChatClient();
        return UsesLocalQwenTemplate(config, modelId, client) ? new OpenAIChatTemplateClient(configured) : configured;
    }
}
