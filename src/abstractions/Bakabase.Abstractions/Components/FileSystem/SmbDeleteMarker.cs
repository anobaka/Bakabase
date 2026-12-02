using System.Text.RegularExpressions;

namespace Bakabase.Abstractions.Components.FileSystem;

/// <summary>Temporary names used by SMB clients while an unlinked file still has open handles.</summary>
public static class SmbDeleteMarker
{
    // Darwin increments each collision counter from ASCII A to z, including punctuation in between.
    private const string DarwinSuffix = @"[\x41-\x7A]{3}[0-9a-fA-F]{4,8}4\.4";
    public static bool IsDarwinName(string name) => name.StartsWith(".smbdelete", StringComparison.Ordinal) &&
        Regex.IsMatch(name, @"^\.smbdelete" + DarwinSuffix + @"\z", RegexOptions.CultureInvariant);

    public static bool IsName(string name) => name.StartsWith(".smbdelete", StringComparison.Ordinal) &&
        Regex.IsMatch(name, @"^\.smbdelete(?:[0-9A-Za-z]+(?:\.[0-9A-Za-z]+)?|" + DarwinSuffix + @")\z",
            RegexOptions.CultureInvariant);
}
