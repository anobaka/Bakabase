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
    internal static void Delete(string path, bool isFile, IUserStoragePolicy storage, Func<string, bool>? sharedVolume = null)
    {
        if (!Path.IsPathFullyQualified(path) || Array.IndexOf(path.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar), "..") >= 0)
            throw new ResourceDeletionPathException("unsafePath", "checkStorage");
        var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        storage.EnsureTreeMutationAllowed(full);
        if (Path.GetDirectoryName(full) == null || storage.IntersectsDeletionBoundary(full))
            throw new ResourceDeletionPathException("storageBoundary", "checkStorage");

        if (OperatingSystem.IsWindows()) DeleteWindows(full, isFile);
        else DeleteUnix(full, isFile, sharedVolume ?? UsesSmbMarkers);
    }

    private static ResourceDeletionPathException IoError(int error, string operation) =>
        new("ioError", operation, new Win32Exception(error));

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

    // VirtioFS can present a host SMB mount inside a Linux container. Consult its filesystem type
    // only when a marker-shaped name is actually encountered.
    private static bool UsesSmbMarkers(string path) => new DriveInfo(path).DriveFormat.ToLowerInvariant() is
        "cifs" or "smb" or "smbfs" or "smb2" or "smb3" or "fuse" or "fusefs" or "virtiofs" or "9p";

    private static void DeleteUnix(string full, bool isFile, Func<string, bool> sharedVolume)
    {
        var flags = DirectoryFlags();
        var fd = OpenDirectoryAt(-1, "/", flags);
        if (fd < 0) throw IoError(Marshal.GetLastPInvokeError(), "open");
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
                    throw IoError(error, "open");
                }
                parent.Dispose();
                parent = new SafeFileHandle((nint)fd, true);
            }
            var name = Marshal.StringToCoTaskMemUTF8(Path.GetFileName(full));
            try
            {
                var parentFd = (int)parent.DangerousGetHandle();
                if (isFile) Unlink(parentFd, name, 0);
                else DeleteUnixDirectory(parentFd, name, flags, full, sharedVolume);
            }
            finally { Marshal.FreeCoTaskMem(name); }
        }
        finally { parent.Dispose(); }
    }

    private static void Unlink(int parent, nint name, int flags)
    {
        if (UnlinkAt(parent, name, flags) == 0) return;
        var error = Marshal.GetLastPInvokeError();
        if (error != 2) throw IoError(error, flags == 0 ? "unlink" : "rmdir");
    }

    private sealed record DirectoryFrame(nint Stream, int Descriptor, int Parent, nint Name, nint Buffer) : IDisposable
    {
        public bool HasPendingChild { get; set; }

        public void Dispose()
        {
            CloseDirectoryStream(Stream); // fdopendir took ownership of Descriptor.
            Marshal.FreeHGlobal(Buffer);
        }
    }

    private static DirectoryFrame? OpenFrame(int parent, nint name, int flags, int size, out int error)
    {
        var fd = OpenDirectoryAt(parent, name, flags);
        error = fd < 0 ? Marshal.GetLastPInvokeError() : 0;
        if (fd < 0) return null;
        using var descriptor = new SafeFileHandle((nint)fd, true);
        var stream = OpenDirectoryStream(fd);
        if (stream == 0) throw IoError(Marshal.GetLastPInvokeError(), "open");
        descriptor.SetHandleAsInvalid();
        return new(stream, fd, parent, name, size > 0 ? Marshal.AllocHGlobal(size) : 0);
    }

    private static bool NextEntry(DirectoryFrame frame, int size, out UnixDirectoryEntries.Entry entry)
    {
        while (true)
        {
            var result = UnixDirectoryEntries.Read(frame.Stream, frame.Buffer, size, out entry);
            if (result == -1) return false;
            if (result != 0) throw IoError(result, "enumerate");
            if (entry.Name == 0) throw new ResourceDeletionPathException("ioError", "enumerate");
            if (Marshal.ReadByte(entry.Name) == '.' && (Marshal.ReadByte(entry.Name, 1) == 0 ||
                (Marshal.ReadByte(entry.Name, 1) == '.' && Marshal.ReadByte(entry.Name, 2) == 0))) continue;
            return true;
        }
    }

    private static void DeleteUnixDirectory(int parent, nint name, int flags, string root, Func<string, bool> isSharedVolume)
    {
        var frames = new Stack<DirectoryFrame>();
        var size = UnixDirectoryEntries.GetBufferSize();
        var removeDir = OperatingSystem.IsMacOS() ? 0x80 : 0x200; // AT_REMOVEDIR
        bool? sharedVolume = null;
        bool IsMarker(UnixDirectoryEntries.Entry entry)
        {
            if (entry.Kind is not (0 or 8) || Marshal.ReadByte(entry.Name) != '.' || Marshal.ReadByte(entry.Name, 1) != 's')
                return false;
            var candidate = Marshal.PtrToStringUTF8(entry.Name);
            if (candidate == null || !SmbDeleteMarker.IsName(candidate)) return false;
            sharedVolume ??= isSharedVolume(root);
            return sharedVolume.Value;
        }
        void Enter(int directory, nint child)
        {
            var frame = OpenFrame(directory, child, flags, size, out var error);
            if (frame != null) { frames.Push(frame); return; }
            if (error == 2) return;
            if (ReadLinkAt(directory, child, out _, 1) > 0) { Unlink(directory, child, 0); return; }
            throw IoError(error, "open");
        }
        // An SMB client can create a delete-on-close name behind the enumeration cursor. Only
        // inspect this directory after rmdir fails. No unrelated resources or descendants are scanned.
        bool ContainsOnlyMarkers(int directory, nint child)
        {
            try
            {
                using var remaining = OpenFrame(directory, child, flags, size, out _);
                if (remaining == null) return false;
                var found = false;
                while (NextEntry(remaining, size, out var entry))
                {
                    if (!IsMarker(entry)) return false;
                    found = true;
                }
                return found;
            }
            catch (Exception error) when (ResourceDeletionPaths.IsPathError(error))
            {
                // If inspection cannot explain the failure, report the original rmdir error.
                return false;
            }
        }
        try
        {
            Enter(parent, name);
            while (frames.TryPeek(out var frame))
            {
                if (!NextEntry(frame, size, out var entry))
                {
                    // Release our own enumeration handle before asking an SMB server to remove this name.
                    // Name belongs to the still-open parent stream (or to the caller for the root).
                    frames.Pop().Dispose();
                    if (UnlinkAt(frame.Parent, frame.Name, removeDir) == 0) continue;
                    var error = Marshal.GetLastPInvokeError();
                    if (error == 2) continue;
                    if ((error is 1 or 13 or 16 or 17 or 39 or 66) &&
                        (frame.HasPendingChild || ContainsOnlyMarkers(frame.Parent, frame.Name)))
                    {
                        if (frames.TryPeek(out var owner)) { owner.HasPendingChild = true; continue; }
                        throw new ResourceDeletionPathException("pendingShareDelete", "rmdir", new Win32Exception(error));
                    }
                    throw IoError(error, "rmdir");
                }
                // Unlinking an open SMB tombstone can create yet another tombstone. Let its owning client finish.
                if (IsMarker(entry)) continue;
                if (entry.Kind == 4) Enter(frame.Descriptor, entry.Name); // DT_DIR
                else if (entry.Kind != 0) Unlink(frame.Descriptor, entry.Name, 0);
                else if (UnlinkAt(frame.Descriptor, entry.Name, 0) != 0) // DT_UNKNOWN on some network filesystems
                {
                    var error = Marshal.GetLastPInvokeError();
                    if (error is 1 or 21) Enter(frame.Descriptor, entry.Name);
                    else if (error != 2) throw IoError(error, "unlink");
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
            throw IoError(Marshal.GetLastPInvokeError(), "checkType");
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
                if (error != 0) throw IoError(error, "open");
                if ((Attributes(handle) & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != FileAttributes.Directory)
                    throw new ResourceDeletionPathException("unsafePath", "open");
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
                throw IoError(error, "open");
            }
            var attributes = Attributes(handle);
            if (!attributes.HasFlag(FileAttributes.Directory)) throw new ResourceDeletionPathException("typeChanged", "checkType");
            if (!attributes.HasFlag(FileAttributes.ReparsePoint))
                foreach (var child in new DirectoryInfo(path).EnumerateFileSystemInfos())
                {
                    if (child is DirectoryInfo) RemoveDirectory(child.FullName);
                    else child.Delete();
                }
            byte remove = 1;
            if (!SetFileInformationByHandle(handle, 4, in remove, 1)) throw IoError(Marshal.GetLastPInvokeError(), "rmdir");
        }
    }
}
