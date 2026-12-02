using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.InsideWorld.Business.Components.Artifacts;
using Microsoft.Win32.SafeHandles;
using IoPath = System.IO.Path;

namespace Bakabase.InsideWorld.Business.Services;

internal sealed class ReviewedDeletionIdentityUnavailableException(string path)
    : IOException($"The filesystem did not supply a verifiable file identifier for {path}.");

internal sealed class ReviewedDeletionRecoveryException(string recoveryPath, Exception cause)
    : IOException($"The file could not be restored to its original name. It was kept at {recoveryPath}.", cause)
{
    internal string RecoveryPath { get; } = recoveryPath;
}

/// <summary>Inventory ordinary entries without following links. Only reviewed names may be removed;
/// nonrecursive directory removal leaves newly arrived content in place.</summary>
internal sealed record ReviewedDeletionTree(string Root, List<ReviewedDeletionNode> Nodes, string Stamp)
{
    internal static bool IsPathError(Exception e) =>
        e is IOException or InvalidDataException or UnauthorizedAccessException or ArgumentException or NotSupportedException or System.Security.SecurityException;

    internal static ReviewedDeletionNode? InspectRoot(string path, IUserStoragePolicy storage, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!Path.IsPathFullyQualified(path) || path.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Contains(".."))
            throw new InvalidDataException("An absolute, unambiguous path is required.");
        var full = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
        storage.EnsureTreeMutationAllowed(full);
        ArtifactManifestFiles.RejectLinks(full);
        if (storage.IntersectsDeletionBoundary(full))
            throw new InvalidDataException("The path includes a storage boundary.");
        ct.ThrowIfCancellationRequested();
        return ReviewedDeletionNode.TryRead(full);
    }

    internal static ReviewedDeletionTree Capture(string path, IUserStoragePolicy storage, CancellationToken ct)
    {
        var root = InspectRoot(path, storage, ct);
        return root == null ? new(Path.TrimEndingDirectorySeparator(Path.GetFullPath(path)), [], "") : Inventory(root, ct);
    }

    // The path may have been replaced while other resource references were being checked.
    internal static ReviewedDeletionTree Capture(ReviewedDeletionNode root, IUserStoragePolicy storage, CancellationToken ct)
    {
        if (InspectRoot(root.Path, storage, ct) != root)
            throw new IOException("The selected entry changed during preparation.");
        return Inventory(root, ct);
    }

    private static ReviewedDeletionTree Inventory(ReviewedDeletionNode root, CancellationToken ct)
    {
        var nodes = new List<ReviewedDeletionNode>();
        var pending = new Stack<string>();
        var node = root;
        while (true)
        {
            ct.ThrowIfCancellationRequested();
            nodes.Add(node);
            if (node.Directory)
            {
                var children = new List<string>();
                foreach (var child in Directory.EnumerateFileSystemEntries(node.Path))
                {
                    ct.ThrowIfCancellationRequested();
                    children.Add(child);
                }
                children.Sort(StringComparer.Ordinal);
                for (var i = children.Count - 1; i >= 0; i--) pending.Push(children[i]);
            }
            if (!pending.TryPop(out var next)) break;
            ct.ThrowIfCancellationRequested();
            ArtifactManifestFiles.RejectLinks(next);
            node = ReviewedDeletionNode.Read(next);
        }
        // Keep the existing revision format without allocating another copy of a large inventory.
        using var hash = SHA256.Create();
        using var sink = new CryptoStream(Stream.Null, hash, CryptoStreamMode.Write);
        JsonSerializer.Serialize(sink, nodes);
        sink.FlushFinalBlock();
        return new(root.Path, nodes, Convert.ToHexString(hash.Hash!));
    }

    internal void Delete(IUserStoragePolicy storage)
    {
        if (Capture(Root, storage, CancellationToken.None).Stamp != Stamp)
            throw new IOException("The approved contents changed.");
        if (!OperatingSystem.IsWindows()) ReviewedDeletionNode.RemoveUnixTree(Root, Nodes);
        else for (var i = Nodes.Count - 1; i >= 0; --i) Nodes[i].RemoveWindows();
    }
}

