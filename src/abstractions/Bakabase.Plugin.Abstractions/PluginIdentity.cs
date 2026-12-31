using System.Diagnostics.CodeAnalysis;
using System.Text.RegularExpressions;

namespace Bakabase.Plugin.Abstractions;

/// <summary>
/// Validates and parses canonical namespaced plugin identifiers of the form <c>{publisher}.{slug}</c>
/// (two or more lowercase alphanumeric/hyphen segments separated by dots, 3..128 characters).
/// </summary>
public sealed record PluginIdentity
{
    public const int MinLength = 3;
    public const int MaxLength = 128;

    private static readonly Regex CanonicalPattern = new(
        @"^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    public string Id { get; }
    public string Publisher { get; }
    public string Slug { get; }

    private PluginIdentity(string id, string publisher, string slug)
    {
        Id = id;
        Publisher = publisher;
        Slug = slug;
    }

    public static bool IsValid([NotNullWhen(true)] string? id) =>
        !string.IsNullOrEmpty(id) &&
        id.Length is >= MinLength and <= MaxLength &&
        CanonicalPattern.IsMatch(id);

    public static bool TryParse(string? raw, [NotNullWhen(true)] out PluginIdentity? identity)
    {
        identity = null;
        if (string.IsNullOrWhiteSpace(raw))
        {
            return false;
        }

        var trimmed = raw.Trim();
        if (!IsValid(trimmed))
        {
            return false;
        }

        var dot = trimmed.IndexOf('.');
        identity = new PluginIdentity(trimmed, trimmed[..dot], trimmed[(dot + 1)..]);
        return true;
    }

    public static PluginIdentity Parse(string raw) =>
        TryParse(raw, out var identity)
            ? identity
            : throw new ArgumentException(
                $"Invalid plugin id '{raw}'. Expected lowercase '{{publisher}}.{{slug}}' (e.g. 'community.archive').",
                nameof(raw));

    public override string ToString() => Id;
}

public static class PluginContractVersion
{
    public const int CurrentMajor = 1;
    public const int CurrentMinor = 0;
    public const string Current = "1.0";

    /// <summary>
    /// Checks whether a plugin declaring <paramref name="declaredApiVersion"/> can load on this host.
    /// Major version must match; minor version must be less than or equal to the host's minor version.
    /// </summary>
    public static bool IsCompatible(string? declaredApiVersion)
    {
        if (string.IsNullOrWhiteSpace(declaredApiVersion))
        {
            return false;
        }

        var parts = declaredApiVersion.Trim().Split('.');
        if (parts.Length is < 2 or > 3)
        {
            return false;
        }

        if (!int.TryParse(parts[0], out var major) || !int.TryParse(parts[1], out var minor) || minor < 0)
        {
            return false;
        }

        if (parts.Length == 3 && (!int.TryParse(parts[2], out var patch) || patch < 0))
        {
            return false;
        }

        return major == CurrentMajor && minor <= CurrentMinor;
    }
}

public enum PluginRuntimeKind
{
    DotNetAssembly = 1,
    JavaScriptRule = 2
}
