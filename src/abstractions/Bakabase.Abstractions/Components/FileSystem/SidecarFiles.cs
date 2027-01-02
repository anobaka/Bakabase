using Bakabase.Abstractions.Components.Configuration;

namespace Bakabase.Abstractions.Components.FileSystem;

/// <summary>
/// Artwork, NFO and other files that media managers, scrapers and downloaders keep beside a work.
/// </summary>
public static class SidecarFiles
{
    /// <summary>
    /// Whether a file is the only video, audio file, archive or program in its folder. Only then does a sidecar
    /// that does not carry the file's name, such as poster.jpg, certainly belong to it and not to a neighbour.
    /// </summary>
    public static bool IsOnlyWorkInFolder(string filePath)
    {
        var name = Path.GetFileName(filePath);
        var extension = Path.GetExtension(filePath);

        // Stops at the first neighbour, and skips hidden files such as macOS's ._ companions.
        return !Directory.EnumerateFiles(Path.GetDirectoryName(filePath)!, "*", new EnumerationOptions())
            .Any(f => !Path.GetFileName(f).Equals(name, StringComparison.OrdinalIgnoreCase) &&
                      IsWork(Path.GetExtension(f)));

        bool IsWork(string e) => e.Equals(extension, StringComparison.OrdinalIgnoreCase) ||
                                 InternalOptions.VideoExtensions.Contains(e) ||
                                 InternalOptions.AudioExtensions.Contains(e) ||
                                 InternalOptions.CompressedFileExtensions.Contains(e) ||
                                 e.Equals(InternalOptions.ExeExtension, StringComparison.OrdinalIgnoreCase);
    }
}
