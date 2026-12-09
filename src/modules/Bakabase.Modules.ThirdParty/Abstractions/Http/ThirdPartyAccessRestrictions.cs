using System.Net;
using System.Text;
using System.Text.Json;
using Bakabase.InsideWorld.Models.Constants;
using Microsoft.Extensions.Logging;

namespace Bakabase.Modules.ThirdParty.Abstractions.Http;

public sealed record ThirdPartyAccessRestriction(ThirdPartyId Source, DateTimeOffset RetryAt);

/// <summary>A source-wide hold. Ordinary per-request network retries must let it propagate.</summary>
public sealed class ThirdPartyAccessRestrictedException(ThirdPartyAccessRestriction restriction)
    : Exception($"{restriction.Source} access is temporarily restricted until {restriction.RetryAt:O}.")
{
    public ThirdPartyAccessRestriction Restriction { get; } = restriction;
}

/// <summary>Shared across clients, downloader workers and HttpClientFactory handler lifetimes.</summary>
public sealed class ThirdPartyAccessRestrictions
{
    private readonly TimeProvider _clock;
    private readonly string? _stateFile;
    private readonly ILogger<ThirdPartyAccessRestrictions>? _logger;
    private readonly object _gate = new();
    private readonly Dictionary<ThirdPartyId, ThirdPartyAccessRestriction> _holds = new();

    public ThirdPartyAccessRestrictions(TimeProvider? clock = null, string? stateFile = null,
        ILogger<ThirdPartyAccessRestrictions>? logger = null)
    {
        _clock = clock ?? TimeProvider.System;
        _stateFile = stateFile == null ? null : Path.GetFullPath(stateFile);
        _logger = logger;
        if (_stateFile == null) return;
        try
        {
            if (!File.Exists(_stateFile)) return;
            foreach (var hold in JsonSerializer.Deserialize<ThirdPartyAccessRestriction[]>(File.ReadAllBytes(_stateFile)) ?? [])
                if (hold != null && Enum.IsDefined(hold.Source) && hold.RetryAt > _clock.GetUtcNow())
                    _holds[hold.Source] = hold;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            _logger?.LogWarning(ex, "Could not load saved third-party access restrictions");
        }
    }

    public ThirdPartyAccessRestriction? Get(ThirdPartyId source)
    {
        lock (_gate)
        {
            if (!_holds.TryGetValue(source, out var hold)) return null;
            if (hold.RetryAt > _clock.GetUtcNow()) return hold;
            _holds.Remove(source);
            return null;
        }
    }

    public void ThrowIfRestricted(ThirdPartyId source)
    {
        if (Get(source) is { } hold) throw new ThirdPartyAccessRestrictedException(hold);
    }

    private static bool IsHttpRestriction(HttpResponseMessage response) =>
        response.StatusCode == HttpStatusCode.TooManyRequests ||
        response.StatusCode == HttpStatusCode.ServiceUnavailable && response.Headers.RetryAfter != null;

    /// <summary>
    /// Reject at the response headers boundary, before a caller buffers or validates a download.
    /// A source can enrich the deadline from a short error page. Large, slow or broken error bodies
    /// cannot obscure the HTTP restriction. Normal response streams remain untouched.
    /// </summary>
    public async Task ThrowIfHttpRestrictedAsync(ThirdPartyId source, HttpResponseMessage response,
        Func<string, TimeSpan?>? readBodyDelay, CancellationToken ct)
    {
        if (!IsHttpRestriction(response)) return;
        using (response)
        {
            TimeSpan? delay = null;
            const int maxNoticeBytes = 8192;
            if (readBodyDelay != null && response.Content.Headers.ContentLength is null or (> 0 and <= maxNoticeBytes))
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(2));
                try
                {
                    var stream = await response.Content.ReadAsStreamAsync(timeout.Token).ConfigureAwait(false);
                    var buffer = new byte[maxNoticeBytes + 1];
                    var read = await stream.ReadAtLeastAsync(buffer, buffer.Length, throwOnEndOfStream: false,
                        cancellationToken: timeout.Token).ConfigureAwait(false);
                    if (read <= maxNoticeBytes) delay = readBodyDelay(Encoding.UTF8.GetString(buffer, 0, read));
                }
                catch (Exception ex) when (ex is IOException or HttpRequestException or OperationCanceledException)
                {
                    // The response headers already established a hold, even if the caller cancelled the body.
                }
            }
            var hold = RecordResponseRestriction(source, response, delay);
            ct.ThrowIfCancellationRequested();
            throw new ThirdPartyAccessRestrictedException(hold);
        }
    }

    /// <summary>Handles the HTTP signal, optionally enriched with a site's own response-body signal.</summary>
    public void ThrowIfResponseRestricted(ThirdPartyId source, HttpResponseMessage response,
        bool restrictedBody = false, TimeSpan? bodyRetryAfter = null)
    {
        if (restrictedBody || IsHttpRestriction(response))
            throw new ThirdPartyAccessRestrictedException(RecordResponseRestriction(source, response, bodyRetryAfter));
    }

    private ThirdPartyAccessRestriction RecordResponseRestriction(ThirdPartyId source, HttpResponseMessage response,
        TimeSpan? bodyRetryAfter)
    {
        var header = response.Headers.RetryAfter;
        var now = _clock.GetUtcNow();
        var delay = header?.Delta ?? (header?.Date - now);
        if (bodyRetryAfter is { } bodyDelay && (delay == null || bodyDelay > delay)) delay = bodyDelay;
        // Some sites omit a deadline. Pause the source before letting its next queued task check again.
        var retryAfter = delay > TimeSpan.Zero ? delay.Value : TimeSpan.FromMinutes(5);
        var retryAt = retryAfter < DateTimeOffset.MaxValue - now ? now + retryAfter : DateTimeOffset.MaxValue;
        return Record(source, retryAt);
    }

    public ThirdPartyAccessRestriction Record(ThirdPartyId source, DateTimeOffset retryAt)
    {
        lock (_gate)
        {
            if (_holds.TryGetValue(source, out var current) && current.RetryAt >= retryAt) return current;
            var hold = new ThirdPartyAccessRestriction(source, retryAt.ToUniversalTime());
            _holds[source] = hold;
            if (_stateFile != null)
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(_stateFile)!);
                    var temporary = _stateFile + ".tmp";
                    File.WriteAllBytes(temporary, JsonSerializer.SerializeToUtf8Bytes(
                        _holds.Values.Where(r => r.RetryAt > _clock.GetUtcNow())));
                    File.Move(temporary, _stateFile, overwrite: true);
                }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
                {
                    _logger?.LogWarning(ex, "Could not persist the access restriction for {Source}", source);
                }
            }
            return hold;
        }
    }
}
