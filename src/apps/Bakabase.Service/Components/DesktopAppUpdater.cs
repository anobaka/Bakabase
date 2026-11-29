using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Infrastructures.Components.App.Upgrade;
using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;
using Bakabase.InsideWorld.Business.Components.Gui;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Models.ResponseModels;

namespace Bakabase.Service.Components;

/// <summary>Each Velopack updater owns the feed and cached update info for one installation preference revision.</summary>
public sealed class DesktopAppUpdater(BakabaseUpdateSource source, Func<IAppUpdateSource, AppUpdater> create)
    : IAppUpdaterState
{
    private sealed record FixedSource(string Url) : IAppUpdateSource
    {
        public string GetBaseUrl() => Url;
    }

    private sealed class Session(BakabaseUpdateSource.Snapshot snapshot, AppUpdater updater)
    {
        public readonly BakabaseUpdateSource.Snapshot Source = snapshot;
        public readonly AppUpdater Updater = updater;
        public AppVersionInfo? Checked;
        public string? DownloadId;
        public FileStream? DownloadLease;
        public FileStream? CacheLease;
        public Task<AppVersionInfo?>? Checking;
        public volatile bool StopRequested;
    }

    private readonly SemaphoreSlim _commands = new(1, 1);
    private readonly SemaphoreSlim _notifications = new(1, 1);
    private volatile Session? _session;
    private FileStream? _restartCacheLease;
    public event Func<UpdaterState, Task>? OnStateChange;

    public UpdaterState State => _session is { } session && session.Source == source.GetSnapshot()
        ? session.Updater.State : new() { Status = UpdaterStatus.Idle };

    public AppUpdateSourceView DescribeSource() => source.Describe();

    private Session GetSession(bool fresh = false)
    {
        var active = source.GetSnapshot();
        if (!fresh && _session is { } existing && existing.Source == active) return existing;
        var updater = create(new FixedSource(active.Url));
        var session = new Session(active, updater);
        updater.OnStateChange += _ => Publish(session);
        return _session = session;
    }

    private async Task Publish(Session session)
    {
        // AppUpdater schedules its worker with the cancellation token. Cancelling before
        // it starts would skip its terminal notification and strand both package leases.
        if (session.StopRequested && session.Updater.State.Status == UpdaterStatus.Running &&
            session.Updater.State.TotalFileCount > 0)
            session.Updater.StopUpdating();

        // The background Velopack task owns the shared package directory until it has stopped writing.
        if (session.Updater.State.Status != UpdaterStatus.Running)
        {
            Interlocked.Exchange(ref session.CacheLease, null)?.Dispose();
            Interlocked.Exchange(ref session.DownloadLease, null)?.Dispose();
        }
        await _notifications.WaitAsync();
        try
        {
            if (ReferenceEquals(_session, session) && OnStateChange != null)
                await OnStateChange(State);
        }
        finally { _notifications.Release(); }
    }

    public async Task<AppUpdateSourceView> SetSource(string? url)
    {
        await _commands.WaitAsync();
        try
        {
            if (_restartCacheLease != null) throw new InvalidOperationException("Bakabase is already preparing to restart.");
            using var lease = source.AcquireLease();
            source.Save(url);
            var current = GetSession();
            await Publish(current);
            return source.Describe();
        }
        finally { _commands.Release(); }
    }

    public async Task<AppVersionInfo?> CheckNewVersion()
    {
        Session session;
        Task<AppVersionInfo?> checking;
        await _commands.WaitAsync();
        try
        {
            session = GetSession();
            if (session.Updater.State.Status is UpdaterStatus.Running or UpdaterStatus.PendingRestart)
                return session.Checked;
            checking = session.Checking ??= session.Updater.CheckNewVersion();
        }
        finally { _commands.Release(); }

        // A timed-out mirror must never hold up replacing it. Old notifications and
        // late check results cannot restore an offer once another session is active.
        var result = await checking;
        await _commands.WaitAsync();
        try
        {
            if (ReferenceEquals(session.Checking, checking)) session.Checking = null;
            var current = GetSession();
            if (ReferenceEquals(current, session)) return session.Checked = result;
            return null;
        }
        finally { _commands.Release(); }
    }

    public async Task<BaseResponse> StartUpdating()
    {
        await _commands.WaitAsync();
        try
        {
            var previous = GetSession();
            if (previous.Updater.State.Status is UpdaterStatus.Running or UpdaterStatus.PendingRestart)
                return BaseResponseBuilder.Ok;
            var lease = source.AcquireLease();
            FileStream? cacheLease = null;
            try
            {
                var session = GetSession(fresh: true);
                var cache = DesktopUpdatePackageCache.Installed();
                cacheLease = cache?.Acquire();
                session.DownloadId = cache?.Claim(session.Source);

                // This fresh updater will download exactly the offer returned by its own check.
                // Equal-version files from the previous feed have already left the cache.
                session.Checked = await session.Updater.CheckNewVersion();
                if (session.Checked?.Version == null)
                {
                    lease.Dispose();
                    cacheLease?.Dispose();
                    return session.Updater.State.Status == UpdaterStatus.Failed
                        ? BaseResponseBuilder.BuildBadRequest(session.Updater.State.Error) : BaseResponseBuilder.Ok;
                }
                session.DownloadLease = lease;
                session.CacheLease = cacheLease;
                return await session.Updater.StartUpdating();
            }
            catch { cacheLease?.Dispose(); lease.Dispose(); throw; }
        }
        finally { _commands.Release(); }
    }

    public async Task StopUpdating()
    {
        await _commands.WaitAsync();
        try
        {
            if (_session is { } session && session.Updater.State.Status == UpdaterStatus.Running)
            {
                session.StopRequested = true;
                if (session.Updater.State.TotalFileCount > 0) session.Updater.StopUpdating();
            }
        }
        finally { _commands.Release(); }
    }

    public async Task<Action> PrepareUpdateRestart(int? coordinatorProcessId)
    {
        await _commands.WaitAsync();
        try
        {
            using var lease = source.AcquireLease();
            var session = GetSession();
            var cache = DesktopUpdatePackageCache.Installed();
            if (_restartCacheLease != null || cache == null)
                throw new InvalidOperationException("Download an update from the selected source before restarting.");
            var cacheLease = cache.Acquire();
            try
            {
                if (!cache.Owns(session.DownloadId))
                    throw new InvalidOperationException("Download an update from the selected source before restarting.");
                var launch = session.Updater.PrepareUpdateRestart(coordinatorProcessId);
                // Other app copies can share this native cache even when their installation
                // restart tickets are independent. Keep its lease through native wind-down.
                _restartCacheLease = cacheLease;
                return () =>
                {
                    try { launch(); }
                    catch { Interlocked.Exchange(ref _restartCacheLease, null)?.Dispose(); throw; }
                };
            }
            catch { cacheLease.Dispose(); throw; }
        }
        finally { _commands.Release(); }
    }

    public async Task CancelPreparedRestart()
    {
        await _commands.WaitAsync();
        try
        {
            Bakabase.Infrastructures.Components.App.Profiles.DesktopInstallationInstances.CancelUpdate();
            Interlocked.Exchange(ref _restartCacheLease, null)?.Dispose();
        }
        finally { _commands.Release(); }
    }
}
