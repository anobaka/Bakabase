using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Net.Http.Headers;

namespace Bakabase.Service.Components.Mcp;

internal static class McpApiDescriptions
{
    internal static bool IsChinese(string? language, IList<StringWithQualityHeaderValue>? preferences)
    {
        static bool Is(string? value, string code) =>
            string.Equals(value?.Split('-')[0], code, StringComparison.OrdinalIgnoreCase);
        if (Is(language, "zh") || Is(language, "cn")) return true;
        if (Is(language, "en")) return false;
        var preferred = preferences?.Where(h => h.Quality is null or > 0)
            .OrderByDescending(h => h.Quality ?? 1).Select(h => h.Value.ToString())
            .FirstOrDefault(s => Is(s, "zh") || Is(s, "en"));
        return Is(preferred, "zh");
    }

    private static readonly Dictionary<string, string[]> Descriptions = Load();

    private static Dictionary<string, string[]> Load()
    {
        using var stream = typeof(McpApiDescriptions).Assembly.GetManifestResourceStream("Bakabase.Mcp.ApiDescriptions.json")!;
        return JsonSerializer.Deserialize<Dictionary<string, string[]>>(stream)!;
    }

    internal static string Describe(McpApiOperation op, bool chinese)
    {
        if (Descriptions.TryGetValue(op.Name, out var pair)) return pair[chinese ? 1 : 0];
        var name = Regex.Replace(op.Name, "(?<=[a-z0-9])(?=[A-Z])", " ").Replace('_', ' ');
        return chinese ? $"调用 Bakabase 的 {name} 接口。" : (string?)op.Definition["summary"] ?? name + ".";
    }
}
