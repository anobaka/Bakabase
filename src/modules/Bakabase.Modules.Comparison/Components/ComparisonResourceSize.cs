using System.Security;
using Bakabase.Abstractions.Components.FileSystem;

namespace Bakabase.Modules.Comparison.Components;

internal static class ComparisonResourceSize
{
    private static readonly EnumerationOptions Children = new()
    {
        RecurseSubdirectories = false, IgnoreInaccessible = false, AttributesToSkip = 0
    };

    /// <summary>Logical file bytes. An incomplete scan is unknown; an accessible empty directory is zero.</summary>
    internal static long? Read(string path, IUserStoragePolicy storage, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        try
        {
            if (!Path.IsPathFullyQualified(path) || !storage.IsPathAllowed(path)) return null;
            var attributes = File.GetAttributes(path);
            if (attributes.HasFlag(FileAttributes.ReparsePoint)) return null;
            if (!attributes.HasFlag(FileAttributes.Directory)) return new FileInfo(path).Length;

            var pending = new Stack<DirectoryInfo>();
            pending.Push(new DirectoryInfo(path));
            long bytes = 0;
            while (pending.TryPop(out var directory))
            {
                ct.ThrowIfCancellationRequested();
                directory.Refresh();
                if (!directory.Exists || directory.Attributes.HasFlag(FileAttributes.ReparsePoint)) return null;
                foreach (var entry in directory.EnumerateFileSystemInfos("*", Children))
                {
                    ct.ThrowIfCancellationRequested();
                    if (entry.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                    if (storage.IsRestricted && !storage.IsPathAllowed(entry.FullName)) return null;
                    if (entry is DirectoryInfo child) pending.Push(child);
                    else if (entry is FileInfo file) bytes = checked(bytes + file.Length);
                }
            }
            return bytes;
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or SecurityException or
                                      OverflowException or ArgumentException or NotSupportedException)
        {
            return null;
        }
    }
}
