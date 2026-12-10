using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Federation.Identity;
using Bakabase.Modules.Federation.Security;
using Bakabase.Service.Components.Federation;
using Bakabase.Service.Controllers;
using Bakabase.Service.Models.Input;
using Bakabase.TestKit.Utils;
using Bakabase.Tests.Federation;
using Microsoft.Extensions.DependencyInjection;
using Newtonsoft.Json.Linq;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace Bakabase.Tests;

[TestClass]
public sealed class ResourceCoverAndFileDeleteTests
{
    private string _root = null!;
    private IServiceProvider _services = null!;
    private byte[] _png = null!;

    [TestInitialize]
    public async Task Setup()
    {
        _root = TestServiceBuilder.NewTestDirectory();
        using (var image = new Image<Rgba32>(16, 16))
        using (var output = new MemoryStream())
        {
            image[0, 0] = new Rgba32(10, 120, 220, 255);
            await image.SaveAsPngAsync(output);
            _png = output.ToArray();
        }

        _services = await TestServiceBuilder.BuildServiceProvider(_root, services =>
        {
            services.AddSingleton<INodeIdentityProvider>(new ManagedLibraryTests.Identity());
        });
    }

    [TestCleanup]
    public void Cleanup()
    {
        (_services as IDisposable)?.Dispose();
        if (Directory.Exists(_root))
            Directory.Delete(_root, true);
    }

    [TestMethod]
    public void ManagedLibraryOperations_allows_cover_candidates_cover_from_file_and_delete_files()
    {
        var candidates = ManagedLibraryOperations.Build(new ManagedLibraryRequest(
            "epoch-1", "getResourceCoverCandidates", Id: 7));
        Assert.AreEqual(HttpMethod.Get, candidates.Method);
        Assert.AreEqual("/resource/7/cover/candidates?managedLibraryEpoch=epoch-1", candidates.Path);

        var save = ManagedLibraryOperations.Build(new ManagedLibraryRequest(
            "epoch-1", "saveCoverFromFile", Id: 7,
            Body: JObject.FromObject(new { filePath = "/album/001.png", saveMode = (int) CoverSaveMode.Replace })));
        Assert.AreEqual(HttpMethod.Put, save.Method);
        Assert.AreEqual("/resource/7/cover/from-file?managedLibraryEpoch=epoch-1", save.Path);

        var delete = ManagedLibraryOperations.Build(new ManagedLibraryRequest(
            "epoch-1", "deleteResourceFiles", Id: 7,
            Body: JObject.FromObject(new { filePaths = new[] { "/album/ad.png" } })));
        Assert.AreEqual(HttpMethod.Post, delete.Method);
        Assert.AreEqual("/resource/7/files/delete?managedLibraryEpoch=epoch-1", delete.Path);

        Assert.ThrowsException<FederationAccessException>(() => ManagedLibraryOperations.Build(
            new ManagedLibraryRequest("epoch-1", "saveCoverFromFile", Id: 7,
                Body: JObject.FromObject(new { filePath = "" }))));
        Assert.ThrowsException<FederationAccessException>(() => ManagedLibraryOperations.Build(
            new ManagedLibraryRequest("epoch-1", "deleteResourceFiles", Id: 7,
                Body: JObject.FromObject(new { filePaths = Array.Empty<string>() }))));
    }

    [TestMethod]
    public async Task Cover_candidates_save_from_file_and_delete_enforce_resource_boundaries()
    {
        var albumDir = Path.Combine(_root, "album");
        var subDir = Path.Combine(albumDir, "bonus");
        var outsideDir = Path.Combine(_root, "outside");
        Directory.CreateDirectory(subDir);
        Directory.CreateDirectory(outsideDir);

        var adImage = Path.Combine(albumDir, "000_ad.png");
        var coverImage = Path.Combine(subDir, "001_cover.png");
        var textFile = Path.Combine(albumDir, "notes.txt");
        var outsideImage = Path.Combine(outsideDir, "secret.png");
        await File.WriteAllBytesAsync(adImage, _png);
        await File.WriteAllBytesAsync(coverImage, _png);
        await File.WriteAllTextAsync(textFile, "hello");
        await File.WriteAllBytesAsync(outsideImage, _png);

        var resourceService = _services.GetRequiredService<IResourceService>();
        await resourceService.AddOrPutRange([
            new Resource { Path = albumDir, IsFile = false, SourceLinks = [] }
        ]);
        var resource = (await resourceService.GetAll()).Single();
        var controller = ActivatorUtilities.CreateInstance<ResourceController>(_services);
        var policy = _services.GetRequiredService<IUserStoragePolicy>();

        var candidates = await controller.GetCoverCandidates(resource.Id, policy, CancellationToken.None);
        Assert.AreEqual(0, candidates.Code);
        Assert.AreEqual(2, candidates.Data?.Count);
        Assert.IsTrue(candidates.Data!.All(p => p.EndsWith(".png", StringComparison.OrdinalIgnoreCase)));

        var rejectedOutside = await controller.SaveCoverFromFile(resource.Id,
            new ResourceCoverSaveFromFileInputModel { FilePath = outsideImage, SaveMode = CoverSaveMode.Replace },
            policy, CancellationToken.None);
        Assert.AreNotEqual(0, rejectedOutside.Code);

        var rejectedText = await controller.SaveCoverFromFile(resource.Id,
            new ResourceCoverSaveFromFileInputModel { FilePath = textFile, SaveMode = CoverSaveMode.Replace },
            policy, CancellationToken.None);
        Assert.AreNotEqual(0, rejectedText.Code);

        var saved = await controller.SaveCoverFromFile(resource.Id,
            new ResourceCoverSaveFromFileInputModel { FilePath = coverImage, SaveMode = CoverSaveMode.Replace },
            policy, CancellationToken.None);
        Assert.AreEqual(0, saved.Code);

        var rejectedDeleteOutside = await controller.DeleteResourceFiles(resource.Id,
            new ResourceDeleteFilesInputModel { FilePaths = [outsideImage] }, policy, CancellationToken.None);
        Assert.AreNotEqual(0, rejectedDeleteOutside.Code);
        Assert.IsTrue(File.Exists(outsideImage));

        var rejectedDeleteRoot = await controller.DeleteResourceFiles(resource.Id,
            new ResourceDeleteFilesInputModel { FilePaths = [albumDir] }, policy, CancellationToken.None);
        Assert.AreNotEqual(0, rejectedDeleteRoot.Code);

        var deleted = await controller.DeleteResourceFiles(resource.Id,
            new ResourceDeleteFilesInputModel { FilePaths = [adImage] }, policy, CancellationToken.None);
        Assert.AreEqual(0, deleted.Code);
        Assert.IsFalse(File.Exists(adImage));
        Assert.IsTrue(File.Exists(coverImage));
    }
}
