using System;
using System.ComponentModel;
using System.IO;
using System.Security;
using Bakabase.Abstractions.Exceptions;
using Bakabase.Abstractions.Models.View;

namespace Bakabase.InsideWorld.Business.Services;

internal sealed class ResourceDeletionPathException(string reason, string? operation = null, Exception? innerException = null)
    : IOException(reason, innerException)
{
    internal string Reason { get; } = reason;
    internal string? Operation { get; } = operation;
}

internal static class ResourceDeletionErrors
{
    internal static ResourceDeletionFailure Describe(int id, Exception error)
    {
        var pathError = error as ResourceDeletionPathException;
        var native = error as Win32Exception ?? error.InnerException as Win32Exception;
        int? code = native?.NativeErrorCode;
        // Managed Windows filesystem APIs also expose HRESULT_FROM_WIN32; generic CLR I/O codes are not OS errors.
        if (code == null && OperatingSystem.IsWindows() && (uint)error.HResult >> 16 == 0x8007)
            code = error.HResult & 0xffff;
        var operation = pathError?.Operation is "open" or "enumerate" or "unlink" or "rmdir" or "checkType" or "checkStorage"
            ? pathError.Operation : null;
        var reason = error switch
        {
            UserStoragePathException storage => storage.MountUnavailable ? "storageUnavailable" : "storageDenied",
            ResourceDeletionPathException {Reason: "storageBoundary" or "typeChanged" or "unsafePath" or "pendingShareDelete"} known => known.Reason,
            UnauthorizedAccessException or SecurityException => "permissionDenied",
            NotSupportedException or EntryPointNotFoundException or DllNotFoundException or BadImageFormatException => "unsupported",
            InvalidDataException or ArgumentException => "unsafePath",
            _ => code.HasValue ? NativeReason(code.Value, operation) : "ioError"
        };
        if (error is UserStoragePathException) operation = "checkStorage";
        return code.HasValue
            ? new(id, reason, operation, code.Value, OperatingSystem.IsWindows() ? "win32" : "errno",
                // A custom exception message, even from a Win32Exception, can contain private paths.
                new Win32Exception(code.Value).Message)
            : new(id, reason, operation);
    }

    private static string NativeReason(int code, string? operation)
    {
        if (OperatingSystem.IsWindows()) return code switch
        {
            5 => "permissionDenied", 19 => "readOnly", 32 or 33 => "inUse", 145 => "directoryNotEmpty", _ => "ioError"
        };
        return code switch
        {
            1 or 13 => "permissionDenied", // EPERM, EACCES
            21 when operation == "unlink" => "typeChanged", // EISDIR for a recorded file
            30 => "readOnly",            // EROFS
            16 or 26 => "inUse",         // EBUSY, ETXTBSY
            39 when OperatingSystem.IsLinux() => "directoryNotEmpty",
            66 when OperatingSystem.IsMacOS() => "directoryNotEmpty",
            _ => "ioError"
        };
    }
}
