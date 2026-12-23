using System;
using System.Globalization;
using Newtonsoft.Json;

namespace Bakabase.Abstractions.Components.Json;

/// <summary>
/// Serializes server-local timestamps (including <see cref="DateTimeKind.Unspecified"/> values restored from SQLite)
/// as explicit UTC ISO-8601 instants, overriding the host's timezone-free global <c>DateFormatString</c>.
/// </summary>
public sealed class ServerLocalUtcIsoDateTimeConverter : JsonConverter
{
    public override bool CanRead => false;

    public override bool CanConvert(Type objectType) =>
        objectType == typeof(DateTime) || objectType == typeof(DateTime?);

    public override void WriteJson(JsonWriter writer, object? value, JsonSerializer serializer)
    {
        if (value is not DateTime dt)
        {
            writer.WriteNull();
            return;
        }

        var utc = dt.Kind == DateTimeKind.Utc
            ? dt
            : DateTime.SpecifyKind(dt, DateTimeKind.Local).ToUniversalTime();
        writer.WriteValue(utc.ToString("O", CultureInfo.InvariantCulture));
    }

    public override object? ReadJson(JsonReader reader, Type objectType, object? existingValue, JsonSerializer serializer) =>
        throw new NotSupportedException("Use the standard JSON ISO date reader.");
}
