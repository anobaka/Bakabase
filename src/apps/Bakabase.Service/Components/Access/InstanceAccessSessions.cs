using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using Bakabase.Abstractions.Components.FileSystem;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace Bakabase.Service.Components.Access;

/// <summary>One credential per effective AppData directory. Browser sessions live only in the host process.</summary>
public sealed class InstanceAccessSessions
{
    internal static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);
    private readonly string _file;
    private readonly TimeProvider _clock;
    private readonly PasswordHasher<object> _hasher = new(Options.Create(new PasswordHasherOptions { IterationCount = 210_000 }));
    private readonly object _gate = new();
    // Password verification and disk writes are serialized, without stalling ordinary requests.
    private readonly object _credentials = new();
    private sealed record Session(CancellationTokenSource Lifetime, DateTimeOffset Expires, string? HttpsOrigin);
    private readonly Dictionary<string, Session> _sessions = new(StringComparer.Ordinal);
    private readonly List<(string? Address, DateTimeOffset Time)> _failures = [];
    private CancellationTokenSource _openAccess = new();
    private string? _hash;
    private string? _cookieName;

    public InstanceAccessSessions(string dataDirectory, TimeProvider clock)
    {
        _clock = clock;
        _file = AppDataStorage.InstanceAccess.GetPath(dataDirectory, "password.hash");
        try { UseHash(File.ReadAllText(_file)); }
        catch (FileNotFoundException) { }
        catch (DirectoryNotFoundException) { }
    }

    private void UseHash(string? hash)
    {
        _hash = hash;
        // Cookies are shared across ports. Different workspaces on localhost must coexist.
        _cookieName = hash == null ? null : "Bakabase.Access." +
            Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(hash)))[..24];
    }

    public bool IsPasswordProtected
    {
        get
        {
            lock (_gate) return _hash != null;
        }
    }

    internal readonly record struct Admission(string State, CancellationToken Revoked, string? HttpsOrigin = null);
    internal Admission Read(HttpRequest request)
    {
        lock (_gate)
        {
            if (_hash == null) return new("open", _openAccess.Token);
            var token = request.Cookies[_cookieName!];
            if (token != null && _sessions.TryGetValue(token, out var session) && _clock.GetUtcNow() < session.Expires &&
                !session.Lifetime.IsCancellationRequested)
                return new("unlocked", session.Lifetime.Token, session.HttpsOrigin);
            return new("locked", default);
        }
    }

    internal enum Result { Success, InvalidPassword, TooManyAttempts, InvalidNewPassword, Conflict }

    private Result Verify(string? password, string? address)
    {
        var now = _clock.GetUtcNow();
        _failures.RemoveAll(failure => now - failure.Time >= TimeSpan.FromMinutes(1));
        if (_failures.Count >= 60 || _failures.Count(failure => failure.Address == address) >= 8)
            return Result.TooManyAttempts;
        if (password is { Length: > 0 and <= 1024 } &&
            _hasher.VerifyHashedPassword(this, _hash!, password) != PasswordVerificationResult.Failed)
            return Result.Success;
        _failures.Add((address, now));
        return Result.InvalidPassword;
    }

    internal Result Unlock(HttpContext context, string? password)
    {
        lock (_credentials)
        {
            if (_hash == null) return Result.Success;
            var result = Verify(password, context.Connection.RemoteIpAddress?.ToString());
            if (result == Result.Success)
                lock (_gate) IssueSession(context);
            return result;
        }
    }

    internal Result ChangePassword(HttpContext context, string? current, string? replacement, bool disable)
    {
        if (!disable && (string.IsNullOrWhiteSpace(replacement) || replacement.Length > 1024))
            return Result.InvalidNewPassword;
        lock (_credentials)
        {
            if (_hash == null && (disable || !string.IsNullOrEmpty(current))) return Result.Conflict;
            if (_hash != null)
            {
                var result = Verify(current, context.Connection.RemoteIpAddress?.ToString());
                if (result != Result.Success) return result;
            }

            var hash = disable ? null : _hasher.HashPassword(this, replacement!);
            if (hash == null) File.Delete(_file);
            else Save(hash);
            lock (_gate)
            {
                if (_cookieName != null) context.Response.Cookies.Delete(_cookieName, CookieOptions(context));
                UseHash(hash);
                foreach (var session in _sessions.Values) Revoke(session.Lifetime);
                _sessions.Clear();
                Revoke(_openAccess);
                _openAccess = new();
                if (!disable) IssueSession(context);
            }
            _failures.Clear();
            return Result.Success;
        }
    }

    internal void Lock(HttpContext context)
    {
        lock (_gate)
        {
            if (_cookieName == null) return;
            if (context.Request.Cookies[_cookieName] is { } token && _sessions.Remove(token, out var session))
                Revoke(session.Lifetime);
            context.Response.Cookies.Delete(_cookieName, CookieOptions(context));
        }
    }

    private void IssueSession(HttpContext context)
    {
        if (context.Items.ContainsKey(InstanceAccessMiddleware.DeviceKey)) return;
        foreach (var token in _sessions.Where(item => item.Value.Lifetime.IsCancellationRequested).Select(item => item.Key).ToArray())
        {
            _sessions[token].Lifetime.Dispose();
            _sessions.Remove(token);
        }
        if (context.Request.Cookies[_cookieName!] is { } previous && _sessions.Remove(previous, out var old))
            Revoke(old.Lifetime);
        if (_sessions.Count >= 256)
        {
            var oldest = _sessions.First();
            _sessions.Remove(oldest.Key);
            Revoke(oldest.Value.Lifetime);
        }

        var value = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var options = CookieOptions(context);
        _sessions[value] = new Session(new CancellationTokenSource(Lifetime, _clock), _clock.GetUtcNow() + Lifetime,
            options.Secure ? context.Request.Headers.Origin.ToString() : null);
        options.MaxAge = Lifetime;
        context.Response.Cookies.Append(_cookieName!, value, options);
    }

    private static CookieOptions CookieOptions(HttpContext context) => new()
    {
        HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/", IsEssential = true,
        // Credential mutations have already passed the owner-origin guard, including TLS termination.
        Secure = context.Request.IsHttps || Uri.TryCreate(context.Request.Headers.Origin.ToString(),
            UriKind.Absolute, out var origin) && origin.Scheme == "https"
    };

    private static void Revoke(CancellationTokenSource source)
    {
        source.Cancel();
        source.Dispose();
    }

    private void Save(string hash)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
        var temp = _file + "." + Guid.NewGuid().ToString("N");
        try
        {
            var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
            if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
            using (var stream = new FileStream(temp, options))
            {
                stream.Write(Encoding.UTF8.GetBytes(hash));
                stream.Flush(flushToDisk: true);
            }
            File.Move(temp, _file, overwrite: true);
        }
        finally { File.Delete(temp); }
    }
}
