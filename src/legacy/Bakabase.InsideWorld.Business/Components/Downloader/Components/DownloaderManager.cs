using System;
using Bakabase.Abstractions.Components.FileSystem;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.Tasks;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Components;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models;
using Bakabase.InsideWorld.Business.Components.Downloader.Abstractions.Models.Constants;
using Bakabase.InsideWorld.Business.Components.Downloader.Extensions;
using Bakabase.InsideWorld.Business.Components.Downloader.Models.Db;
using Bakabase.InsideWorld.Business.Components.Downloader.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using JetBrains.Annotations;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Logging;
using Microsoft.EntityFrameworkCore;
using Bakabase.Modules.ThirdParty.Abstractions.Http;

namespace Bakabase.InsideWorld.Business.Components.Downloader.Components
{
    public sealed class DownloaderManager : ITransientTorrentVerdictCache
    {
        private readonly IServiceProvider _serviceProvider;
        private readonly ConcurrentDictionary<int, IDownloader> _downloaders = new();
        private readonly ConcurrentDictionary<int, SemaphoreSlim> _taskActionLocks = new();
        private readonly ConcurrentDictionary<int, DownloadFileVerification> _fileVerifications = new();
        private readonly ConcurrentDictionary<ThirdPartyId, SemaphoreSlim> _sourceStartLocks = new();
        // Keep the partition selected at admission even if the account's default later changes.
        private readonly ConcurrentDictionary<int, DownloadTaskConcurrencyLimits> _taskConcurrencyLimits = new();
        private readonly ConcurrentDictionary<int, string> _taskDownloadPaths = new();
        // The gate has the downloader's lifetime, so deleted tasks do not leave lock entries behind.
        private readonly ConditionalWeakTable<IDownloader, SemaphoreSlim> _taskDataLocks = new();
        private readonly ConcurrentDictionary<int, TaskCompletionSource> _downloadBTaskCompletionSources = new();

        /// <summary>
        /// In-memory verdicts for ExHentai torrent-priority: task ids known (during the current run)
        /// to have no torrent. Used by the scheduler to deprioritize them and by the downloader to
        /// stop deferring them. Transient by design — it is rebuilt by re-probing after a restart.
        /// </summary>
        private readonly ConcurrentDictionary<int, byte> _noTorrentTaskIds = new();
        private readonly IStringLocalizer<SharedResource> _localizer;
        private readonly IDownloaderFactory _downloaderFactory;
        private readonly BTaskManager _bTaskManager;

        private readonly ILogger<DownloaderManager> _logger;

        internal bool IsDownloaderAvailable(ThirdPartyId site, int taskType) =>
            _downloaderFactory.IsAvailable(site, taskType);

        internal ThirdPartyAccessRestriction? AccessRestriction(ThirdPartyId source) =>
            _accessRestrictions?.Get(source);

        private readonly ThirdPartyAccessRestrictions? _accessRestrictions;

        public string? StorageBlockReason(string path) =>
            _serviceProvider.GetService<DownloadStorageAdmission>()?.BlockReason(path);

        /// <summary>
        /// A snapshot of the live downloaders.
        /// </summary>
        /// <remarks>
        /// Allocates a copy per call, and callers reach for it once per task while projecting a task
        /// list — which made building the list quadratic in the number of tasks. Prefer
        /// <see cref="IsSourceOccupied"/> when all that is needed is whether a source is busy, and
        /// call this once and reuse it when a snapshot is genuinely required.
        /// </remarks>
        public IDictionary<int, IDownloader> Downloaders => new Dictionary<int, IDownloader>(_downloaders);

