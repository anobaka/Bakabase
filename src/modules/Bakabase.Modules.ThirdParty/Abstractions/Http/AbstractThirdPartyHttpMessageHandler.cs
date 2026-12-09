using Bakabase.Abstractions.Components.Network;
using Bakabase.InsideWorld.Models.Constants;
using Bootstrap.Extensions;
using System.Diagnostics;

namespace Bakabase.Modules.ThirdParty.Abstractions.Http
{
    /// <summary>
    /// Non-generic holder for HttpRequestMessage.Options keys used by third-party handlers.
    /// </summary>
    public static class ThirdPartyRequestOptions
    {
        /// <summary>
        /// Per-request account key. When set, the handler uses this instead of "default" for the cookie container.
        /// </summary>
        public static readonly HttpRequestOptionsKey<string> AccountKey = new("ThirdParty.AccountKey");

        /// <summary>
        /// Per-request cookie string. When set, the handler uses this instead of Options.Cookie.
        /// </summary>
        public static readonly HttpRequestOptionsKey<string> Cookie = new("ThirdParty.Cookie");

        /// <summary>Probe an explicitly supplied cookie without reading or updating the account's cookie jar.</summary>
        public static readonly HttpRequestOptionsKey<bool> IsolateCookies = new("ThirdParty.IsolateCookies");

        /// <summary>Do not add configured Referer or extra headers to this request.</summary>
        public static readonly HttpRequestOptionsKey<bool> SkipConfiguredHeaders = new("ThirdParty.SkipConfiguredHeaders");

        /// <summary>Strip credentials and Referer after HttpClient defaults and source headers are merged.</summary>
        public static readonly HttpRequestOptionsKey<bool> SuppressSensitiveHeaders = new("ThirdParty.SuppressSensitiveHeaders");

        /// <summary>Final local check after source pacing, immediately before sending. Must not make HTTP requests.</summary>
        public static readonly HttpRequestOptionsKey<Func<CancellationToken, Task>> BeforeSend = new("ThirdParty.BeforeSend");

        /// <summary>Optional redacted display key; never changes the actual request URI.</summary>
        public static readonly HttpRequestOptionsKey<string> RequestLogKey = new("ThirdParty.RequestLogKey");
    }

