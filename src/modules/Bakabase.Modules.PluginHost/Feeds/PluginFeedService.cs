using System.Net;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;
using Bakabase.Modules.PluginHost.Abstractions.Models;
using Bakabase.Modules.PluginHost.Storage;
using Bakabase.Plugin.Abstractions;

namespace Bakabase.Modules.PluginHost.Feeds;

/// <summary>
/// Manages user-configured external plugin manifest URLs (<c>index.min.json</c>).
/// Ships with zero built-in URLs; enforces HTTPS for public hosts and SHA-256 package verification.
/// </summary>
public sealed class PluginFeedManager
{
    public const long MaxFeedBytes = 2L * 1024 * 1024;
    public const long MaxPackageDownloadBytes = 64L * 1024 * 1024;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNameCaseInsensitive = true
    };

    private readonly PluginDirectoryLayout _layout;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly SemaphoreSlim _gate = new(1, 1);

    public PluginFeedManager(PluginDirectoryLayout layout, IHttpClientFactory httpClientFactory)
    {
        _layout = layout;
        _httpClientFactory = httpClientFactory;
    }

    public async Task<IReadOnlyList<PluginFeedSource>> GetFeedsAsync(CancellationToken ct = default)
    {
        await _gate.WaitAsync(ct);
        try
        {
            return await ReadFeedsInternalAsync(ct);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<PluginFeedSource> AddFeedAsync(string rawUrl, string? name = null, CancellationToken ct = default)
    {
        var normalizedUrl = NormalizeFeedUrl(rawUrl);
        await _gate.WaitAsync(ct);
        try
        {
            var feeds = await ReadFeedsInternalAsync(ct);
            var existing = feeds.FirstOrDefault(f => string.Equals(f.Url, normalizedUrl, StringComparison.OrdinalIgnoreCase));
            if (existing != null)
            {
                return existing;
            }

            var created = new PluginFeedSource
            {
                Id = Guid.NewGuid().ToString("N")[..12],
                Url = normalizedUrl,
                Name = string.IsNullOrWhiteSpace(name) ? null : name.Trim(),
                AddedAtUtc = DateTime.UtcNow
            };
            feeds.Add(created);
            await PluginDirectoryLayout.WriteJsonAtomicAsync(_layout.FeedsFilePath, feeds, JsonOptions, ct);
            return created;
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task RemoveFeedAsync(string feedId, CancellationToken ct = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(feedId);
        await _gate.WaitAsync(ct);
        try
        {
            var feeds = await ReadFeedsInternalAsync(ct);
            if (feeds.RemoveAll(f => string.Equals(f.Id, feedId, StringComparison.Ordinal)) > 0)
            {
                await PluginDirectoryLayout.WriteJsonAtomicAsync(_layout.FeedsFilePath, feeds, JsonOptions, ct);
            }
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task<PluginFeedIndex> FetchCatalogAsync(string feedId, CancellationToken ct = default)
    {
        var feed = (await GetFeedsAsync(ct)).FirstOrDefault(f => string.Equals(f.Id, feedId, StringComparison.Ordinal))
                   ?? throw new KeyNotFoundException($"Plugin feed '{feedId}' was not found.");

        using var client = _httpClientFactory.CreateClient();
        using var response = await client.GetAsync(feed.Url, HttpCompletionOption.ResponseHeadersRead, ct);
        response.EnsureSuccessStatusCode();

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var buffer = await ReadBoundedAsync(stream, MaxFeedBytes, ct);
        buffer.Position = 0;

        var index = await JsonSerializer.DeserializeAsync<PluginFeedIndex>(buffer, JsonOptions, ct)
                    ?? throw new InvalidDataException("Feed manifest deserialized to null.");

        index.Packages.RemoveAll(p => !PluginIdentity.IsValid(p.Id) || string.IsNullOrWhiteSpace(p.Version));
        return index;
    }

    public async Task<MemoryStream> DownloadVerifiedPackageAsync(
        string feedUrl,
        PluginFeedPackageEntry entry,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(entry.Sha256) || entry.Sha256.Trim().Length != 64)
        {
            throw new InvalidDataException($"Feed entry '{entry.Id}' is missing a 64-character SHA-256 digest.");
        }

        var baseUri = new Uri(feedUrl, UriKind.Absolute);
        if (!Uri.TryCreate(baseUri, entry.DownloadUrl, out var packageUri))
        {
            throw new InvalidDataException($"Invalid downloadUrl '{entry.DownloadUrl}' for '{entry.Id}'.");
        }

        var validatedPackageUrl = NormalizeFeedUrl(packageUri.AbsoluteUri);
        using var client = _httpClientFactory.CreateClient();
        using var response = await client.GetAsync(validatedPackageUrl, HttpCompletionOption.ResponseHeadersRead, ct);
        response.EnsureSuccessStatusCode();

        await using var network = await response.Content.ReadAsStreamAsync(ct);
        var payload = await ReadBoundedAsync(network, MaxPackageDownloadBytes, ct);
        var actualHash = Convert.ToHexStringLower(SHA256.HashData(payload.GetBuffer().AsSpan(0, (int) payload.Length)));
        if (!string.Equals(actualHash, entry.Sha256.Trim(), StringComparison.OrdinalIgnoreCase))
        {
            payload.Dispose();
            throw new InvalidDataException(
                $"SHA-256 verification failed for '{entry.Id}': expected {entry.Sha256.Trim().ToLowerInvariant()}, got {actualHash}.");
        }

        payload.Position = 0;
        return payload;
    }

    public static string NormalizeFeedUrl(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            throw new ArgumentException("A feed URL is required.", nameof(input));
        }

        var value = input.Trim();
        if (value.Length > 2048 ||
            value.Any(char.IsControl) ||
            value.Contains('\\') ||
            !Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            !uri.IsWellFormedOriginalString() ||
            uri.Scheme is not ("http" or "https") ||
            uri.HostNameType == UriHostNameType.Unknown ||
            uri.UserInfo.Length != 0 ||
            !string.IsNullOrEmpty(uri.Fragment) ||
            (uri.Scheme == "http" && !IsLocalOrPrivateHost(uri.IdnHost)))
        {
            throw new ArgumentException(
                "Enter an HTTPS manifest URL (or an HTTP URL on localhost/LAN without credentials or fragments).",
                nameof(input));
        }

        return uri.AbsoluteUri;
    }

    private static bool IsLocalOrPrivateHost(string host)
    {
        host = host.Trim('[', ']').TrimEnd('.');
        if (!IPAddress.TryParse(host, out var ip))
        {
            return string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) ||
                   host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) ||
                   host.EndsWith(".home.arpa", StringComparison.OrdinalIgnoreCase) ||
                   host.EndsWith(".lan", StringComparison.OrdinalIgnoreCase);
        }

        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return true;
        if (ip.AddressFamily == AddressFamily.InterNetworkV6)
        {
            return ip.IsIPv6LinkLocal || ip.IsIPv6UniqueLocal;
        }

        var b = ip.GetAddressBytes();
        return b[0] == 10 ||
               (b[0] == 172 && b[1] is >= 16 and <= 31) ||
               (b[0] == 192 && b[1] == 168) ||
               (b[0] == 169 && b[1] == 254);
    }

    private static async Task<MemoryStream> ReadBoundedAsync(Stream source, long maxBytes, CancellationToken ct)
    {
        var ms = new MemoryStream();
        var buffer = new byte[32768];
        int read;
        while ((read = await source.ReadAsync(buffer, ct)) > 0)
        {
            if (ms.Length + read > maxBytes)
            {
                ms.Dispose();
                throw new InvalidDataException($"Remote payload exceeded {maxBytes} bytes.");
            }

            ms.Write(buffer, 0, read);
        }

        return ms;
    }

    private async Task<List<PluginFeedSource>> ReadFeedsInternalAsync(CancellationToken ct)
    {
        if (!File.Exists(_layout.FeedsFilePath))
        {
            return [];
        }

        await using var stream = new FileStream(_layout.FeedsFilePath, FileMode.Open, FileAccess.Read, FileShare.Read);
        return await JsonSerializer.DeserializeAsync<List<PluginFeedSource>>(stream, JsonOptions, ct) ?? [];
    }
}