        /// <summary>
        /// Whether the source or this task's account/partition has no remaining capacity.
        /// This is a projection only; admission is rechecked atomically when starting.
        /// </summary>
        public bool IsSourceOccupied(ThirdPartyId thirdPartyId, int? exceptTaskId = null, string? options = null,
            string? downloadPath = null)
        {
            var limits = GetConcurrencyLimits(thirdPartyId, exceptTaskId ?? 0, options);
            var targetPath = NormalizeDownloadPath(downloadPath);
            var sourceCount = 0;
            var partitionCount = 0;
            foreach (var (taskId, downloader) in _downloaders)
            {
                if (taskId != exceptTaskId && downloader.ThirdPartyId == thirdPartyId &&
                    downloader.IsOccupyingDownloadTaskSource())
                {
                    if (OverlapsDownloadPath(taskId, targetPath)) return true;
                    sourceCount++;
                    if (OccupiesPartition(taskId, limits.PartitionKey)) partitionCount++;
                    if (sourceCount >= limits.SourceLimit ||
                        limits.PartitionKey != null && partitionCount >= limits.PartitionLimit)
                        return true;
                }
            }

            return false;
        }

        private DownloadTaskConcurrencyLimits GetConcurrencyLimits(ThirdPartyId source, int taskId, string? options)
        {
            using var scope = _serviceProvider.CreateScope();
            var policy = scope.ServiceProvider.GetServices<IDownloadTaskConcurrencyPolicy>()
                .FirstOrDefault(p => p.ThirdPartyId == source);
            var limits = policy?.GetLimits(taskId, options) ?? new DownloadTaskConcurrencyLimits();
            return limits with {SourceLimit = Math.Max(1, limits.SourceLimit), PartitionLimit = Math.Max(1, limits.PartitionLimit)};
        }

        private bool OccupiesPartition(int taskId, string? partitionKey) => partitionKey != null &&
            (!_taskConcurrencyLimits.TryGetValue(taskId, out var limits) || limits.PartitionKey == null ||
             limits.PartitionKey == partitionKey);

        private static string? NormalizeDownloadPath(string? path)
        {
            if (string.IsNullOrWhiteSpace(path)) return null;
            try { return Path.TrimEndingDirectorySeparator(Path.GetFullPath(path)); }
            catch (Exception error) when (error is ArgumentException or NotSupportedException) { return null; }
        }

        private bool OverlapsDownloadPath(int taskId, string? path)
        {
            if (path == null || !_taskDownloadPaths.TryGetValue(taskId, out var activePath)) return false;
            var comparison = OperatingSystem.IsWindows() || OperatingSystem.IsMacOS()
                ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
            static string WithSeparator(string value) => Path.EndsInDirectorySeparator(value)
                ? value : value + Path.DirectorySeparatorChar;
            return path.Equals(activePath, comparison) || path.StartsWith(WithSeparator(activePath), comparison) ||
                   activePath.StartsWith(WithSeparator(path), comparison);
        }

        public DownloaderManager(IServiceProvider serviceProvider, IStringLocalizer<SharedResource> localizer,
            ILogger<DownloaderManager> logger,
            IDownloaderFactory downloaderFactory, BTaskManager bTaskManager)
        {
            _serviceProvider = serviceProvider;
            _accessRestrictions = serviceProvider.GetService<ThirdPartyAccessRestrictions>();
            _localizer = localizer;
            _logger = logger;
            _downloaderFactory = downloaderFactory;
            _bTaskManager = bTaskManager;

        }

        /// <summary>
        /// Fans a status change out to everything that cares. Each concern is isolated: these used to
        /// be multicast event handlers, where the first one to throw — a service that could not be
        /// resolved during shutdown, a task row deleted mid-download — aborted the rest of the chain.
        /// One of those later handlers is the *only* thing that advances the download queue, so a
        /// single swallowed exception left every remaining task of that source stuck forever.
        /// Releasing the BTask comes first: it must happen even if persisting the change fails.
        /// </summary>
        private async Task HandleStatusChanged(int taskId, IDownloader downloader)
        {
            var status = downloader.Status;

            if (status is DownloaderStatus.Complete or DownloaderStatus.Failed or DownloaderStatus.Stopped)
            {
                Guard(() => CompleteBTask(taskId), "release the background task");
            }

            // Drop the torrent-priority verdict once the task truly ends (success / failure /
            // manual stop) so a later restart re-probes it. A Defer / AppendToTheQueue stop is a
            // requeue, not an end, so the verdict must survive it — otherwise we would re-defer
            // forever.
            if (status is DownloaderStatus.Complete or DownloaderStatus.Failed ||
                (status == DownloaderStatus.Stopped && downloader.StoppedBy == DownloaderStopBy.ManuallyStop))
            {
                Guard(() => ClearNoTorrent(taskId), "clear the torrent verdict");
            }

            await GuardAsync(
                () => WithScopedService<DownloadTaskService>(s => s.OnStatusChanged(taskId, downloader, null)),
                "persist the status change");
        }

