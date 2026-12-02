using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.TestKit.Utils;
using FluentAssertions;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class ResourcePathDeletionTests
{
    private string _root = null!;
    private readonly UserStoragePolicy _storage = new(false);

    [TestInitialize]
    public void Start() => _root = Directory.CreateDirectory(TestServiceBuilder.NewTestDirectory()).FullName;

    [TestCleanup]
    public void Finish() => Directory.Delete(_root, true);

    [TestMethod]
    public void DeletesTheSelectedDirectoryAndItsCurrentContentsWithoutAFileInventory()
    {
        var target = Path.Combine(_root, "Album");
        var nested = Directory.CreateDirectory(Path.Combine(target, "nested", "深处")).FullName;
        File.WriteAllText(Path.Combine(target, ".hidden"), "file");
        File.WriteAllText(Path.Combine(nested, "未预览的文件.txt"), "added at execution time");
        var sibling = Path.Combine(_root, "Album-other");
        File.WriteAllText(sibling, "keep");
        ResourcePathDeletion.Delete(target, false, _storage);
        ResourcePathDeletion.Delete(target, false, _storage); // Retrying a missing target succeeds.
        Assert.IsFalse(Directory.Exists(target));
        Assert.IsTrue(File.Exists(sibling));
    }

    [TestMethod]
    public void AFileRequestCannotRemoveADirectoryOrItsContents()
    {
        var folder = Directory.CreateDirectory(Path.Combine(_root, "folder")).FullName;
        var file = Path.Combine(folder, "book");
        File.WriteAllText(file, "keep");
        Action deleteAsFile = () => ResourcePathDeletion.Delete(folder, true, _storage);
        deleteAsFile.Should().Throw<Exception>().Where(e => e is IOException || e is UnauthorizedAccessException);
        Assert.IsTrue(File.Exists(file));
        Action deleteAsDirectory = () => ResourcePathDeletion.Delete(file, false, _storage);
        deleteAsDirectory.Should().Throw<IOException>();
        Assert.IsTrue(File.Exists(file));
    }

    [TestMethod]
    public void SharedDirectoryRetryLeavesClientMarkersAloneAndFinishesAfterTheirRelease()
    {
        if (OperatingSystem.IsWindows()) Assert.Inconclusive("Unix SMB directory handling.");
        var album = Directory.CreateDirectory(Path.Combine(_root, "album")).FullName;
        var nested = Directory.CreateDirectory(Path.Combine(album, "child")).FullName;
        var marker = Path.Combine(nested, ".smbdeleteAAA01234");
        var rootMarker = Path.Combine(album, ".smbdeleteABC1234.4");
        File.WriteAllText(marker, "held by the share");
        File.WriteAllText(rootMarker, "held by the share");
        var other = Path.Combine(album, "ordinary");
        File.WriteAllText(other, "selected");
        void Remove() => ResourcePathDeletion.Delete(album, false, _storage, _ => true);

        for (var attempt = 0; attempt < 2; attempt++)
        {
            var error = Assert.ThrowsException<ResourceDeletionPathException>(Remove);
            Assert.AreEqual("pendingShareDelete", error.Reason);
            Assert.AreEqual("rmdir", error.Operation);
            Assert.IsTrue(File.Exists(marker) && File.Exists(rootMarker));
            Assert.IsFalse(File.Exists(other), "An occupied child must not prevent processing siblings.");
        }
        File.Delete(marker);
        File.Delete(rootMarker);
        Remove();
        Assert.IsFalse(Directory.Exists(album));
    }

    [TestMethod]
    public void LocalFilesAreNotTreatedAsSharedFilesystemTombstonesBasedOnTheirNames()
    {
        var folder = Directory.CreateDirectory(Path.Combine(_root, "local")).FullName;
        File.WriteAllText(Path.Combine(folder, ".smbdeleteAAA01234"), "ordinary local file");
        ResourcePathDeletion.Delete(folder, false, _storage, _ => false);
        Assert.IsFalse(Directory.Exists(folder));
    }

    [TestMethod]
    public void UnlinksDirectoryLinksWithoutFollowingThem()
    {
        if (OperatingSystem.IsWindows()) Assert.Inconclusive("Windows link creation can require extra privileges.");
        var keep = Directory.CreateDirectory(Path.Combine(_root, "retained")).FullName;
        var file = Path.Combine(keep, "book");
        File.WriteAllText(file, "keep");
        var target = Directory.CreateDirectory(Path.Combine(_root, "delete")).FullName;
        Directory.CreateSymbolicLink(Path.Combine(target, "other"), keep);
        Directory.CreateSymbolicLink(Path.Combine(target, "loop"), target);
        ResourcePathDeletion.Delete(target, false, _storage);
        var link = Path.Combine(_root, "directory-link");
        Directory.CreateSymbolicLink(link, keep);
        ResourcePathDeletion.Delete(link, false, _storage);
        Assert.IsNull(new DirectoryInfo(link).LinkTarget);
        Assert.IsFalse(Directory.Exists(target));
        Assert.AreEqual("keep", File.ReadAllText(file));
    }
}