    public abstract class AbstractThirdPartyHttpMessageHandler<TOptions> : HttpClientHandler
        where TOptions : class, IThirdPartyHttpClientOptions, new()
    {
        private readonly ThirdPartyHttpRequestLogger _logger;
        private readonly IThirdPartyCookieContainer? _cookieContainer;
        private readonly ThirdPartyAccessRestrictions? _accessRestrictions;
        private ThirdPartyId ThirdPartyId { get; }
        private readonly object _requestGate = new();
        private int _activeRequests;
        private long? _lastRequestTimestamp;
        private TaskCompletionSource _stateChanged = NewStateChangedSignal();

        private TOptions _options;

        /// <summary>
        /// Cookie container key prefix for this handler. Used to scope containers per source.
        /// </summary>
        protected string CookieContainerKeyPrefix => $"{ThirdPartyId}:";

        protected AbstractThirdPartyHttpMessageHandler(ThirdPartyHttpRequestLogger logger, ThirdPartyId thirdPartyId, BakabaseWebProxy webProxy, TOptions options, IThirdPartyCookieContainer? cookieContainer = null,
            ThirdPartyAccessRestrictions? accessRestrictions = null)
        {
            _logger = logger;
            ThirdPartyId = thirdPartyId;
            _cookieContainer = cookieContainer;
            _accessRestrictions = accessRestrictions;
            _options = options;
            // Bound to this source rather than using the global proxy directly, so a downloader can be
            // routed differently from the rest. Falls back to the global setting when it has no override.
            Proxy = webProxy.ForThirdParty(thirdPartyId);
            // Disable automatic cookie handling since we manage cookies manually via headers
            UseCookies = false;
            ConfigureHandler();
        }

        /// <summary>
        /// Override to configure HttpClientHandler properties (e.g. AllowAutoRedirect).
        /// Called at the end of the constructor.
        /// </summary>
        protected virtual void ConfigureHandler()
        {
        }

        // Invalid saved values must not make the request queue permanently unenterable.
        private static int NormalizeConcurrency(int maxConcurrency) => Math.Max(1, maxConcurrency);

        protected TOptions Options
        {
            get => Volatile.Read(ref _options);
            set
            {
                lock (_requestGate)
                {
                    Volatile.Write(ref _options, value);
                    NotifyStateChanged();
                }
            }
        }

        protected virtual bool CanReportAccessRestriction(Uri? uri) => true;
        protected virtual Func<string, TimeSpan?>? ReadRestrictionDelay => null;

        private Task CheckResponseAccessAsync(HttpRequestMessage request, HttpResponseMessage response, CancellationToken ct) =>
            _accessRestrictions != null && CanReportAccessRestriction(response.RequestMessage?.RequestUri ?? request.RequestUri)
                ? _accessRestrictions.ThrowIfHttpRestrictedAsync(ThirdPartyId, response, ReadRestrictionDelay, ct)
                : Task.CompletedTask;

        protected virtual void BeforeRequesting(HttpRequestMessage request, CancellationToken ct)
        {
            _populateRequest(request);
        }

        protected virtual Task BeforeRequestingAsync(HttpRequestMessage request, CancellationToken ct)
        {
            _populateRequest(request);
            return Task.CompletedTask;
        }

        private (string accountKey, string? cookie) GetRequestCookieInfo(HttpRequestMessage request)
        {
            request.Options.TryGetValue(ThirdPartyRequestOptions.AccountKey, out var accountKey);
            request.Options.TryGetValue(ThirdPartyRequestOptions.Cookie, out var cookie);
            return (accountKey ?? "default", cookie ?? Options.Cookie);
        }

        private void _populateRequest(HttpRequestMessage request)
        {
            if (Options.UserAgent.IsNotEmpty())
            {
                request.Headers.UserAgent.Clear();
                request.Headers.Add("User-Agent",
                    Options.UserAgent ?? IThirdPartyHttpClientOptions.DefaultUserAgent);
            }

            if (UsesIsolatedCookies(request))
            {
                request.Headers.Remove("Cookie");
                if (request.Options.TryGetValue(ThirdPartyRequestOptions.Cookie, out var supplied) &&
                    !string.IsNullOrWhiteSpace(supplied))
                {
                    request.Headers.Add("Cookie", supplied);
                }
            }
            else if (!request.Headers.Contains("Cookie"))
            {
                var (accountKey, cookie) = GetRequestCookieInfo(request);
                if (_cookieContainer != null && request.RequestUri != null)
                {
                    var cookieHeader = _cookieContainer.GetCookieHeader(
                        $"{CookieContainerKeyPrefix}{accountKey}", cookie, request.RequestUri);
                    if (cookieHeader != null)
                    {
                        request.Headers.Add("Cookie", cookieHeader);
                    }
                }
                else if (cookie.IsNotEmpty())
                {
                    request.Headers.Add("Cookie", cookie);
                }
            }

            request.Options.TryGetValue(ThirdPartyRequestOptions.SkipConfiguredHeaders, out var skipConfiguredHeaders);
            if (!skipConfiguredHeaders && Options.Referer.IsNotEmpty())
            {
                request.Headers.Add("Referer", Options.Referer);
            }

            if (!skipConfiguredHeaders && Options.Headers != null)
            {
                foreach (var (k, v) in Options.Headers)
                {
                    request.Headers.Add(k, v);
                }
            }

            if (request.Options.TryGetValue(ThirdPartyRequestOptions.SuppressSensitiveHeaders, out var suppress) && suppress)
            {
                request.Headers.Remove("Cookie");
                request.Headers.Remove("Authorization");
                request.Headers.Remove("Proxy-Authorization");
                request.Headers.Remove("Referer");
            }
        }

        private static bool UsesIsolatedCookies(HttpRequestMessage request) =>
            request.Options.TryGetValue(ThirdPartyRequestOptions.IsolateCookies, out var isolated) && isolated;

        private void _processResponse(HttpRequestMessage request, HttpResponseMessage response)
        {
            if (_cookieContainer != null && request.RequestUri != null && !UsesIsolatedCookies(request))
            {
                var (accountKey, cookie) = GetRequestCookieInfo(request);
                _cookieContainer.ProcessResponse(
                    $"{CookieContainerKeyPrefix}{accountKey}", cookie, request.RequestUri, response);
            }
        }

        private static TaskCompletionSource NewStateChangedSignal() =>
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        // Call only under _requestGate. A changed limit or a completed request makes every
        // waiter recheck the current capacity and pacing; no stale semaphore debt is retained.
        private void NotifyStateChanged()
        {
            var previous = _stateChanged;
            _stateChanged = NewStateChangedSignal();
            previous.TrySetResult();
        }

        private async Task EnterRequestAsync(CancellationToken ct)
        {
            while (true)
            {
                Task changed;
                lock (_requestGate)
                {
                    ct.ThrowIfCancellationRequested();
                    _accessRestrictions?.ThrowIfRestricted(ThirdPartyId);
                    if (_activeRequests < NormalizeConcurrency(_options.MaxConcurrency))
                    {
                        _activeRequests++;
                        return;
                    }

                    changed = _stateChanged.Task;
                }

                await changed.WaitAsync(ct).ConfigureAwait(false);
            }
        }

        private async Task WaitForRequestStartAsync(CancellationToken ct)
        {
            while (true)
            {
                Task changed;
                TimeSpan delay;
                lock (_requestGate)
                {
                    ct.ThrowIfCancellationRequested();
                    delay = _lastRequestTimestamp is { } previous
                        ? TimeSpan.FromMilliseconds(Math.Max(0, _options.RequestInterval)) -
                          Stopwatch.GetElapsedTime(previous)
                        : TimeSpan.Zero;
                    if (delay <= TimeSpan.Zero)
                    {
                        _lastRequestTimestamp = Stopwatch.GetTimestamp();
                        return;
                    }

                    changed = _stateChanged.Task;
                }

                try
                {
                    await changed.WaitAsync(delay, ct).ConfigureAwait(false);
                }
                catch (TimeoutException)
                {
                    // The interval elapsed. Recheck against the most recent request start.
                }
            }
        }

        private void ExitRequest()
        {
            lock (_requestGate)
            {
                _activeRequests--;
                NotifyStateChanged();
            }
        }

        protected sealed override HttpResponseMessage Send(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            EnterRequestAsync(cancellationToken).GetAwaiter().GetResult();
            try
            {
                BeforeRequesting(request, cancellationToken);
                WaitForRequestStartAsync(cancellationToken).GetAwaiter().GetResult();
                if (request.Options.TryGetValue(ThirdPartyRequestOptions.BeforeSend, out var beforeSend))
                    beforeSend(cancellationToken).GetAwaiter().GetResult();
                _accessRestrictions?.ThrowIfRestricted(ThirdPartyId);
                var redactExceptionDetails = request.Options.TryGetValue(ThirdPartyRequestOptions.RequestLogKey,
                    out var requestLogKey);
                var response = _logger.Capture(ThirdPartyId, () => base.Send(request, cancellationToken),
                    redactExceptionDetails ? requestLogKey : request.RequestUri?.ToString(),
                    ct: cancellationToken, redactExceptionDetails: redactExceptionDetails);
                _processResponse(request, response);
                CheckResponseAccessAsync(request, response, cancellationToken).GetAwaiter().GetResult();
                return response;
            }
            finally
            {
                ExitRequest();
            }
        }

        protected sealed override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            await EnterRequestAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                await BeforeRequestingAsync(request, cancellationToken).ConfigureAwait(false);
                await WaitForRequestStartAsync(cancellationToken).ConfigureAwait(false);
                if (request.Options.TryGetValue(ThirdPartyRequestOptions.BeforeSend, out var beforeSend))
                    await beforeSend(cancellationToken).ConfigureAwait(false);
                _accessRestrictions?.ThrowIfRestricted(ThirdPartyId);
                // Capacity covers the existing SendAsync boundary (response headers), not body reads.
                // Never hold the scheduling lock while the network is pending: slow headers must not
                // serialize every request regardless of MaxConcurrency.
                var redactExceptionDetails = request.Options.TryGetValue(ThirdPartyRequestOptions.RequestLogKey,
                    out var requestLogKey);
                var response = await _logger.CaptureAsync(ThirdPartyId,
                    () => base.SendAsync(request, cancellationToken),
                    redactExceptionDetails ? requestLogKey : request.RequestUri?.ToString(),
                    ct: cancellationToken, redactExceptionDetails: redactExceptionDetails).ConfigureAwait(false);
                _processResponse(request, response);
                await CheckResponseAccessAsync(request, response, cancellationToken).ConfigureAwait(false);
                return response;
            }
            finally
            {
                ExitRequest();
            }
        }
    }
}
