using System.Text.Json;

namespace Bakabase.Modules.PluginHost.Abstractions.Models;

/// <summary>Serialize the validated UI object without changing dictionary keys or rendering ValueKind.</summary>
public sealed class PluginUiJsonConverter : Newtonsoft.Json.JsonConverter<JsonElement?>
{
    public override bool CanRead => false;

    public override void WriteJson(Newtonsoft.Json.JsonWriter writer, JsonElement? value,
        Newtonsoft.Json.JsonSerializer serializer)
    {
        if (value is { ValueKind: JsonValueKind.Object } element)
            writer.WriteRawValue(element.GetRawText());
        else
            writer.WriteNull();
    }

    public override JsonElement? ReadJson(Newtonsoft.Json.JsonReader reader, Type type, JsonElement? previous,
        bool hasPrevious, Newtonsoft.Json.JsonSerializer serializer) => throw new NotSupportedException();
}
