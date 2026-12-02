using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using Bakabase.Abstractions.Components.FileSystem;
using Microsoft.Win32.SafeHandles;

namespace Bakabase.InsideWorld.Business.Services;

/// <summary>Deletes the named entry at execution time. No inventory is built, and links inside a directory are unlinked in place.</summary>
internal static class ResourcePathDeletion
{
    internal static void Delete(string path, bool isFile, IUserStoragePolicy storage)
    {
        if (!Path.IsPathFullyQualified(path) || Array.IndexOf(path.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar), "..") >= 0)
            throw new InvalidDataException("An absolute resource path is required.");
        var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        storage.EnsureTreeMutationAllowed(full);
        if (Path.GetDirectoryName(full) == null || storage.IntersectsDeletionBoundary(full))
            throw new IOException("A storage root cannot be deleted.");

        if (OperatingSystem.IsWindows()) DeleteWindows(full, isFile);
        else DeleteUnix(full, isFile);
    }

    private static IOException IoError(int error) => new(new Win32Exception(error).Message);

    // openat/unlinkat keep every operation relative to an already opened parent. Concurrent
    // renames or symbolic links cannot redirect a recursive deletion through a different parent.
    [DllImport("libc", EntryPoint = "openat", SetLastError = true)]
    private static extern int OpenDirectoryAt(int parent, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, int flags);
    [DllImport("libc", EntryPoint = "openat", SetLastError = true)]
    private static extern int OpenDirectoryAt(int parent, nint name, int flags);
    [DllImport("libc", EntryPoint = "unlinkat", SetLastError = true)]
    private static extern int UnlinkAt(int parent, nint name, int flags);
    [DllImport("libc", EntryPoint = "readlinkat", SetLastError = true)]
    private static extern nint ReadLinkAt(int parent, nint name, out byte firstByte, nuint length);
    [DllImport("libc", EntryPoint = "fdopendir", SetLastError = true)]
    private static extern nint OpenDirectoryStream(int descriptor);
    [DllImport("System.Native", EntryPoint = "SystemNative_CloseDir")]
    private static extern int CloseDirectoryStream(nint stream);
    [DllImport("System.Native", EntryPoint = "SystemNative_GetReadDirRBufferSize")]
    private static extern int DirectoryBufferSize();
    [DllImport("System.Native", EntryPoint = "SystemNative_ReadDirR")]
    private static extern int ReadDirectory(nint stream, nint buffer, int size, out DirectoryEntry entry);

    // .NET's System.Native directory entry ABI is the same on Linux and Darwin.
    [StructLayout(LayoutKind.Sequential)]
    private struct DirectoryEntry
    {
        internal nint Name;
        internal int NameLength, Type;
    }

    private static int DirectoryFlags()
    {
        if (OperatingSystem.IsMacOS()) return 0x01100100; // O_CLOEXEC | O_DIRECTORY | O_NOFOLLOW
        if (!OperatingSystem.IsLinux()) throw new PlatformNotSupportedException();
        return RuntimeInformation.ProcessArchitecture switch
        {
            Architecture.Arm or Architecture.Arm64 => (1 << 19) | (1 << 14) | (1 << 15),
            Architecture.X64 or Architecture.X86 => (1 << 19) | (1 << 16) | (1 << 17),
            _ => throw new PlatformNotSupportedException()
        };
    }

    private static void DeleteUnix(string full, bool isFile)
    {
        var flags = DirectoryFlags();
        var fd = OpenDirectoryAt(-1, "/", flags);
        if (fd < 0) throw IoError(Marshal.GetLastPInvokeError());
        var parent = new SafeFileHandle((nint)fd, true);
        try
        {
            foreach (var segment in Path.GetDirectoryName(full)!.Split('/', StringSplitOptions.RemoveEmptyEntries))
            {
                fd = OpenDirectoryAt((int)parent.DangerousGetHandle(), segment, flags);
                if (fd < 0)
                {
                    var error = Marshal.GetLastPInvokeError();
                    if (error == 2) return; // ENOENT
                    throw IoError(error);
                }
                parent.Dispose();
                parent = new SafeFileHandle((nint)fd, true);
            }
            var name = Marshal.StringToCoTaskMemUTF8(Path.GetFileName(full));
            try
            {
                var parentFd = (int)parent.DangerousGetHandle();
                if (isFile) Unlink(parentFd, name, 0);
                else DeleteUnixDirectory(parentFd, name, flags);
            }
            finally { Marshal.FreeCoTaskMem(name); }
        }
        finally { parent.Dispose(); }
    }

    private static void Unlink(int parent, nint name, int flags)
    {
        if (UnlinkAt(parent, name, flags) == 0) return;
        var error = Marshal.GetLastPInvokeError();
        if (error != 2) throw IoError(error);
    }

    private sealed record DirectoryFrame(nint Stream, int Descriptor, int Parent, nint Name, nint Buffer) : IDisposable
    {
        public void Dispose()
        {
            CloseDirectoryStream(Stream); // fdopendir took ownership of Descriptor.
            Marshal.FreeHGlobal(Buffer);
        }
    }

    private static void DeleteUnixDirectory(int parent, nint name, int flags)
    {
        var frames = new Stack<DirectoryFrame>();
        var size = DirectoryBufferSize();
        var removeDir = OperatingSystem.IsMacOS() ? 0x80 : 0x200; // AT_REMOVEDIR
        void Enter(int directory, nint child)
        {
            var fd = OpenDirectoryAt(directory, child, flags);
            if (fd < 0)
            {
                var error = Marshal.GetLastPInvokeError();
                if (error == 2) return;
                // An explicitly selected directory link, or a directory replaced by a link:
                // unlink the directory entry itself without opening its destination.
                if (ReadLinkAt(directory, child, out _, 1) > 0) { Unlink(directory, child, 0); return; }
                throw IoError(error);
            }
            using var descriptor = new SafeFileHandle((nint)fd, true);
            var stream = OpenDirectoryStream(fd);
            if (stream == 0) throw IoError(Marshal.GetLastPInvokeError());
            descriptor.SetHandleAsInvalid();
            frames.Push(new(stream, fd, directory, child, size > 0 ? Marshal.AllocHGlobal(size) : 0));
        }
        try
        {
            Enter(parent, name);
            while (frames.TryPeek(out var frame))
            {
                var result = ReadDirectory(frame.Stream, frame.Buffer, size, out var entry);
                if (result == -1)
                {
                    Unlink(frame.Parent, frame.Name, removeDir);
                    frames.Pop().Dispose();
                    continue;
                }
                if (result != 0) throw IoError(result);
                // Use native names without decoding arbitrary Unix filename bytes. A parent's
                // name buffer stays valid until its child has been removed and the next entry is read.
                if (Marshal.ReadByte(entry.Name) == '.' && (Marshal.ReadByte(entry.Name, 1) == 0 ||
                    (Marshal.ReadByte(entry.Name, 1) == '.' && Marshal.ReadByte(entry.Name, 2) == 0))) continue;
                if (entry.Type == 4) Enter(frame.Descriptor, entry.Name); // DT_DIR
                else if (entry.Type != 0) Unlink(frame.Descriptor, entry.Name, 0);
                else if (UnlinkAt(frame.Descriptor, entry.Name, 0) != 0) // DT_UNKNOWN on some network filesystems
                {
                    var error = Marshal.GetLastPInvokeError();
                    if (error is 1 or 21) Enter(frame.Descriptor, entry.Name); // EPERM / EISDIR
                    else if (error != 2) throw IoError(error);
                }
            }
        }
        finally { while (frames.TryPop(out var frame)) frame.Dispose(); }
    }

    [DllImport("kernel32.dll", EntryPoint = "CreateFileW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern SafeFileHandle OpenWindows(string path, uint access, FileShare share, nint security,
        uint disposition, uint flags, nint template);
    [StructLayout(LayoutKind.Sequential)]
    private struct AttributeTag { internal FileAttributes Attributes; internal uint ReparseTag; }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle handle, int kind, out AttributeTag value, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle handle, int kind, in byte value, uint size);

    private static SafeFileHandle OpenWindowsEntry(string path, bool delete) =>
        OpenWindows(path, delete ? 0x10080u : 0x80u, FileShare.ReadWrite, 0, 3, 0x02200000, 0);

    private static FileAttributes Attributes(SafeFileHandle handle)
    {
        if (!GetFileInformationByHandleEx(handle, 9, out var tag, (uint)Marshal.SizeOf<AttributeTag>()))
            throw IoError(Marshal.GetLastPInvokeError());
        return tag.Attributes;
    }

    private static void DeleteWindows(string full, bool isFile)
    {
        var parents = new Stack<string>();
        for (var path = Path.GetDirectoryName(full); path != null; path = Path.GetDirectoryName(path)) parents.Push(path);
        var held = new Stack<SafeFileHandle>();
        try
        {
            foreach (var parent in parents)
            {
                var handle = OpenWindowsEntry(parent, false);
                var error = handle.IsInvalid ? Marshal.GetLastPInvokeError() : 0;
                held.Push(handle);
                if (error is 2 or 3) return;
                if (error != 0) throw IoError(error);
                if ((Attributes(handle) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
                    throw new IOException("A resource path cannot traverse a reparse point.");
            }
            if (isFile) File.Delete(full);
            else RemoveDirectory(full);
        }
        finally { while (held.TryPop(out var handle)) handle.Dispose(); }

        // Keep ancestor names pinned without FILE_SHARE_DELETE. Open reparse points themselves,
        // and delete by handle so a replacement entry cannot redirect the operation.
        static void RemoveDirectory(string path)
        {
            using var handle = OpenWindowsEntry(path, true);
            if (handle.IsInvalid)
            {
                var error = Marshal.GetLastPInvokeError();
                if (error is 2 or 3) return;
                throw IoError(error);
            }
            var attributes = Attributes(handle);
            if (!attributes.HasFlag(FileAttributes.Directory)) throw new IOException("The resource path has changed type.");
            if (!attributes.HasFlag(FileAttributes.ReparsePoint))
                foreach (var child in new DirectoryInfo(path).EnumerateFileSystemInfos())
                {
                    if (child is DirectoryInfo) RemoveDirectory(child.FullName);
                    else child.Delete();
                }
            byte remove = 1;
            if (!SetFileInformationByHandle(handle, 4, in remove, 1)) throw IoError(Marshal.GetLastPInvokeError());
        }
    }
}