        private Task HandleNameAcquired(int taskId, string name) => GuardAsync(
            () => WithScopedService<DownloadTaskService>(s => s.OnNameAcquired(taskId, name)),
            "persist the acquired name");

        private async Task HandleProgress(int taskId, IDownloader downloader, decimal progress)
        {
            await WithTaskDataLock(downloader, async () =>
            {
                await GuardAsync(() => WithScopedService<DownloadTaskService>(s => s.OnProgress(taskId, progress)),
                    "persist progress");
                await GuardAsync(() => UpdateBTaskProgress(taskId, progress), "update background task progress");
            });
        }

        private Task HandleFileDownloaded(int taskId, IDownloader downloader, string path, long size) => WithTaskDataLock(downloader,
            () => GuardAsync(
                () => WithScopedService<DownloadTaskService>(s => s.RecordDownloadedFile(taskId, path, size)),
                "record a downloaded file"));

        private Task HandleDownloadSpeedChanged(int taskId, IDownloader downloader) => WithTaskDataLock(downloader,
            () => GuardAsync(
                () => WithScopedService<DownloadTaskService>(s => s.OnDownloadSpeedChanged(taskId)),
                "push download speed"));

        private async Task HandleCurrentChanged(int taskId, IDownloader downloader)
        {
            await WithTaskDataLock(downloader, async () =>
            {
                await GuardAsync(() => WithScopedService<DownloadTaskService>(s => s.OnCurrentChanged(taskId)),
                    "push the current step");
                await GuardAsync(() => UpdateBTaskProcess(taskId), "update background task process");
            });
        }

        private async Task WithTaskDataLock(IDownloader downloader, Func<Task> action)
        {
            var gate = _taskDataLocks.GetValue(downloader, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync();
            try
            {
                await action();
            }
            finally
            {
                gate.Release();
            }
        }

        private Task HandleCheckpointReached(int taskId, string checkpoint) => GuardAsync(
            () => WithScopedService<DownloadTaskService>(s => s.OnCheckpointReached(taskId, checkpoint)),
            "persist the checkpoint");

        /// <summary>
        /// Runs <paramref name="use"/> against a freshly scoped service, disposing the scope
        /// afterwards.
        /// </summary>
        /// <remarks>
        /// These handlers used to create a scope per event and never dispose it. Progress fires once
        /// per downloaded file, so a single gallery leaked hundreds of scopes — and with them their
        /// DbContexts and connections — for the lifetime of the process.
        /// </remarks>
        private async Task WithScopedService<T>(Func<T, Task> use) where T : notnull
        {
            await using var scope = _serviceProvider.CreateAsyncScope();
            await use(scope.ServiceProvider.GetRequiredService<T>());
        }

        private void Guard(Action action, string what)
        {
            try
            {
                action();
            }
            catch (Exception e)
            {
                _logger.LogError(e, "Failed to {What} while handling a downloader event", what);
            }
        }

        private async Task GuardAsync(Func<Task> action, string what)
        {
            try
            {
                await action();
            }
            catch (Exception e)
            {
                _logger.LogError(e, "Failed to {What} while handling a downloader event", what);
            }
        }

        public IDownloader? this[int taskId] => _downloaders.GetValueOrDefault(taskId);

        /// <summary>Record that a task has been probed and has no torrent (ExHentai torrent-priority).</summary>
        public void MarkNoTorrent(int taskId) => _noTorrentTaskIds[taskId] = 0;

        /// <summary>
        /// Records the no-torrent verdict in memory and on the task itself, so it outlives both the
        /// current run and a restart. Best-effort: failing to persist must not break the download.
        /// </summary>
        public async Task MarkNoTorrentAsync(int taskId)
        {
            MarkNoTorrent(taskId);

            try
            {
                await using var scope = _serviceProvider.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<DownloadTaskService>();
                await service.RecordNoTorrentVerdict(taskId, DateTime.Now);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "Failed to persist the no-torrent verdict for task {TaskId}", taskId);
            }
        }

