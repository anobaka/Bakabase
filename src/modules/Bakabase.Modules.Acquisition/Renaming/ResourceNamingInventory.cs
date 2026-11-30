using System.Security.Cryptography;
using System.Text;
using Bakabase.Abstractions.Components.FileSystem;

namespace Bakabase.Modules.Acquisition.Renaming;

internal sealed record NamingSource(string Path, bool Directory, string Fingerprint);

internal sealed class ResourceNamingInventory(IUserStoragePolicy storage)
{
    internal static bool IsMetadata(string name) => name.StartsWith('.') ||
        name is "@eaDir" or "#recycle" or "$RECYCLE.BIN" or "System Volume Information" or "Thumbs.db" or "desktop.ini";

    internal static void RejectLinks(string path)
    {
        for (var current = new DirectoryInfo(path); current != null; current = current.Parent)
            if (current.LinkTarget != null)
                throw new IOException("RN_LINK");
    }

    public string Root(string path)
    {
        if (string.IsNullOrWhiteSpace(path) || !Path.IsPathFullyQualified(path))
            throw new ArgumentException("RN_PATH");
        path = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        storage.EnsurePathAllowed(path);
        RejectLinks(path);
        if (!Directory.Exists(path)) throw new DirectoryNotFoundException("RN_PATH");
        return path;
    }

    /// <summary>The preview pins names, types, sizes and timestamps (including descendants)
    /// without reading payload bytes. Links are never followed during traversal.</summary>
    public NamingSource Capture(string root, string relative, CancellationToken ct,
        Dictionary<string, NamingSource>? visible = null)
    {
        ct.ThrowIfCancellationRequested();
        var full = Path.Combine(root, relative);
        var attributes = File.GetAttributes(full);
        if (attributes.HasFlag(FileAttributes.ReparsePoint)) throw new IOException("RN_LINK");
        var directory = attributes.HasFlag(FileAttributes.Directory);
        using var buffer = new MemoryStream();
        using var writer = new BinaryWriter(buffer, Encoding.UTF8, leaveOpen: true);
        if (directory)
        {
            storage.EnsurePathAllowed(full);
            writer.Write(Directory.GetLastWriteTimeUtc(full).Ticks);
            foreach (var child in Directory.EnumerateFileSystemEntries(full).Order(StringComparer.Ordinal))
            {
                var name = Path.GetFileName(child);
                writer.Write(name);
                var descendant = Capture(root, relative + "/" + name, ct, IsMetadata(name) ? null : visible);
                writer.Write(descendant.Directory);
                writer.Write(descendant.Fingerprint);
            }
        }
        else
        {
            var file = new FileInfo(full);
            writer.Write(file.Length);
            writer.Write(file.LastWriteTimeUtc.Ticks);
        }
        var result = new NamingSource(relative, directory,
            Convert.ToHexString(SHA256.HashData(buffer.GetBuffer().AsSpan(0, (int)buffer.Length))));
        visible?.Add(relative, result);
        return result;
    }
}
