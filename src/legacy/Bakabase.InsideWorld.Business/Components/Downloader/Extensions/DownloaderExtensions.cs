using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.ExHentai;
using Bakabase.InsideWorld.Business.Components.Downloader.Models.Db;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using System;
using System.Linq;
using System.Text.Json;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bootstrap.Components.DependencyInjection;
using Bootstrap.Components.Orm;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Modules.Downloader.Cloud;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Extensions
{
    public static class DownloaderExtensions
    {
        public static bool IsOccupyingDownloadTaskSource(this IDownloader downloader) =>
            downloader.Status is DownloaderStatus.Downloading or DownloaderStatus.Starting
                or DownloaderStatus.Stopping;

        public static IServiceCollection AddDownloaders(this IServiceCollection services)
        {
            foreach (var downloaderDefinition in DownloaderInternals.Definitions)
            {
                services.AddScoped(downloaderDefinition.DownloaderType);
                services.AddSingleton(downloaderDefinition.HelperType);
            }

            services.RegisterAllRegisteredTypeAs<IDownloader>();
            services.RegisterAllRegisteredTypeAs<IDownloaderHelper>();

            services.AddScoped<DownloadTaskService>();
            services.AddScoped<FullMemoryCacheResourceService<BakabaseDbContext, DownloadRecordDbModel, int>>();
            services.AddScoped<DownloadRecordService>();
            services.AddScoped<DownloadResultService>();
            services.AddSingleton<DownloaderManager>();
            services.AddSingleton<ITransientTorrentVerdictCache>(sp => sp.GetRequiredService<DownloaderManager>());
            services.AddTransient<IDownloaderLocalizer, DownloaderLocalizer>();
            services.AddSingleton<IDownloaderFactory, DownloaderFactory>();
            services.AddSingleton<DownloadTargetResolver>();
            services.AddSingleton<DownloadTaskPrecheckRunner>();
            services.AddSingleton<DownloadQueuePump>();
            services.AddSingleton<DownloadStorageAdmission>();
            services.AddHostedService<DownloaderQueueDaemon>();

            return services;
        }

        /// <summary>
        /// Called only by a package's runtime adapter during composition. The definition
        /// belongs to this service provider, never to a process-wide task registry.
        /// </summary>
        public static void AddPluginDownloader<TDownloader, THelper, TField>(
            this IServiceCollection services, string pluginId, ThirdPartyId site, Enum taskType, string convention)
            where TDownloader : class, IDownloader
            where THelper : class, IDownloaderHelper
            where TField : struct, Enum
        {
            var definition = new DownloaderDefinition
            {
                ThirdPartyId = site,
                TaskType = Convert.ToInt32(taskType),
                EnumTaskType = taskType,
                Name = taskType.ToString(),
                DownloaderType = typeof(TDownloader),
                HelperType = typeof(THelper),
                DefaultConvention = convention,
                NamingFields = Enum.GetValues<TField>().Select(value => new DownloaderDefinition.Field
                {
                    Key = value.ToString(), Name = value.ToString(), EnumValue = value
                }).ToList()
            };
            services.AddSingleton(new PluginDownloaderRegistration(pluginId, definition));
            services.TryAddScoped<TDownloader>();
            services.TryAddSingleton<THelper>();
        }

        public static DownloadTask? ToDomainModel(this DownloadTaskDbModel? task, DownloaderManager downloaderManager)
        {
            if (task == null)
            {
                return null;
            }

            var downloader = downloaderManager[task.Id];

            DownloadTaskStatus status;
            if (downloader == null)
            {
                status = task.Status switch
                {
                    // Asked rather than scanned: reading the whole downloader map here allocated a
                    // copy of it per task, so projecting a list of a thousand tasks copied it a
                    // thousand times — on every pushed progress tick.
                    DownloadTaskDbModelStatus.InProgress => downloaderManager.IsSourceOccupied(task.ThirdPartyId, task.Id, task.Options, task.DownloadPath)
                        ? DownloadTaskStatus.InQueue
                        : DownloadTaskStatus.Idle,
                    DownloadTaskDbModelStatus.Disabled => DownloadTaskStatus.Disabled,
                    DownloadTaskDbModelStatus.Complete => DownloadTaskStatus.Complete,
                    DownloadTaskDbModelStatus.Failed => DownloadTaskStatus.Failed,
                    _ => throw new ArgumentOutOfRangeException()
                };
            }
            else
            {
                if (task.Status == DownloadTaskDbModelStatus.Disabled)
                {
                    status = DownloadTaskStatus.Disabled;
                }
                else
                {
                    status = downloader.Status switch
                    {
                        DownloaderStatus.JustCreated =>
                            downloaderManager.IsSourceOccupied(task.ThirdPartyId, task.Id, task.Options, task.DownloadPath)
                                ? DownloadTaskStatus.InQueue
                                : DownloadTaskStatus.Idle,
                        DownloaderStatus.Starting => DownloadTaskStatus.Starting,
                        DownloaderStatus.Downloading => DownloadTaskStatus.Downloading,
                        DownloaderStatus.Complete => DownloadTaskStatus.Complete,
                        DownloaderStatus.Failed => DownloadTaskStatus.Failed,
                        DownloaderStatus.Stopping => DownloadTaskStatus.Stopping,
                        DownloaderStatus.Stopped => DownloadTaskStatus.Disabled,
                        _ => throw new ArgumentOutOfRangeException()
                    };
                    // Same as JustCreated. Defer is a voluntary requeue (torrent-priority), so it must
                    // stay eligible just like AppendToTheQueue instead of looking Disabled.
                    if (downloader is
                        {
                            Status: DownloaderStatus.Stopped,
                            StoppedBy: DownloaderStopBy.AppendToTheQueue or DownloaderStopBy.Defer
                        })
                    {
                        status = downloaderManager.IsSourceOccupied(task.ThirdPartyId, task.Id, task.Options, task.DownloadPath)
                            ? DownloadTaskStatus.InQueue
                            : DownloadTaskStatus.Idle;
                    }
                }
            }

            var actions = DownloaderUtils.AvailableActions[status].ToHashSet();
            DateTime? nextStartDt = null;

            switch (status)
            {
                case DownloadTaskStatus.Idle:
                case DownloadTaskStatus.Complete:
                {
                    if (task.Interval.HasValue)
                    {
                        nextStartDt = task.DownloadStatusUpdateDt.AddSeconds(task.Interval.Value);
                    }

                    break;
                }
                case DownloadTaskStatus.Failed:
                {
                    // Retrying the same failed checkpoint can fetch the same bytes indefinitely.
                    // Keep explicit restart available while either copy of the current failure requires review.
                    static bool RequiresReview(string? message) => LocalStorageFailures.PersistedCode(message) != null ||
                                                                  CloudDownloadIntegrityFailures.RequiresManualRetry(message);
                    if (downloader?.FailureTimes > 0 && task.AutoRetry &&
                        !RequiresReview(downloader.Message) && !RequiresReview(task.Message))
                    {
                        if (!DownloaderUtils.IntervalsOnContinuousFailures.TryGetValue(downloader.FailureTimes,
                                out var ts))
                        {
                            ts = DownloaderUtils.IntervalsOnContinuousFailures.Values.Max();
                        }

                        nextStartDt = task.DownloadStatusUpdateDt.Add(ts);
                    }

                    break;
                }
                case DownloadTaskStatus.InQueue:
                case DownloadTaskStatus.Starting:
                case DownloadTaskStatus.Downloading:
                case DownloadTaskStatus.Disabled:
                case DownloadTaskStatus.Stopping:
                    break;
                default:
                    throw new ArgumentOutOfRangeException();
            }

            if (actions.Contains(DownloadTaskAction.Restart) || actions.Contains(DownloadTaskAction.StartManually))
            {
                if (status != DownloadTaskStatus.Disabled)
                {
                    if (nextStartDt.HasValue && DateTime.Now > nextStartDt.Value)
                    {
                        actions.Add(DownloadTaskAction.StartAutomatically);
                    }
                }
            }

            var storageBlock = status is DownloadTaskStatus.Idle or DownloadTaskStatus.InQueue or DownloadTaskStatus.Failed
                ? downloaderManager.StorageBlockReason(task.DownloadPath) : null;
            if (storageBlock != null)
            {
                if (task.Status == DownloadTaskDbModelStatus.InProgress &&
                    status is DownloadTaskStatus.Idle or DownloadTaskStatus.InQueue)
                    status = DownloadTaskStatus.InQueue;
                actions.Remove(DownloadTaskAction.StartAutomatically);
                nextStartDt = null;
            }
            var accessRestriction = task.Status == DownloadTaskDbModelStatus.InProgress &&
                                    status is DownloadTaskStatus.Idle or DownloadTaskStatus.InQueue
                ? downloaderManager.AccessRestriction(task.ThirdPartyId)
                : null;
            if (accessRestriction != null)
            {
                status = DownloadTaskStatus.InQueue;
                actions.Remove(DownloadTaskAction.StartAutomatically);
                nextStartDt = accessRestriction.RetryAt.LocalDateTime;
            }
            if (!downloaderManager.IsDownloaderAvailable(task.ThirdPartyId, task.Type))
            {
                // Historical tasks are still visible, stoppable and removable while their
                // plugin is disabled, but neither a button nor a timer can start one.
                actions.Remove(DownloadTaskAction.StartManually);
                actions.Remove(DownloadTaskAction.StartAutomatically);
                actions.Remove(DownloadTaskAction.Restart);
                nextStartDt = null;
            }
            var transfer = status == DownloadTaskStatus.Downloading ? downloader?.TransferProgress : null;
            var dto = new DownloadTask
            {
                Id = task.Id,
                DownloadStatusUpdateDt = task.DownloadStatusUpdateDt,
                StartPage = task.StartPage,
                EndPage = task.EndPage,
                Interval = task.Interval,
                Key = task.Key,
                Message = task.Message,
                Name = task.Name,
                Checkpoint = task.Checkpoint,
                Progress = task.Progress,
                TransferredBytes = transfer?.CompletedBytes,
                TotalBytes = transfer?.TotalBytes,
                TransferUpdatedAt = transfer?.ObservedAt,
                EstimatedRemainingSeconds = status == DownloadTaskStatus.Downloading
                    ? downloader?.EstimatedRemainingSeconds
                    : null,
                DownloadSpeedBytesPerSecond = status == DownloadTaskStatus.Downloading
                    ? downloader?.DownloadSpeedBytesPerSecond
                    : null,
                ThirdPartyId = task.ThirdPartyId,
                Type = task.Type,
                Status = status,
                DownloadPath = task.DownloadPath,
                Current = storageBlock ?? downloader?.Current,
                AccessRestriction = accessRestriction == null ? null : new(accessRestriction.RetryAt, "rateLimited"),
                FileVerification = downloaderManager.GetFileVerification(task.Id),
                FailureTimes = downloader?.FailureTimes ?? 0,
                NextStartDt = nextStartDt,
                AvailableActions = actions,
                AutoRetry = task.AutoRetry,
                CreatedAt = task.CreatedAt,
                CompletedAt = CompletionTimeUtc(task.CompletedAt),
                Options = task.Options,
                Metadata = BuildMetadata(task)
            };

            return dto;
        }

        /// <summary>
        /// Turns the source-shaped options blob into the handful of facts the task list can render.
        /// Only ExHentai has any today; other sources get null and the row shows nothing extra.
        /// Deliberately tolerant — options written by an older build, or by hand, must degrade to
        /// "nothing to show" rather than break the list.
        /// </summary>
        private static DownloadTaskMetadata? BuildMetadata(DownloadTaskDbModel task)
        {
            if (task.ThirdPartyId != ThirdPartyId.ExHentai || string.IsNullOrEmpty(task.Options))
            {
                return null;
            }

            ExHentaiTaskOptions options;
            try
            {
                options = JsonSerializer.Deserialize<ExHentaiTaskOptions>(task.Options, JsonSerializerOptions.Web)
                          ?? new ExHentaiTaskOptions();
            }
            catch (JsonException)
            {
                return null;
            }

            var metadata = new DownloadTaskMetadata
            {
                PreferTorrent = options.UsesTorrent,
                TorrentFoundAt = options.TorrentFoundAt,
                NoTorrentCheckedAt = options.NoTorrentCheckedAt
            };

            return metadata.IsEmpty ? null : metadata;
        }

        public static DownloadTaskDbModel? ToDbModel(this DownloadTask? task)
        {
            if (task == null)
            {
                return null;
            }

            return new DownloadTaskDbModel
            {
                Id = task.Id,
                Key = task.Key,
                Name = task.Name,
                ThirdPartyId = task.ThirdPartyId,
                Type = task.Type,
                Progress = task.Progress,
                DownloadStatusUpdateDt = task.DownloadStatusUpdateDt,
                Interval = task.Interval,
                StartPage = task.StartPage,
                EndPage = task.EndPage,
                Message = task.Message,
                Checkpoint = task.Checkpoint,
                Status = task.Status.ToDomainModel(),
                AutoRetry = task.AutoRetry,
                DownloadPath = task.DownloadPath,
                CreatedAt = task.CreatedAt,
                CompletedAt = CompletionTimeUtc(task.CompletedAt),
                Options = task.Options
            };
        }

        // SQLite reads DateTime TEXT values with Unspecified Kind. This column is always UTC,
        // so restore its zone before JSON serialization instead of using the browser's timezone.
        private static DateTime? CompletionTimeUtc(DateTime? value) => value is { } date
            ? date.Kind == DateTimeKind.Local ? date.ToUniversalTime() : DateTime.SpecifyKind(date, DateTimeKind.Utc)
            : null;

        public static DownloadTaskDbModelStatus ToDomainModel(this DownloadTaskStatus status) {
          return status switch {
            DownloadTaskStatus.Disabled => DownloadTaskDbModelStatus.Disabled,
            DownloadTaskStatus.Complete => DownloadTaskDbModelStatus.Complete,
            DownloadTaskStatus.Failed => DownloadTaskDbModelStatus.Failed,
            DownloadTaskStatus.Idle => DownloadTaskDbModelStatus.InProgress,
            DownloadTaskStatus.InQueue => DownloadTaskDbModelStatus.InProgress,
            DownloadTaskStatus.Starting => DownloadTaskDbModelStatus.InProgress,
            DownloadTaskStatus.Downloading => DownloadTaskDbModelStatus.InProgress,
            DownloadTaskStatus.Stopping => DownloadTaskDbModelStatus.InProgress,
            _ => throw new ArgumentOutOfRangeException(nameof(status), status, null)
          };
        }
    }
}
