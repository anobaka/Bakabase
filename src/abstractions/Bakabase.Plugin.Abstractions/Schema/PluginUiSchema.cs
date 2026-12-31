using System.Text.Json;
using System.Text.Json.Serialization;

namespace Bakabase.Plugin.Abstractions.Schema;

public enum PluginSchemaFieldKind
{
    Text = 1,
    Secret = 2,
    Number = 3,
    Boolean = 4,
    Select = 5,
    MultiSelect = 6,
    CookieCapture = 7,
    NamingTemplate = 8,
    RemoteSelect = 9
}

public sealed record PluginSelectOption(
    [property: JsonPropertyName("value")] string Value,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("description")] string? Description = null);

public sealed record PluginFieldVisibilityRule(
    [property: JsonPropertyName("field")] string Field,
    [property: JsonPropertyName("equalsValue")] string EqualsValue);

public sealed record PluginFormFieldSchema
{
    [JsonPropertyName("key")]
    public string Key { get; init; } = string.Empty;

    [JsonPropertyName("label")]
    public string Label { get; init; } = string.Empty;

    [JsonPropertyName("description")]
    public string? Description { get; init; }

    [JsonPropertyName("placeholder")]
    public string? Placeholder { get; init; }

    [JsonPropertyName("kind")]
    public PluginSchemaFieldKind Kind { get; init; } = PluginSchemaFieldKind.Text;

    [JsonPropertyName("required")]
    public bool Required { get; init; }

    [JsonPropertyName("defaultValueJson")]
    public string? DefaultValueJson { get; init; }

    [JsonPropertyName("options")]
    public IReadOnlyList<PluginSelectOption>? Options { get; init; }

    /// <summary>
    /// Plugin action name invoked via <c>/plugins/{pluginId}/actions/{remoteOptionsAction}</c>
    /// when <see cref="Kind"/> is <see cref="PluginSchemaFieldKind.RemoteSelect"/>.
    /// </summary>
    [JsonPropertyName("remoteOptionsAction")]
    public string? RemoteOptionsAction { get; init; }

    /// <summary>
    /// Initial login page URL opened by the embedded cookie capture flow when
    /// <see cref="Kind"/> is <see cref="PluginSchemaFieldKind.CookieCapture"/>.
    /// </summary>
    [JsonPropertyName("cookieCaptureUrl")]
    public string? CookieCaptureUrl { get; init; }

    [JsonPropertyName("visibleWhen")]
    public PluginFieldVisibilityRule? VisibleWhen { get; init; }
}

public sealed record PluginFormSchema
{
    [JsonPropertyName("title")]
    public string? Title { get; init; }

    [JsonPropertyName("fields")]
    public IReadOnlyList<PluginFormFieldSchema> Fields { get; init; } = [];
}

public sealed record PluginHoldingColumnSchema(
    [property: JsonPropertyName("key")] string Key,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("sortable")] bool Sortable = false);

public sealed record PluginHoldingRowActionSchema(
    [property: JsonPropertyName("actionId")] string ActionId,
    [property: JsonPropertyName("label")] string Label,
    [property: JsonPropertyName("requiresConfirmation")] bool RequiresConfirmation = false);

public sealed record PluginHoldingTableSchema
{
    [JsonPropertyName("extraColumns")]
    public IReadOnlyList<PluginHoldingColumnSchema> ExtraColumns { get; init; } = [];

    [JsonPropertyName("rowActions")]
    public IReadOnlyList<PluginHoldingRowActionSchema> RowActions { get; init; } = [];
}