internal sealed record ReviewedDeletionNode(string Path, bool Directory, string Version, string? DirectoryChange = null)
{
    [StructLayout(LayoutKind.Sequential)]
    private struct UnixStatus
    {
        internal int Flags, Mode;
        internal uint Uid, Gid;
        internal long Size, ATime, ATimeNsec, MTime, MTimeNsec, CTime, CTimeNsec, BirthTime, BirthTimeNsec, Dev, RDev, Ino;
        internal uint UserFlags;
    }
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct WindowsStatus
    {
        internal uint Attributes;
        internal long Creation, Access, Modified;
        internal uint Volume, SizeHigh, SizeLow, Links, IndexHigh, IndexLow;
    }
    // FILE_ID_INFO contains the volume serial (64 bits) and an opaque 128-bit FILE_ID_128.
    [StructLayout(LayoutKind.Sequential)]
    private struct WindowsFileId
    {
        internal ulong Volume, Low, High;
    }

    [DllImport("System.Native", EntryPoint = "SystemNative_LStat", SetLastError = true)]
    private static extern int LStat([MarshalAs(UnmanagedType.LPUTF8Str)] string name, out UnixStatus status);
    [DllImport("System.Native", EntryPoint = "SystemNative_FStat")]
    private static extern int FStat(SafeFileHandle fd, out UnixStatus status);
    [DllImport("libc", EntryPoint = "openat", SetLastError = true)]
    private static extern int OpenAt(int dir, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, int flags);
    [DllImport("libc", EntryPoint = "unlinkat", SetLastError = true)]
    private static extern int UnlinkAt(int dir, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, int flags);
    [DllImport("libc", EntryPoint = "mkdirat", SetLastError = true)]
    private static extern int MkDirAt(int dir, [MarshalAs(UnmanagedType.LPUTF8Str)] string name, uint mode);
    [DllImport("libc", EntryPoint = "geteuid")]
    private static extern uint EffectiveUser();
    [DllImport("libc", EntryPoint = "renameat2", SetLastError = true)]
    private static extern int RenameLinux(int from, [MarshalAs(UnmanagedType.LPUTF8Str)] string name,
        int to, [MarshalAs(UnmanagedType.LPUTF8Str)] string target, uint flags);
    [DllImport("libc", EntryPoint = "renameatx_np", SetLastError = true)]
    private static extern int RenameMac(int from, [MarshalAs(UnmanagedType.LPUTF8Str)] string name,
        int to, [MarshalAs(UnmanagedType.LPUTF8Str)] string target, uint flags);

