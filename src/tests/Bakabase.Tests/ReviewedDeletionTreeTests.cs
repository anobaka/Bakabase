using System.Security.Cryptography;
using System.Text.Json;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.TestKit.Utils;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public sealed class ReviewedDeletionTreeTests
{
    [TestMethod]
    public void DeferredInspectionPreservesTheExistingRevisionFormatAndRejectsAChangedRoot()
    {
        var root = Directory.CreateDirectory(TestServiceBuilder.NewTestDirectory()).FullName;
        try
        {
            var policy = new UserStoragePolicy(false);
            var file = Path.Combine(root, "a.jpg");
            File.WriteAllText(Path.Combine(root, "c.jpg"), "third");
            File.WriteAllText(file, "first");
            var directory = ReviewedDeletionTree.InspectRoot(root, policy, default)!;
            var tree = ReviewedDeletionTree.Capture(directory, policy, default);
            CollectionAssert.AreEqual(new[] { root, file, Path.Combine(root, "c.jpg") },
                tree.Nodes.Select(n => n.Path).ToArray());
            Assert.AreEqual(Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(tree.Nodes))), tree.Stamp);

            var original = ReviewedDeletionTree.InspectRoot(file, policy, default)!;
            File.AppendAllText(file, "changed size");
            Assert.ThrowsException<IOException>(() => ReviewedDeletionTree.Capture(original, policy, default));
            Assert.ThrowsException<OperationCanceledException>(() =>
                ReviewedDeletionTree.Capture(root, policy, new CancellationToken(canceled: true)));
        }
        finally { Directory.Delete(root, true); }
    }
}
