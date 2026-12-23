using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using Bakabase.Abstractions.Components.Configuration;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Models.Constants.AdditionalItems;
using Bakabase.InsideWorld.Models.Constants.Aos;
using Bakabase.Modules.Collection.Abstractions.Models.Domain.Constants;
using Bakabase.Modules.RemoteAccess.Abstractions.Models;

namespace Bakabase.Service.Components;

/// <summary>
/// Offline Dart constants/enum generator for the Flutter mobile app.
/// Mirrors server-side enum integer values and static configuration so mobile
/// never hand-maintains fragile numeric literals.
/// </summary>
public static class BakabaseDartConstantsGenerator
{
    private static readonly Type[] MobileEnumTypes =
    [
        typeof(ResourceAdditionalItem),
        typeof(PropertyPool),
        typeof(InternalProperty),
        typeof(ReservedProperty),
        typeof(PropertyType),
        typeof(PropertyValueScope),
        typeof(SearchOperation),
        typeof(SearchCombinator),
        typeof(ResourceSearchSortableProperty),
        typeof(RemoteAccessMode),
        typeof(RemoteDevicePlatform),
        typeof(ServerKind),
        typeof(PairingFailure),
        typeof(DataOrigin),
        typeof(MediaType),
        typeof(CollectionMemberFilter)
    ];

    public static string Generate()
    {
        var sb = new StringBuilder();
        sb.AppendLine("// GENERATED CODE — DO NOT MODIFY BY HAND.");
        sb.AppendLine("// Source: Bakabase.Service (BakabaseDartConstantsGenerator) via Bakabase.Cli dart-constants.");
        sb.AppendLine("// Regenerate with `cd src/web && yarn run gen-sdk`.");
        sb.AppendLine("library;");
        sb.AppendLine();

        foreach (var enumType in MobileEnumTypes)
        {
            EmitEnumClass(sb, enumType);
        }

        sb.AppendLine("abstract final class ServerProtocolConstants {");
        sb.AppendLine($"  static const String archiveEntrySeparator = '{InternalOptions.CompressedFileRootSeparator}';");
        sb.AppendLine($"  static const int defaultSearchPageSize = {InternalOptions.DefaultSearchPageSize};");
        sb.AppendLine("}");
        return sb.ToString();
    }

    private static void EmitEnumClass(StringBuilder sb, Type enumType)
    {
        sb.AppendLine($"abstract final class {enumType.Name} {{");
        var names = Enum.GetNames(enumType);
        var values = Enum.GetValues(enumType);
        var seen = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < names.Length; i++)
        {
            var rawName = names[i];
            var dartName = ToLowerCamelCase(rawName);
            if (!seen.Add(dartName))
            {
                continue;
            }
            var intValue = Convert.ToInt64(values.GetValue(i));
            sb.AppendLine($"  static const int {dartName} = {intValue};");
        }
        sb.AppendLine("}");
        sb.AppendLine();
    }

    private static string ToLowerCamelCase(string name)
    {
        if (string.IsNullOrEmpty(name)) return name;
        if (name.Equals("default", StringComparison.OrdinalIgnoreCase)) return "defaultValue";
        if (name.Equals("in", StringComparison.OrdinalIgnoreCase)) return "inList";
        if (name.Equals("is", StringComparison.OrdinalIgnoreCase)) return "isValue";
        if (name.Equals("new", StringComparison.OrdinalIgnoreCase)) return "newValue";
        if (name.Equals("null", StringComparison.OrdinalIgnoreCase)) return "nullValue";
        if (name.Equals("continue", StringComparison.OrdinalIgnoreCase)) return "continueValue";
        if (name.Equals("switch", StringComparison.OrdinalIgnoreCase)) return "switchValue";
        if (name.Equals("class", StringComparison.OrdinalIgnoreCase)) return "classValue";

        // Preserve acronyms like "IOS" -> "ios", "UI" -> "ui", "AV" -> "av"
        if (name.All(char.IsUpper))
        {
            return name.ToLowerInvariant();
        }

        return char.ToLowerInvariant(name[0]) + name[1..];
    }
}
