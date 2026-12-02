using System.Runtime.InteropServices;

namespace Bakabase.Abstractions.Components.FileSystem;

/// <summary>Reads a DIR stream using the System.Native interface shipped with the active runtime.</summary>
public static class UnixDirectoryEntries
{
    private static readonly bool StreamOwnsBuffer = Environment.Version.Major >= 10;

    [StructLayout(LayoutKind.Sequential)]
    public readonly struct Entry
    {
        // The pointer is valid until this stream is read again or its stream/buffer is released.
        public readonly nint Name;
        public readonly int NameLength;
        public readonly int Kind;
    }

    // .NET 10 owns the dirent buffer inside the DIR stream; .NET 9 can require a caller-owned buffer per stream.
    public static int GetBufferSize() => StreamOwnsBuffer ? 0 : GetReadDirRBufferSize();

    /// <returns>0 for an entry, -1 at end of directory, or a positive errno on failure.</returns>
    public static int Read(nint stream, nint buffer, int size, out Entry entry) =>
        StreamOwnsBuffer ? ReadDir(stream, out entry) : ReadDirR(stream, buffer, size, out entry);

    [DllImport("System.Native", EntryPoint = "SystemNative_ReadDir")]
    private static extern int ReadDir(nint stream, out Entry entry);

    [DllImport("System.Native", EntryPoint = "SystemNative_GetReadDirRBufferSize")]
    private static extern int GetReadDirRBufferSize();

    [DllImport("System.Native", EntryPoint = "SystemNative_ReadDirR")]
    private static extern int ReadDirR(nint stream, nint buffer, int size, out Entry entry);
}
