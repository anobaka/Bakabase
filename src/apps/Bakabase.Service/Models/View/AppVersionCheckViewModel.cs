using Bakabase.Infrastructures.Components.App.Upgrade.Abstractions;

namespace Bakabase.Service.Models.View
{
    /// <summary>
    /// Result of checking for a newer Bakabase release. Extends <see cref="AppVersionInfo"/>
    /// with <see cref="ManualUpdateOnly"/> for deployments (Docker / standalone server) that
    /// can discover newer releases and preview their notes, but must be upgraded externally.
    /// </summary>
    public class AppVersionCheckViewModel : AppVersionInfo
    {
        /// <summary>
        /// True when this deployment can detect newer versions (via the changelog archive)
        /// but cannot download or apply updates in place.
        /// </summary>
        public bool ManualUpdateOnly { get; set; }

        public static AppVersionCheckViewModel? From(AppVersionInfo? info, bool manualUpdateOnly = false)
        {
            if (info == null) return null;
            return new AppVersionCheckViewModel
            {
                Version = info.Version,
                Installers = info.Installers,
                Changelog = info.Changelog,
                RunningVersion = info.RunningVersion,
                InstalledVersion = info.InstalledVersion,
                Channel = info.Channel,
                ChannelLatestVersion = info.ChannelLatestVersion,
                ChannelBehindInstalled = info.ChannelBehindInstalled,
                UpdateCheckUnavailable = info.UpdateCheckUnavailable,
                ManualUpdateOnly = manualUpdateOnly
            };
        }
    }
}