    [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true, EntryPoint = "CreateFileW")]
    private static extern SafeFileHandle OpenWindows(string path, uint access, FileShare share, nint security,
        uint disposition, uint flags, nint template);
    [DllImport("kernel32", SetLastError = true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle, out WindowsStatus status);
    [DllImport("kernel32", SetLastError = true)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle handle, int kind, out WindowsFileId id, uint size);
    [DllImport("kernel32", SetLastError = true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle handle, int kind, ref byte disposition, int size);

    private static IOException Changed() => new("The filesystem entry changed or could not be verified.");
    private static ReviewedDeletionNode Unix(string path, UnixStatus s)
    {
        var kind = s.Mode & 0xf000;
        if (s.Ino == 0 || kind is not (0x4000 or 0x8000)) throw Changed();
        // The .NET 9 Linux PAL reports no birth time. The directory change stamp validates
        // the preview before entering it; an open descriptor then pins that directory through removal.
        var birth = (s.Flags & 1) != 0 ? $"{s.BirthTime}:{s.BirthTimeNsec}" : "-";
        var id = $"{s.Dev}:{s.Ino}:{birth}";
        return kind == 0x4000 ? new(path, true, id, $"{s.MTime}:{s.MTimeNsec}:{s.CTime}:{s.CTimeNsec}") :
            new(path, false, $"{id}:{s.Size}:{s.MTime}:{s.MTimeNsec}:{s.CTime}:{s.CTimeNsec}");
    }

    private static ReviewedDeletionNode Windows(string path, SafeFileHandle handle)
    {
        if (handle.IsInvalid || !GetFileInformationByHandle(handle, out var s) ||
            (s.Attributes & (uint)(FileAttributes.ReparsePoint | FileAttributes.Device)) != 0) throw Changed();
        const int fileIdInfo = 18;
        if (!GetFileInformationByHandleEx(handle, fileIdInfo, out var fileId, (uint)Marshal.SizeOf<WindowsFileId>()) ||
            (fileId.Low | fileId.High) == 0) throw new ReviewedDeletionIdentityUnavailableException(path);
        var id = $"{fileId.Volume:X16}:{fileId.Low:X16}{fileId.High:X16}:{s.Creation}";
        return (s.Attributes & (uint)FileAttributes.Directory) != 0 ? new(path, true, id) :
            new(path, false, $"{id}:{s.SizeHigh}:{s.SizeLow}:{s.Modified}");
    }

    internal static ReviewedDeletionNode Read(string path) => TryRead(path) ?? throw Changed();

    // Only missing names/parents are absence. Permission, network and identity failures must protect the path.
    internal static ReviewedDeletionNode? TryRead(string path)
    {
        if (!OperatingSystem.IsWindows())
        {
            if (LStat(path, out var status) == 0) return Unix(path, status);
            if (Marshal.GetLastPInvokeError() is 2 or 20) return null; // ENOENT / ENOTDIR on Linux and Darwin
            throw Changed();
        }
        using var handle = WinHandle(path, 0x80, FileShare.ReadWrite | FileShare.Delete);
        if (handle.IsInvalid && Marshal.GetLastPInvokeError() is 2 or 3) return null; // FILE_NOT_FOUND / PATH_NOT_FOUND
        return Windows(path, handle);
    }

    private static SafeFileHandle WinHandle(string path, uint access, FileShare share) =>
        OpenWindows(path, access, share, 0, 3, 0x02000000 | 0x00200000, 0); // backup semantics, open reparse point itself

    internal void RemoveWindows()
    {
        var parent = IoPath.GetDirectoryName(Path) ?? throw Changed();
        // Deny renaming/replacing traversed directories while acquiring the leaf. The final
        // operation deletes the exact verified handle, even if another process races the UI.
        var held = new Stack<SafeFileHandle>();
        try
        {
            var ancestors = new Stack<string>();
            for (var next = parent; next != null; next = System.IO.Path.GetDirectoryName(next)) ancestors.Push(next);
            foreach (var directory in ancestors)
            {
                var h = WinHandle(directory, 0x80, FileShare.ReadWrite);
                held.Push(h);
                if (!Windows(directory, h).Directory) throw Changed();
            }
            using var leaf = WinHandle(Path, 0x10000 | 0x80, FileShare.Read);
            if (Windows(Path, leaf) != this) throw Changed();
            byte remove = 1;
            if (!SetFileInformationByHandle(leaf, 4, ref remove, 1)) throw Changed();
        }
        finally { while (held.TryPop(out var h)) h.Dispose(); }
    }

    // Both staging and restoration must fail rather than replace an occupied name.
    private static bool RenameExclusive(int from, string name, int to, string target)
    {
        try
        {
            return (OperatingSystem.IsMacOS() ? RenameMac(from, name, to, target, 4) :
                RenameLinux(from, name, to, target, 1)) == 0;
        }
        catch (EntryPointNotFoundException e) { throw new IOException("Atomic non-replacing rename is unavailable.", e); }
    }

    internal static void RestoreUnixOrReport(int staging, string heldName, int originalParent, string originalName,
        string recoveryPath, Exception cause)
    {
        try
        {
            if (RenameExclusive(staging, heldName, originalParent, originalName)) return;
        }
        catch (IOException restorationError) { cause = new AggregateException(cause, restorationError); }
        throw new ReviewedDeletionRecoveryException(recoveryPath, cause);
    }

    private static int Fd(SafeFileHandle handle) => handle.DangerousGetHandle().ToInt32();

    private static SafeFileHandle Open(int fd, string name, int flags)
    {
        var opened = OpenAt(fd, name, flags);
        return opened < 0 ? throw Changed() : new SafeFileHandle(opened, true);
    }

    private static UnixStatus Status(SafeFileHandle handle) =>
        FStat(handle, out var status) == 0 ? status : throw Changed();

    private sealed record DirectoryFrame(ReviewedDeletionNode Node, SafeFileHandle Handle, UnixStatus Before);

    internal static void RemoveUnixTree(string root, IReadOnlyList<ReviewedDeletionNode> nodes)
    {
        var mac = OperatingSystem.IsMacOS();
        if (!mac && (!OperatingSystem.IsLinux() || RuntimeInformation.ProcessArchitecture is not
            (Architecture.X64 or Architecture.X86 or Architecture.Arm64 or Architecture.Arm))) throw Changed();
        var arm = RuntimeInformation.ProcessArchitecture is Architecture.Arm64 or Architecture.Arm;
        var noFollow = mac ? 0x100 : arm ? 1 << 15 : 1 << 17;
        var dirFlags = noFollow | (mac ? 0x01100000 : (1 << 19) | (arm ? 1 << 14 : 1 << 16));
        var fileFlags = noFollow | (mac ? 0x01000004 : (1 << 19) | 0x800);
        var removeDir = mac ? 0x80 : 0x200;
        var parent = IoPath.GetDirectoryName(root) ?? throw Changed();
        var parentHandle = Open(-1, "/", dirFlags);
        try
        {
            foreach (var part in parent.Split('/', StringSplitOptions.RemoveEmptyEntries))
            {
                var child = Open(Fd(parentHandle), part, dirFlags);
                parentHandle.Dispose();
                parentHandle = child;
            }
            var parentFd = Fd(parentHandle);
            var stagingName = ".bakabase-recovery-" + Guid.NewGuid().ToString("N");
            if (MkDirAt(parentFd, stagingName, 448 /* 0700 */) != 0) throw Changed();
            using var staging = Open(parentFd, stagingName, dirFlags);
            var owner = Status(staging);
            if (owner.Uid != EffectiveUser() || (owner.Mode & 0x1ff) != 448)
                throw new IOException("Could not create a private recovery directory.");
            var frames = new Stack<DirectoryFrame>();
            try
            {
                foreach (var node in nodes)
                {
                    var expectedParent = IoPath.GetDirectoryName(node.Path);
                    while (frames.TryPeek(out var frame) && frame.Node.Path != expectedParent) FinishDirectory();
                    var source = SourceFd();
                    var leaf = Open(source, IoPath.GetFileName(node.Path), node.Directory ? dirFlags : fileFlags);
                    try
                    {
                        var before = Status(leaf);
                        if (Unix(node.Path, before) != node) throw Changed();
                        if (node.Directory)
                        {
                            frames.Push(new(node, leaf, before));
                            leaf = null!; // Held until the reviewed directory's children have been processed.
                        }
                        else StageAndRemove(source, node, before, leaf);
                    }
                    finally { leaf?.Dispose(); }
                }
                while (frames.Count > 0) FinishDirectory();
            }
            finally
            {
                while (frames.TryPop(out var frame)) frame.Handle.Dispose();
                // Never clean up recursively. A retained recovery file must outlive this request.
                if (LStat(IoPath.Combine(parent, stagingName), out var current) == 0 &&
                    current.Dev == owner.Dev && current.Ino == owner.Ino)
                    UnlinkAt(parentFd, stagingName, removeDir);
            }

            int SourceFd() => frames.TryPeek(out var frame) ? Fd(frame.Handle) : parentFd;

            void FinishDirectory()
            {
                var frame = frames.Pop();
                using (frame.Handle) StageAndRemove(SourceFd(), frame.Node, frame.Before, frame.Handle);
            }

            void StageAndRemove(int source, ReviewedDeletionNode node, UnixStatus before, SafeFileHandle approved)
            {
                var name = IoPath.GetFileName(node.Path);
                var stageFd = Fd(staging);
                if (!RenameExclusive(source, name, stageFd, name)) throw Changed();
                try
                {
                    // The public name has been removed atomically. Compare what actually moved
                    // against the pinned original, then operate only inside the private directory.
                    using var moved = Open(stageFd, name, node.Directory ? dirFlags : fileFlags);
                    var actual = Status(moved);
                    var pinned = Status(approved);
                    if (actual.Dev != pinned.Dev || actual.Ino != pinned.Ino || (actual.Mode & 0xf000) != (before.Mode & 0xf000) ||
                        (!node.Directory && (actual.Size != before.Size || actual.MTime != before.MTime || actual.MTimeNsec != before.MTimeNsec)))
                        throw Changed();
                    if (UnlinkAt(stageFd, name, node.Directory ? removeDir : 0) != 0) throw Changed();
                }
                catch (Exception error)
                {
                    RestoreUnixOrReport(stageFd, name, source, name, IoPath.Combine(parent, stagingName, name), error);
                    throw;
                }
            }
        }
        finally { parentHandle.Dispose(); }
    }
}
