using System;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text.Json;
using Bakabase.Infrastructures.Components.App.Profiles;
using Bakabase.Infrastructures.Components.App.SingleInstance;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;
using Bakabase.Infrastructures.Components.Gui;

namespace Bakabase.Service.Components;

public sealed record AppUpdateSourceView(bool Supported, string DefaultBaseUrl, string? CustomBaseUrl,
    string EffectiveBaseUrl, bool EnvironmentOverride);
public sealed record AppUpdateSourceInput(string? BaseUrl);

/// <summary>Desktop installation preference outside every importable or synchronized data directory.</summary>
public sealed class BakabaseUpdateSource : IAppUpdateSource
{
    public const string EnvVarName = "BAKABASE_UPDATE_URL";
    public const string DefaultBaseUrl = "https://cdn-public.anobaka.com/app/bakabase/releases/";
    private readonly string _directory;
    private readonly Func<string?> _environment;
    private readonly bool _supported;
    private string PreferenceFile => Path.Combine(_directory, "update-source.json");

    public BakabaseUpdateSource(IGuiAdapter gui)
        : this(gui is not NullGuiAdapter, Path.Combine(DesktopProfileRegistry.ForCurrentUser().RootDirectory,
            "installations", DataDirectoryIdentity.Hash(DataDirectoryIdentity.Normalize(System.AppContext.BaseDirectory))),
            () => Environment.GetEnvironmentVariable(EnvVarName)) { }

    internal BakabaseUpdateSource(bool supported, string directory, Func<string?> environment)
    {
        _supported = supported;
        _directory = directory;
        _environment = environment;
    }

    internal sealed record Preference(string? Url, Guid Revision);
    internal sealed record Snapshot(string Url, Guid Revision);

    private Preference ReadPreference()
    {
        if (!_supported || !File.Exists(PreferenceFile)) return new(null, Guid.Empty);
        using var input = new FileStream(PreferenceFile, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        if (input.Length > 16384) throw new InvalidDataException("The desktop update source setting is too large.");
        var setting = JsonSerializer.Deserialize<Preference>(input)
            ?? throw new InvalidDataException("The desktop update source setting is invalid.");
        return setting with { Url = Normalize(setting.Url) };
    }

    private string? EnvironmentUrl => _environment()?.Trim() is { Length: > 0 } url ? url : null;

    internal Snapshot GetSnapshot()
    {
        if (EnvironmentUrl is { } configured) return new(configured, Guid.Empty);
        var preference = ReadPreference();
        return new(preference.Url ?? DefaultBaseUrl, preference.Revision);
    }

    public string GetBaseUrl() => GetSnapshot().Url;

    public AppUpdateSourceView Describe()
    {
        var preference = ReadPreference();
        var configured = EnvironmentUrl;
        // An operator may have placed secrets in a legacy override. Do not echo them to the browser.
        var display = configured == null ? preference.Url ?? DefaultBaseUrl
            : Uri.TryCreate(configured, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" &&
              uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0 ? configured : "";
        return new(_supported, DefaultBaseUrl, preference.Url, display, configured != null);
    }

    internal FileStream AcquireLease()
    {
        Directory.CreateDirectory(_directory);
        try
        {
            return new FileStream(Path.Combine(_directory, ".update-source.lock"),
                FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
        }
        catch (IOException e)
        {
            throw new InvalidOperationException("Another workspace is updating or changing the update source.", e);
        }
    }

    // Caller holds the installation lease. A new revision also invalidates a workspace that
    // slept through a switch away from a source and back to the very same URL.
    internal void Save(string? baseUrl)
    {
        if (!_supported || EnvironmentUrl != null)
            throw new InvalidOperationException("This installation's update source cannot be changed here.");
        var normalized = Normalize(baseUrl);
        if (ReadPreference().Url == normalized) return;
        var temp = PreferenceFile + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temp, JsonSerializer.Serialize(new Preference(normalized, Guid.NewGuid())));
            File.Move(temp, PreferenceFile, overwrite: true);
        }
        finally { File.Delete(temp); }
    }

    internal static string? Normalize(string? input)
    {
        if (string.IsNullOrWhiteSpace(input)) return null;
        var value = input.Trim();
        if (value.Length > 2048 || value.Any(char.IsControl) || value.IndexOfAny(['\\', '?', '#']) >= 0 ||
            !Uri.TryCreate(value, UriKind.Absolute, out var uri) || !uri.IsWellFormedOriginalString() ||
            uri.Scheme is not ("http" or "https") || uri.HostNameType == UriHostNameType.Unknown ||
            uri.UserInfo.Length != 0 || uri.Authority.Contains('@') || value.Split('/')[2].Contains('@') ||
            uri.Port == 0 || uri.Scheme == "http" && !IsLocalHost(uri.IdnHost))
            throw new ArgumentException("Enter an HTTPS directory URL or an HTTP directory on your local network, without credentials, a query, or a fragment.");
        return uri.AbsoluteUri.TrimEnd('/') + "/";
    }

    private static bool IsLocalHost(string host)
    {
        host = host.Trim('[', ']').TrimEnd('.');
        if (!IPAddress.TryParse(host, out var ip))
            return !host.Contains('.') || host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) ||
                   host.EndsWith(".home.arpa", StringComparison.OrdinalIgnoreCase) ||
                   host.EndsWith(".lan", StringComparison.OrdinalIgnoreCase);
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
            return ip.IsIPv6LinkLocal || ip.IsIPv6UniqueLocal;
        var bytes = ip.GetAddressBytes();
        return bytes[0] == 10 || bytes[0] == 172 && bytes[1] is >= 16 and <= 31 ||
               bytes[0] == 192 && bytes[1] == 168 || bytes[0] == 169 && bytes[1] == 254;
    }
}
