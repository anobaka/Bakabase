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
        Assert.ThrowsException<IOException>(() => ResourcePathDeletion.Delete(file, false, _storage));
        Assert.IsTrue(File.Exists(file));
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
