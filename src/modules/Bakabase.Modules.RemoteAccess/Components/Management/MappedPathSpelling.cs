namespace Bakabase.Modules.RemoteAccess.Components.Management;

/// <summary>Finds the spelling actually exposed by a share below an explicitly mapped local root.</summary>
internal static class MappedPathSpelling
{
    public static bool CanonicallyEqual(string left, string right, StringComparison comparison)
    {
        try { return string.Equals(left.Normalize(), right.Normalize(), comparison); }
        catch (ArgumentException) { return false; } // Invalid Unicode has no canonical spelling.
    }

    public static string Resolve(string mapped, string root, string remainder)
    {
        if (!remainder.Any(c => c > 127) || !Path.IsPathFullyQualified(root)) return mapped;
        try
        {
            if (Exists(mapped)) return mapped;
            var segments = remainder.Split('/');
            if (segments.Any(s => s is "" or "." or ".." || Path.IsPathRooted(s) ||
                                  s.Contains(Path.DirectorySeparatorChar)) || !Directory.Exists(root)) return mapped;

            var parent = root;
            foreach (var segment in segments)
            {
                var candidate = Path.Combine(parent, segment);
                if (!Exists(candidate))
                {
                    if (!segment.Any(c => c > 127)) return mapped;
                    var actual = FindUniqueName(Directory.EnumerateFileSystemEntries(parent), segment);
                    if (actual == null) return mapped;
                    candidate = actual;
                }
                parent = candidate;
            }
            return parent;
        }
        // Network errors and access denial do not establish which name should be opened.
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return mapped;
        }
    }

    private static bool Exists(string path)
    {
        try { _ = File.GetAttributes(path); return true; }
        catch (FileNotFoundException) { return false; }
        catch (DirectoryNotFoundException) { return false; }
    }

    internal static string? FindUniqueName(IEnumerable<string> entries, string name)
    {
        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        string? found = null;
        foreach (var entry in entries)
        {
            if (!CanonicallyEqual(Path.GetFileName(entry), name, comparison)) continue;
            if (found != null) return null;
            found = entry;
        }
        return found;
    }
}
