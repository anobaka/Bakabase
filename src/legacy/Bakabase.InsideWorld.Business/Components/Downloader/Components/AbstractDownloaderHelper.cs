using System;
using System.Diagnostics;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Network;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.ThirdParty.Abstractions.Http;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Input;
using Bakabase.InsideWorld.Business.Components.Configurations.Models.Domain;
using Bootstrap.Components.Configuration.Abstractions;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components
{
    /// <summary>
    /// Abstract base class for downloader helpers that provide both options and validation functionality
    /// </summary>
    /// <typeparam name="TOptions">The options type</typeparam>
    public abstract class AbstractDownloaderHelper<TOptions>(
        IBOptionsManager<TOptions> optionsManager,
        IDownloaderLocalizer localizer,
        Func<HttpRequestMessage, Task<HttpResponseMessage>> sendProbe,
        IUserStoragePolicy storagePolicy,
        IBOptions<DownloaderGlobalOptions> globalOptions)
        : IDownloaderHelper
        where TOptions : class, ISimpleDownloaderOptionsHolder
    {
        protected AbstractDownloaderHelper(IBOptionsManager<TOptions> optionsManager, IDownloaderLocalizer localizer,
            HttpClient httpClient, IUserStoragePolicy storagePolicy, IBOptions<DownloaderGlobalOptions> globalOptions)
            : this(optionsManager, localizer, httpClient.SendAsync, storagePolicy, globalOptions) { }

        public abstract ThirdPartyId ThirdPartyId { get; }

        /// <summary>
        /// How long a cookie that has just been proven good is taken on trust.
        /// </summary>
        /// <remarks>
        /// Validation is a live network round trip, and it runs as the first act of <em>every</em>
        /// start attempt — so draining a queue of a thousand tasks made a thousand identical requests
        /// to the source before any of them downloaded anything, and every one of them was a chance
        /// for a transient network blip to park a task in Failed.
        ///
        /// Only success is remembered, and only against the exact cookie that produced it, so a
        /// changed or cleared cookie is re-checked at once and a failing one is retried at once. A
        /// cookie that expires inside the window costs a failed download, which the download itself
        /// reports — the same thing that happens when it expires mid-download today.
        /// </remarks>
        private static readonly TimeSpan CookieValidityWindow = TimeSpan.FromMinutes(5);

        private string? _lastValidCookie;
        private DateTime _lastValidCookieAt;
        private readonly object _cookieValidationLock = new();

        /// <summary>
        /// Optional URL to validate cookie correctness
        /// </summary>
        protected virtual string? CookieValidationUrl => null;

        /// <summary>
        /// Perform additional platform-specific validation
        /// </summary>
        /// <param name="options">The options to validate</param>
        /// <returns>Validation result</returns>
        protected virtual Task<BaseResponse> ValidateAdditional(DownloaderOptions options)
        {
            return Task.FromResult(BaseResponseBuilder.Ok);
        }

        protected virtual HttpRequestMessage CreateCookieValidationRequest(string cookie)
        {
            var request = new HttpRequestMessage(HttpMethod.Get, CookieValidationUrl);
            request.Headers.Add("Cookie", cookie);
            return request;
        }

        /// <summary>
        /// Validate cookie by making a test request
        /// </summary>
        /// <param name="cookie">Cookie to validate</param>
        /// <returns>True if cookie is valid</returns>
        protected virtual async Task<bool> ValidateCookieAsync(string cookie)
        {
            if (string.IsNullOrWhiteSpace(CookieValidationUrl))
            {
                return true; // No validation URL provided, assume valid
            }

            for (var attempt = 1;; attempt++)
            {
                // This check runs inside the queue's scheduling pass, so only a failure that came back
                // quickly (a reset, a cut-off handshake, a 503) earns another attempt. One that took
                // long — an HttpClient timeout, or an unreachable host running out the OS connect
                // timeout — would only make every pass wait that long again.
                var startedAt = Stopwatch.GetTimestamp();
                try
                {
                    using var request = CreateCookieValidationRequest(cookie);

                    using var response = await sendProbe(request);
                    if (attempt >= MaxCookieValidationAttempts ||
                        !TransientNetworkError.IsTransientStatusCode(response.StatusCode) ||
                        Stopwatch.GetElapsedTime(startedAt) > CookieValidationFastFailure)
                    {
                        return await IsCookieValidResponse(response);
                    }
                }
                catch (ThirdPartyAccessRestrictedException)
                {
                    throw; // The queue owns the source-wide wait.
                }
                catch (Exception e) when (attempt < MaxCookieValidationAttempts &&
                                          e is not OperationCanceledException &&
                                          Stopwatch.GetElapsedTime(startedAt) <= CookieValidationFastFailure &&
                                          TransientNetworkError.IsTransient(e))
                {
                    // Retried below.
                }
                catch
                {
                    return false;
                }

                // Every failure here reads as "invalid cookie" and parks the task in Failed before it
                // has downloaded anything, so a momentary blip — a dropped connection, a 503 — must not
                // get that far.
                await Task.Delay(TransientNetworkError.GetBackoffDelay(attempt - 1, TimeSpan.FromSeconds(1),
                    TimeSpan.FromSeconds(5)));
            }
        }

        /// <summary>
        /// Attempts at the cookie check, the first included. Only transient network failures are retried.
        /// </summary>
        private const int MaxCookieValidationAttempts = 3;

        /// <summary>
        /// A cookie check that failed within this long failed fast enough to be worth repeating.
        /// </summary>
        protected virtual TimeSpan CookieValidationFastFailure => TimeSpan.FromSeconds(5);

        /// <summary>
        /// Determine if the HTTP response indicates a valid cookie
        /// Override this method to customize validation logic
        /// </summary>
        /// <param name="response">HTTP response from validation request</param>
        /// <returns>True if cookie is considered valid</returns>
        protected virtual async Task<bool> IsCookieValidResponse(HttpResponseMessage response)
        {
            // Default implementation: successful status code means valid cookie
            return response.IsSuccessStatusCode;
        }

        /// <summary>
        /// Build download tasks from input model
        /// Override this method to provide custom task building logic
        /// </summary>
        /// <param name="model">The input model</param>
        /// <returns>Array of download tasks</returns>
        public virtual async Task<DownloadTask[]> BuildTasks(DownloadTaskAddInputModel model)
        {
            ArgumentNullException.ThrowIfNull(model);
            var path = DownloadDirectoryResolver.Resolve(model.DownloadPath, optionsManager.Value.DefaultPath,
                globalOptions.Value.DefaultDownloadPath, ThirdPartyId);
            if (path != null) model.DownloadPath = path;
            storagePolicy.EnsurePathAllowed(model.DownloadPath!);
            return await BuildValidatedTasks(model);
        }

        // Only derived factories for server-owned work may call this after checking their own
        // deterministic internal destination. Public/manual task creation always uses BuildTasks.
        protected async Task<DownloadTask[]> BuildValidatedTasks(DownloadTaskAddInputModel model)
        {
            // Validate the model before building tasks
            await ValidateTaskCreationAsync(model);

            // Default implementation - can be overridden by specific helpers
            var tasks = model.Keys?.Select(key => new DownloadTask
            {
                Key = key,
                Name = model.Names?.ElementAtOrDefault(model.Keys.IndexOf(key)) ?? key,
                ThirdPartyId = ThirdPartyId,
                Type = model.Type,
                StartPage = model.StartPage,
                EndPage = model.EndPage,
                Interval = model.Interval,
                AutoRetry = model.AutoRetry,
                Status = DownloadTaskStatus.Idle,
                DownloadPath = model.DownloadPath,
                CreatedAt = DateTime.Now,
                Options = model.Options
            }).ToArray() ?? [];

            return tasks;
        }

        /// <summary>
        /// Validate download task creation parameters
        /// </summary>
        /// <param name="model">The input model to validate</param>
        protected virtual async Task ValidateTaskCreationAsync(DownloadTaskAddInputModel model)
        {
            var result = await ValidateTaskCreationInternalAsync(model);
            if (!result.IsSuccess())
            {
                throw new InvalidOperationException(result.Message);
            }
        }

        /// <summary>
        /// Internal validation that returns a response instead of throwing
        /// </summary>
        private async Task<BaseResponse> ValidateTaskCreationInternalAsync(DownloadTaskAddInputModel model)
        {
            // Common validation logic
            var commonValidation = await ValidateCommonRequirementsAsync(model);
            if (!commonValidation.IsSuccess())
            {
                return commonValidation;
            }

            // Platform-specific validation
            return await ValidateSpecificRequirementsAsync(model);
        }

        /// <summary>
        /// Common validation logic that applies to most download tasks
        /// Override this method to customize common validation behavior
        /// </summary>
        protected virtual async Task<BaseResponse> ValidateCommonRequirementsAsync(DownloadTaskAddInputModel model)
        {
            // Validate basic model structure
            if (model == null)
            {
                return BaseResponseBuilder.BuildBadRequest("Model cannot be null");
            }

            // Validate download path
            if (string.IsNullOrWhiteSpace(model.DownloadPath))
            {
                return BaseResponseBuilder.BuildBadRequest("Download path is required");
            }

            // Validate interval if specified
            if (model.Interval.HasValue && model.Interval.Value < 0)
            {
                return BaseResponseBuilder.BuildBadRequest("Interval cannot be negative");
            }

            // Validate page range if specified
            if (model.StartPage.HasValue && model.EndPage.HasValue && model.StartPage.Value > model.EndPage.Value)
            {
                return BaseResponseBuilder.BuildBadRequest("Start page cannot be greater than end page");
            }

            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Platform-specific validation logic
        /// Override this method to implement platform-specific validation
        /// </summary>
        protected virtual async Task<BaseResponse> ValidateSpecificRequirementsAsync(DownloadTaskAddInputModel model)
        {
            // Default implementation - no specific requirements
            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Helper method to validate that keys are required and present
        /// </summary>
        protected virtual BaseResponse ValidateKeysRequired(DownloadTaskAddInputModel model)
        {
            if (model.Keys?.Any() != true || model.Keys.Any(string.IsNullOrWhiteSpace))
            {
                return BaseResponseBuilder.BuildBadRequest("Keys are required but missing or empty");
            }

            return BaseResponseBuilder.Ok;
        }

        /// <summary>
        /// Helper method to validate that no keys are required (keys should be empty or null)
        /// </summary>
        protected virtual BaseResponse ValidateNoKeysRequired(DownloadTaskAddInputModel model)
        {
            // For tasks that don't require keys, having keys is still allowed but not required
            return BaseResponseBuilder.Ok;
        }

        public Task<DownloaderOptions> GetOptionsAsync()
        {
            var options = optionsManager.Value;
            var downloaderOptions = new DownloaderOptions
            {
                Cookie = options.Cookie,
                MaxConcurrency = options.MaxConcurrency,
                RequestInterval = options.RequestInterval,
                DefaultPath = options.DefaultPath,
                EffectiveDefaultPath = DownloadDirectoryResolver.Resolve(null, options.DefaultPath,
                    globalOptions.Value.DefaultDownloadPath, ThirdPartyId),
                NamingConvention = options.NamingConvention,
                SkipExisting = options.SkipExisting,
                MaxRetries = options.MaxRetries,
                RequestTimeout = options.RequestTimeout
            };
            return Task.FromResult(downloaderOptions);
        }

        public async Task PutOptionsAsync(DownloaderOptions options)
        {
            if (!string.IsNullOrWhiteSpace(options.DefaultPath))
                storagePolicy.EnsurePathAllowed(options.DefaultPath);
            await optionsManager.SaveAsync(x =>
            {
                x.Cookie = options.Cookie;
                x.MaxConcurrency = options.MaxConcurrency;
                x.RequestInterval = options.RequestInterval;
                x.DefaultPath = options.DefaultPath;
                x.NamingConvention = options.NamingConvention;
                x.SkipExisting = options.SkipExisting;
                x.MaxRetries = options.MaxRetries;
                x.RequestTimeout = options.RequestTimeout;
            });
        }

        public async Task<BaseResponse> ValidateOptionsAsync()
        {
            // Used to `throw new InvalidOperationException(...)` here, which
            // turned expected user-config failures (cookie expired, missing
            // download path, ...) into Sentry-recorded 500s. Returning the
            // BaseResponse instead lets the caller surface a localised 400
            // to the user without polluting the error dashboard.
            return await ValidateAsync();
        }

        private async Task<BaseResponse> ValidateAsync()
        {
            var options = await GetOptionsAsync();

            // Validate cookie if provided and validation URL exists
            if (!string.IsNullOrWhiteSpace(options.Cookie) && !IsCookieRecentlyValidated(options.Cookie))
            {
                var isCookieValid = await ValidateCookieAsync(options.Cookie);
                if (!isCookieValid)
                {
                    return BaseResponseBuilder.BuildBadRequest(localizer.InvalidCookie());
                }

                RememberValidCookie(options.Cookie);
            }

            // // Check if download path is set
            // if (string.IsNullOrWhiteSpace(options.DefaultPath))
            // {
            //     return BaseResponseBuilder.BuildBadRequest(localizer.DownloadPathNotSet());
            // }

            // Perform additional validation
            var additionalValidation = await ValidateAdditional(options);
            return additionalValidation;
        }

        private bool IsCookieRecentlyValidated(string cookie)
        {
            lock (_cookieValidationLock)
            {
                if (_lastValidCookie != cookie)
                {
                    return false;
                }

                var age = DateTime.Now - _lastValidCookieAt;

                // A stamp from the future means the clock moved backwards; re-check rather than
                // trusting it until the clock catches up.
                return age >= TimeSpan.Zero && age < CookieValidityWindow;
            }
        }

        private void RememberValidCookie(string cookie)
        {
            lock (_cookieValidationLock)
            {
                _lastValidCookie = cookie;
                _lastValidCookieAt = DateTime.Now;
            }
        }
    }
}
