using System.Linq;
using Bakabase.Service.Components.Changelog;
using Bakabase.Service.Models.View;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class ServerUpdateCheckTests
{
    private static ChangelogIndexViewModel Index(params string[] versions) => new()
    {
        Releases = versions.Select(v => new ChangelogReleaseViewModel
        {
            Version = v,
            Tag = $"v{v}",
            Prerelease = v.Contains('-')
        }).ToList()
    };

    [TestMethod]
    public void FindsNewerStableVersionOnStableChannel()
    {
        var result = ChangelogService.BuildServerUpdateInfo(
            Index("2.5.0-beta.165", "2.4.1", "2.4.0", "2.3.5"),
            "2.4.0+abc123",
            includePreRelease: false);

        Assert.IsTrue(result.ManualUpdateOnly);
        Assert.IsFalse(result.UpdateCheckUnavailable);
        Assert.AreEqual("2.4.1", result.Version);
        Assert.AreEqual("2.4.0", result.RunningVersion);
        Assert.AreEqual("2.4.0", result.InstalledVersion);
        Assert.AreEqual("stable", result.Channel);
        Assert.IsFalse(result.ChannelBehindInstalled);
    }

    [TestMethod]
    public void FindsNewerBetaOrStableVersionOnBetaChannel()
    {
        var betaResult = ChangelogService.BuildServerUpdateInfo(
            Index("2.5.0-beta.75", "2.5.0-beta.165", "2.4.1"),
            "2.5.0-beta.75",
            includePreRelease: true);

        Assert.AreEqual("2.5.0-beta.165", betaResult.Version);
        Assert.AreEqual("beta", betaResult.Channel);
        Assert.IsTrue(betaResult.ManualUpdateOnly);

        var stableBeatsBeta = ChangelogService.BuildServerUpdateInfo(
            Index("2.5.0-beta.165", "2.5.0"),
            "2.5.0-beta.165",
            includePreRelease: true);

        Assert.AreEqual("2.5.0", stableBeatsBeta.Version);
        Assert.AreEqual("beta", stableBeatsBeta.Channel);
    }

    [TestMethod]
    public void ReportsUpToDateWhenAlreadyOnNewestVersion()
    {
        var result = ChangelogService.BuildServerUpdateInfo(
            Index("2.5.0-beta.165", "2.4.1"),
            "2.4.1",
            includePreRelease: false);

        Assert.IsNull(result.Version);
        Assert.AreEqual("2.4.1", result.ChannelLatestVersion);
        Assert.IsFalse(result.ChannelBehindInstalled);
        Assert.IsFalse(result.UpdateCheckUnavailable);
        Assert.IsTrue(result.ManualUpdateOnly);
    }

    [TestMethod]
    public void ReportsChannelBehindInstalledWhenRunningBetaOnStableChannel()
    {
        var result = ChangelogService.BuildServerUpdateInfo(
            Index("2.5.0-beta.165", "2.4.1", "2.4.0"),
            "2.5.0-beta.100",
            includePreRelease: false);

        Assert.IsNull(result.Version);
        Assert.IsTrue(result.ChannelBehindInstalled);
        Assert.AreEqual("stable", result.Channel);
        Assert.AreEqual("2.4.1", result.ChannelLatestVersion);
        Assert.AreEqual("2.5.0-beta.100", result.InstalledVersion);
        Assert.IsTrue(result.ManualUpdateOnly);
    }

    [TestMethod]
    public void MarksDevInitialVersionAsUnavailable()
    {
        var result = ChangelogService.BuildServerUpdateInfo(
            Index("2.4.1"),
            "0.0.0",
            includePreRelease: false);

        Assert.IsNull(result.Version);
        Assert.IsTrue(result.UpdateCheckUnavailable);
        Assert.IsTrue(result.ManualUpdateOnly);
    }
}
