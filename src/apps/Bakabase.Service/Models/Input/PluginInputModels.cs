using System.Text.Json;
using Bakabase.Modules.Acquisition.Abstractions.Serialization;
using Bakabase.Plugin.Abstractions.Slots;

namespace Bakabase.Service.Models.Input;

public sealed record PluginSetEnabledInputModel(bool Enabled);

public sealed record PluginSlotSetEnabledInputModel(bool Enabled);

public sealed record PluginCustomScopeInputModel(string DisplayName);

public sealed record PluginRebindLegacySlotInputModel(
    ProviderSlotKind Kind,
    int LegacySlotId,
    string TargetPluginId);

public sealed record PluginFeedAddInputModel(string Url, string? Name = null);

public sealed record PluginFeedInstallInputModel(string FeedId, string PluginId);

public sealed record PlatformHoldingSetHiddenInputModel(bool IsHidden);

public sealed record PlatformHoldingBindResourceInputModel(int? ResourceId, string? LocalPath = null);

public sealed record PluginValidateCookieInputModel(string Cookie);

public sealed class PluginActionInvokeInputModel
{
    [Newtonsoft.Json.JsonConverter(typeof(JsonElementNewtonsoftConverter))]
    public JsonElement? Payload { get; init; }
}

public sealed class PluginActionInvokeResponseViewModel
{
    [Newtonsoft.Json.JsonConverter(typeof(JsonElementNewtonsoftConverter))]
    public JsonElement? Result { get; init; }
}

public sealed class PluginOptionsPayloadModel
{
    [Newtonsoft.Json.JsonConverter(typeof(JsonElementNewtonsoftConverter))]
    public JsonElement? Options { get; init; }
}
