using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using Velopack.Locators;

namespace Bakabase.Service.Components;

/// <summary>Tracks ownership beside the actual Velopack package cache, which macOS shares between app copies.</summary>
internal sealed class DesktopUpdatePackageCache(string directory)
{
    private string StampFile => Path.Combine(directory, ".bakabase-feed");
    private string AttemptFile => Path.Combine(directory, ".bakabase-download");
    internal static DesktopUpdatePackageCache? Installed() =>
        VelopackLocator.IsCurrentSet && VelopackLocator.Current.CurrentlyInstalledVersion != null &&
        VelopackLocator.Current.PackagesDir is { } directory ? new(directory) : null;

    internal FileStream Acquire()
    {
        Directory.CreateDirectory(directory);
        try { return new FileStream(Path.Combine(directory, ".bakabase-update.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None); }
        catch (IOException e) { throw new InvalidOperationException("Another desktop is using the update package cache.", e); }
    }

    // Velopack 1.2 returns early for any same-named complete package. Never let it carry an
    // unverified .nupkg (including a delta base) across feeds. Only its disposable package
    // files are removed. The current installation, installer executable and user data are separate.
    internal string Claim(BakabaseUpdateSource.Snapshot source)
    {
        var stamp = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(source.Url + "\n" + source.Revision)));
        if (!File.Exists(StampFile) || File.ReadAllText(StampFile) != stamp)
        {
            foreach (var file in Directory.EnumerateFiles(directory, "*.nupkg"))
                File.Delete(file);
            File.WriteAllText(StampFile, stamp);
        }

        var id = Guid.NewGuid().ToString("N");
        File.WriteAllText(AttemptFile, id);
        return id;
    }

    internal bool Owns(string? id) => id != null && File.Exists(AttemptFile) && File.ReadAllText(AttemptFile) == id;
}