        /// <summary>
        /// Records that a torrent was found for this task. Best-effort, like its negative counterpart:
        /// this is what the task list reads to say whether a gallery has a torrent at all, but failing
        /// to write it must never break the download that just succeeded.
        /// </summary>
        public async Task MarkTorrentFoundAsync(int taskId)
        {
            ClearNoTorrent(taskId);

            try
            {
                await using var scope = _serviceProvider.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<DownloadTaskService>();
                await service.RecordTorrentFoundVerdict(taskId, DateTime.Now);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "Failed to persist the torrent-found verdict for task {TaskId}", taskId);
            }
        }

        /// <summary>
        /// Records that this task's torrent is now on disk, so a later run can skip it without asking
        /// the network or the filesystem. Best-effort: losing the stamp costs one redundant lifecycle
        /// next time, which is exactly the situation before it existed.
        /// </summary>
        public async Task MarkTorrentDownloadedAsync(int taskId)
        {
            try
            {
                await using var scope = _serviceProvider.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<DownloadTaskService>();
                await service.RecordTorrentDownloadedVerdict(taskId, DateTime.Now);
            }
            catch (Exception e)
            {
                _logger.LogError(e, "Failed to persist the torrent-downloaded stamp for task {TaskId}", taskId);
            }
        }

        /// <summary>Whether a task is already known (this run) to have no torrent.</summary>
        public bool IsKnownNoTorrent(int taskId) => _noTorrentTaskIds.ContainsKey(taskId);

        /// <summary>Forget a task's no-torrent verdict so it is re-probed next time it runs.</summary>
        public void ClearNoTorrent(int taskId) => _noTorrentTaskIds.TryRemove(taskId, out _);

        /// <summary>
        /// Drops the downloader kept for a task that is not running.
        /// </summary>
        /// <remarks>
        /// Needed because a task's displayed status is read off its downloader whenever one exists,
        /// and only falls back to the stored status when none does. So a task completed without ever
        /// being started — the pre-check path — would keep showing whatever its previous run left
        /// behind. Refuses while the downloader still holds its source's slot, where dropping it
        /// would lose the queue's only record that the source is busy.
        /// </remarks>
        public void Forget(int taskId)
        {
            if (_downloaders.TryGetValue(taskId, out var downloader) && !downloader.IsOccupyingDownloadTaskSource())
            {
                _downloaders.TryRemove(taskId, out _);
                _taskConcurrencyLimits.TryRemove(taskId, out _);
                _taskDownloadPaths.TryRemove(taskId, out _);
            }
        }

        public async Task Stop(int taskId, DownloaderStopBy stopBy)
        {
            var downloader = this[taskId];
            if (downloader is { Status: DownloaderStatus.Downloading })
            {
                _logger.LogInformation($"[TaskId:{taskId}]Trying to stop...");
                await downloader.Stop(stopBy);
                _logger.LogInformation($"[TaskId:{taskId}]Downloader has been stopped.");
            }
        }

        public async Task StopAndWait(int taskId, DownloaderStopBy stopBy)
        {
            if (_downloaders.TryGetValue(taskId, out var downloader))
            {
                await downloader.StopAndWait(stopBy);
            }
        }

        internal IReadOnlyCollection<int> GetFileVerificationIds() => _fileVerifications.Keys.ToArray();

        internal DownloadFileVerification? GetFileVerification(int taskId) => _fileVerifications.GetValueOrDefault(taskId);

        // Begin, update and clear under the same task action lock. No other confirmation for
        // this task can install a new activity before the first writer clears its own.
        internal Task SetFileVerificationAsync(int taskId, DownloadFileVerification? verification)
        {
            if (verification == null) _fileVerifications.TryRemove(taskId, out _);
            else _fileVerifications[taskId] = verification;
            return GuardAsync(() => WithScopedService<DownloadTaskService>(s => s.OnCurrentChanged(taskId)),
                "publish existing file verification");
        }

        /// <summary>Serializes explicit per-task actions across scoped task services.</summary>
        public async Task<T> WithTaskActionLock<T>(int taskId, Func<Task<T>> action)
        {
            var gate = _taskActionLocks.GetOrAdd(taskId, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync();
            try { return await action(); }
            finally { gate.Release(); }
        }

        private async Task<BaseResponse> _tryStart(DownloadTask task, bool stopConflicts, bool startAutomatically,
            Func<Task>? validateUnderOwnerLease = null, string? preparedRetryOperationId = null, bool handoffPreparedPayloadOnly = false)
        {
            await using var scope = _serviceProvider.CreateAsyncScope();
            IAsyncDisposable lease;
            try { lease = await DownloadTaskStartGuards.AcquireAsync(scope.ServiceProvider, task.Id); }
            catch (InvalidOperationException error)
            {
                if (validateUnderOwnerLease != null) throw;
                return BaseResponseBuilder.Build(ResponseCode.Conflict, error.Message);
            }
            await using (lease)
            {
                if (validateUnderOwnerLease != null) await validateUnderOwnerLease();
                try
                {
                    return await TryStartOwnedTask(task, stopConflicts, startAutomatically, preparedRetryOperationId, handoffPreparedPayloadOnly);
                }
                catch (ThirdPartyAccessRestrictedException)
                {
                    // A conditional start binds an owner-specific permission to this attempt only.
                    if (validateUnderOwnerLease != null)
                        throw new InvalidOperationException("DOWNLOAD_START_SOURCE_BUSY");
                    if (!startAutomatically)
                    {
                        // StartCore already enabled stopped/failed tasks. An explicit restart of a
                        // completed task must also remain queued after the caller receives success.
                        await scope.ServiceProvider.GetRequiredService<BakabaseDbContext>().DownloadTasks
                            .Where(t => t.Id == task.Id && t.Status == DownloadTaskDbModelStatus.Complete)
                            .ExecuteUpdateAsync(s => s.SetProperty(t => t.Status, DownloadTaskDbModelStatus.InProgress));
                        Forget(task.Id);
                    }
                    return BaseResponseBuilder.Ok;
                }
            }
        }

        private async Task<BaseResponse> TryStartOwnedTask(DownloadTask task, bool stopConflicts, bool startAutomatically,
            string? preparedRetryOperationId, bool handoffPreparedPayloadOnly)
        {
            // Starting an already active task is idempotent, including after its capacity was lowered.
            if (this[task.Id]?.Status is DownloaderStatus.Downloading or DownloaderStatus.Starting)
                return BaseResponseBuilder.Ok;

            // A scheduler may have prepared this DTO before an explicit task action changed
            // its options. The per-task action gate makes this fresh snapshot authoritative.
            await using (var scope = _serviceProvider.CreateAsyncScope())
            {
                var current = await scope.ServiceProvider.GetRequiredService<BakabaseDbContext>()
                    .DownloadTasks.AsNoTracking().SingleOrDefaultAsync(t => t.Id == task.Id);
                if (current != null)
                {
                    task = current.ToDomainModel(this)!;
                    if (startAutomatically && !task.AvailableActions.Contains(DownloadTaskAction.StartAutomatically))
                        return BaseResponseBuilder.Build(ResponseCode.Conflict, "This task is no longer eligible for automatic start.");
                }
            }
            try
            {
                await DownloadTaskStorage.EnsureAllowedAsync(_serviceProvider, task);
                if (startAutomatically && StorageBlockReason(task.DownloadPath) is { } held)
                    return BaseResponseBuilder.Build(ResponseCode.Conflict, held);
                _serviceProvider.GetService<DownloadStorageAdmission>()?
                    .BeforeStart(task.DownloadPath, explicitContinuation: !startAutomatically,
                        verifyWritable: task.Status == DownloadTaskStatus.Failed);
            }
            catch (Exception ex) when (ex is System.IO.IOException or UnauthorizedAccessException)
            {
                return BaseResponseBuilder.BuildBadRequest(ex.Message);
            }
            if (preparedRetryOperationId != null) task.BindPreparedRetry(preparedRetryOperationId, handoffPreparedPayloadOnly);
            // Task/owner locks protect identities and options; this separate source gate protects
            // the shared capacity across concurrent manual and automatic starts. Status callbacks
            // only request a queue pass and never await it, so draining a conflict cannot reenter it.
            var sourceGate = _sourceStartLocks.GetOrAdd(task.ThirdPartyId, _ => new SemaphoreSlim(1, 1));
            await sourceGate.WaitAsync();
            try
            {
                // Serialize the first probe with other starts of this source. A newly reported
                // cooldown must be visible before a second task sends its validation request.
                if (!IsDownloaderAvailable(task.ThirdPartyId, task.Type))
                    return BaseResponseBuilder.Build(ResponseCode.Conflict, "Install or enable the downloader plugin before starting this task.");
                _accessRestrictions?.ThrowIfRestricted(task.ThirdPartyId);
                var helper = _downloaderFactory.GetHelper(task.ThirdPartyId, task.Type);
                var validation = await helper.ValidateOptionsAsync();
                if (!validation.IsSuccess()) return validation;
                if (!IsDownloaderAvailable(task.ThirdPartyId, task.Type))
                    return BaseResponseBuilder.Build(ResponseCode.Conflict, "The downloader plugin was disabled.");
                return await TryStartWithinSourceCapacity(task, stopConflicts);
            }
            finally { sourceGate.Release(); }
        }

        private async Task<BaseResponse> TryStartWithinSourceCapacity(DownloadTask task, bool stopConflicts)
        {
            if (this[task.Id]?.Status is DownloaderStatus.Downloading or DownloaderStatus.Starting)
                return BaseResponseBuilder.Ok;
            if (this[task.Id]?.Status == DownloaderStatus.Stopping)
                return BaseResponseBuilder.Build(ResponseCode.Conflict,
                    $"The downloader of task {task.DisplayName} is {DownloaderStatus.Stopping}.");

            var limits = GetConcurrencyLimits(task.ThirdPartyId, task.Id, task.Options);
            var targetPath = NormalizeDownloadPath(task.DownloadPath);
            var activeDownloaders = _downloaders.Where(a => a.Key != task.Id)
                .Where(a => a.Value.ThirdPartyId == task.ThirdPartyId && a.Value.IsOccupyingDownloadTaskSource())
                .OrderBy(a => a.Key).ToArray();
            var partitionDownloaders = activeDownloaders
                .Where(a => OccupiesPartition(a.Key, limits.PartitionKey)).ToArray();
            var overlappingDownloaders = activeDownloaders.Where(a => OverlapsDownloadPath(a.Key, targetPath)).ToArray();
            var sourceFull = activeDownloaders.Length >= limits.SourceLimit;
            var partitionFull = limits.PartitionKey != null && partitionDownloaders.Length >= limits.PartitionLimit;

            if (sourceFull || partitionFull || overlappingDownloaders.Length > 0)
            {
                if (stopConflicts)
                {
                    // Free only the slots this start needs. Drain them before allowing another
                    // transfer to begin: Stopping still consumes source and account capacity.
                    var victims = overlappingDownloaders.ToList();
                    victims.AddRange(partitionDownloaders.Where(a => victims.All(v => v.Key != a.Key))
                        .Take(partitionFull ? Math.Max(0, partitionDownloaders.Length -
                            victims.Count(a => OccupiesPartition(a.Key, limits.PartitionKey)) - limits.PartitionLimit + 1) : 0));
                    victims.AddRange(activeDownloaders.Where(a => victims.All(v => v.Key != a.Key))
                        .Take(Math.Max(0, activeDownloaders.Length - victims.Count - limits.SourceLimit + 1)));
                    foreach (var (_, dd) in victims)
                        await dd.StopAndWait(DownloaderStopBy.AppendToTheQueue);
                    // A provider that has not drained yet still occupies its slot. Also apply a
                    // configuration decrease that happened while waiting for a stopped transfer.
                    if (IsSourceOccupied(task.ThirdPartyId, task.Id, task.Options, task.DownloadPath))
                        return BaseResponseBuilder.Build(ResponseCode.Conflict, "Download capacity is still occupied.");
                    limits = GetConcurrencyLimits(task.ThirdPartyId, task.Id, task.Options);
                }
                else
                {
                    await using var scope = _serviceProvider.CreateAsyncScope();
                    var service = scope.ServiceProvider.GetRequiredService<DownloadTaskService>();
                    var occupiedTasks = await service.GetByKeys((sourceFull ? activeDownloaders :
                            partitionDownloaders.Concat(overlappingDownloaders))
                        .Select(a => a.Key).Distinct());
                    var message = _localizer[SharedResource.Downloader_DownloaderCountExceeded, task.ThirdPartyId,
                        $"{Environment.NewLine}{string.Join(Environment.NewLine, occupiedTasks.Select(a => a.Name ?? a.Key))}"];
                    // An occupied source needs a download-order choice, not a failure message.
                    return BaseResponseBuilder.Build(ResponseCode.Conflict, message);
                }
            }

            if (!_downloaders.TryGetValue(task.Id, out var downloader))
            {
                downloader = _downloaderFactory.GetDownloader(task.ThirdPartyId, task.Type);
                downloader.OnStatusChanged += () => HandleStatusChanged(task.Id, downloader);
                downloader.OnNameAcquired += name => HandleNameAcquired(task.Id, name);
                downloader.OnProgress += progress => HandleProgress(task.Id, downloader, progress);
                downloader.OnDownloadSpeedChanged += () => HandleDownloadSpeedChanged(task.Id, downloader);
                downloader.OnFileDownloaded += (path, size) => HandleFileDownloaded(task.Id, downloader, path, size);
                downloader.OnCurrentChanged += () => HandleCurrentChanged(task.Id, downloader);
                downloader.OnCheckpointChanged += checkpoint => HandleCheckpointReached(task.Id, checkpoint);

                _downloaders[task.Id] = downloader;
            }

            if (downloader.Status is DownloaderStatus.Downloading or DownloaderStatus.Starting)
            {
                return BaseResponseBuilder.Ok;
            }

            _taskConcurrencyLimits[task.Id] = limits;
            if (targetPath != null) _taskDownloadPaths[task.Id] = targetPath;
            if (!await downloader.Start(task))
            {
                // Start refuses while the downloader is mid-transition (Stopping). Reporting Ok here
                // would have the scheduler count this task as started and stop looking for work, so
                // report a conflict instead — the caller already knows to move on to the next task.
                _logger.LogInformation(
                    "[TaskId:{TaskId}] Start was refused because the downloader is {Status}", task.Id,
                    downloader.Status);
                return BaseResponseBuilder.Build(ResponseCode.Conflict,
                    $"The downloader of task {task.DisplayName} is {downloader.Status}.");
            }

            await EnsureBTaskExists(task);

            return BaseResponseBuilder.Ok;
        }

        public async Task<BaseResponse> Start(DownloadTask task, bool stopConflicts, bool startAutomatically = false)
        {
            return await WithTaskActionLock(task.Id, () => _tryStart(task, stopConflicts, startAutomatically));
        }

        internal Task<BaseResponse> StartUnderTaskActionLock(DownloadTask task, bool stopConflicts,
            Func<Task>? validateUnderOwnerLease = null, string? preparedRetryOperationId = null, bool handoffPreparedPayloadOnly = false) =>
            _tryStart(task, stopConflicts, startAutomatically: false, validateUnderOwnerLease, preparedRetryOperationId, handoffPreparedPayloadOnly);

        /// <summary>
        /// Force-releases downloaders that claim to be busy but have shown no sign of life for
        /// <paramref name="stallThreshold"/>. A downloader stuck in Downloading / Starting / Stopping
        /// consumes source capacity with no useful work, potentially freezing the queue until the
        /// user starts everything by hand.
        /// </summary>
        /// <returns>The ids of the tasks that were released.</returns>
        public async Task<IReadOnlyList<int>> ReleaseStalledDownloaders(TimeSpan stallThreshold)
        {
            var now = DateTime.Now;
            var stalled = _downloaders
                .Where(a => a.Value.IsOccupyingDownloadTaskSource() &&
                            now - a.Value.LastActivityAt > stallThreshold)
                .ToArray();

            var released = new List<int>();

            foreach (var (taskId, downloader) in stalled)
            {
                _logger.LogWarning(
                    "[TaskId:{TaskId}] No activity since {LastActivityAt} while {Status}; releasing it so the queue can move on",
                    taskId, downloader.LastActivityAt, downloader.Status);

                try
                {
                    // AppendToTheQueue, not ManuallyStop: the user did not ask for this, so the task
                    // must stay eligible and get picked up again rather than looking disabled.
                    await downloader.Stop(DownloaderStopBy.AppendToTheQueue);
                    released.Add(taskId);
                }
                catch (Exception e)
                {
                    _logger.LogError(e, "[TaskId:{TaskId}] Failed to release a stalled downloader", taskId);
                }
                finally
                {
                    // Whatever happened above, the background task must not outlive the download it
                    // was mirroring, or the app refuses to consider itself idle.
                    CompleteBTask(taskId);
                }
            }

            return released;
        }

        private static string GetBTaskId(int downloadTaskId) => $"DownloadTask:{downloadTaskId}";

        private async Task EnsureBTaskExists(DownloadTask task)
        {
            var btaskId = GetBTaskId(task.Id);
            var tcs = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            if (!_downloadBTaskCompletionSources.TryAdd(task.Id, tcs))
            {
                // BTask already exists for this download
                return;
            }

            try
            {
                await _bTaskManager.Enqueue(BTaskBuilder.Create(btaskId)
                    .Named(() => task.DisplayName)
                    .OfType(BTaskType.Download)
                    .StartImmediately()
                    // Replace, not ignore. A download that stops and starts again — a requeue, a
                    // torrent-priority defer, a retry — completes its background task on the way out,
                    // and ignoring the duplicate id then left that finished task in place: the run
                    // that followed had no background task at all, so its progress and its very
                    // existence were invisible for the rest of the download's life.
                    .ReplaceIfExists()
                    .Run(async args =>
                    {
                        try
                        {
                            await tcs.Task.WaitAsync(args.CancellationToken);
                        }
                        catch (OperationCanceledException)
                        {
                            tcs.TrySetCanceled();
                            throw;
                        }
                    }));
            }
            catch (Exception ex)
            {
                _downloadBTaskCompletionSources.TryRemove(task.Id, out _);
                _logger.LogError(ex, $"Failed to create BTask for download task {task.Id}");
            }
        }

        private void CompleteBTask(int downloadTaskId)
        {
            if (_downloadBTaskCompletionSources.TryRemove(downloadTaskId, out var tcs))
            {
                tcs.TrySetResult();
            }
        }

        private async Task UpdateBTaskProgress(int downloadTaskId, decimal progress)
        {
            var btaskId = GetBTaskId(downloadTaskId);
            var handler = _bTaskManager.Tasks.FirstOrDefault(t => t.Id == btaskId);
            if (handler != null)
            {
                await handler.UpdateTask(t => t.Percentage = (int)progress);
            }
        }

        private async Task UpdateBTaskProcess(int downloadTaskId)
        {
            var btaskId = GetBTaskId(downloadTaskId);
            var handler = _bTaskManager.Tasks.FirstOrDefault(t => t.Id == btaskId);
            if (handler != null)
            {
                await using var scope = _serviceProvider.CreateAsyncScope();
                var service = scope.ServiceProvider.GetRequiredService<DownloadTaskService>();
                var task = await service.GetDto(downloadTaskId);
                await handler.UpdateTask(t => t.Process = task.Current);
            }
        }
    }
}
