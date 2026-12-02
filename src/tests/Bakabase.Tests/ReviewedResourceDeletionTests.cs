using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Comparison.Models.Db;
using Microsoft.EntityFrameworkCore;
using Bakabase.Abstractions.Models.Db;
using Bakabase.Abstractions.Models.Input;
using Bakabase.Abstractions.Services;
using Bakabase.InsideWorld.Business.Services;
using Bakabase.TestKit.Utils;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class ReviewedResourceDeletionTests
{
    private IServiceProvider _services = null!;
    private string _root = null!;
    private ReviewedResourceDeletion Service => _services.GetRequiredService<ReviewedResourceDeletion>();

    [TestInitialize]
    public async Task Setup()
    {
        _services = await TestServiceBuilder.BuildServiceProvider();
        _root = TestServiceBuilder.NewTestDirectory();
        Directory.CreateDirectory(_root);
    }

    [TestCleanup]
    public void Cleanup()
    {
        if (Directory.Exists(_root)) Directory.Delete(_root, true);
        (_services as IDisposable)?.Dispose();
    }

    private async Task<int> Add(string path, bool file = true) => (await _services.GetRequiredService<IResourceService>()
        .AddAll([new ResourceDbModel { Path = path, IsFile = file }])).Single().Id;

    private async Task<int[]> Confirm(bool files, params int[] ids)
    {
        var input = new ReviewedResourceDeletionInput { Ids = ids, DeleteFiles = files };
        var review = await Service.PreviewAsync(input, default);
        var result = await Service.ApplyAsync(input with { Revision = review.Revision }, default);
        result.ReviewChanged.Should().BeFalse();
        result.FailedIds.Should().BeEmpty();
        return result.DeletedIds;
    }

    [TestMethod]
    public async Task SharedAndNestedKeptPathsAlwaysSurvive()
    {
        var album = Directory.CreateDirectory(Path.Combine(_root, "album")).FullName;
        var cover = Path.Combine(album, "cover.jpg");
        await File.WriteAllTextAsync(cover, "original");
        int dir = await Add(album, false), copy = await Add(cover), keeper = await Add(cover);
        var input = new ReviewedResourceDeletionInput { Ids = [dir, copy], DeleteFiles = true };
        var preview = await Service.PreviewAsync(input, default);
        preview.Items.Should().OnlyContain(i => i.Action == "keep" && i.Reason == "shared");
        (await Confirm(true, dir, copy)).Should().BeEquivalentTo([dir, copy]);
        (await File.ReadAllTextAsync(cover)).Should().Be("original");
        (await _services.GetRequiredService<IResourceService>().Get(keeper)).Should().NotBeNull();
    }

    [TestMethod]
    public async Task RechecksRetainedResourcesAndTreeBeforeWriting()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "directory")).FullName;
        var file = Path.Combine(dir, "a.bin");
        await File.WriteAllTextAsync(file, "one");
        int id = await Add(dir, false);
        var input = new ReviewedResourceDeletionInput { Ids = [id], DeleteFiles = true };
        var before = await Service.PreviewAsync(input, default);
        before.Items.Single().Action.Should().Be("directory");
        await File.WriteAllTextAsync(Path.Combine(dir, "b.bin"), "two");
        (await Service.ApplyAsync(input with { Revision = before.Revision }, default)).ReviewChanged.Should().BeTrue();
        var refreshed = await Service.PreviewAsync(input, default);
        await Add(file);
        (await Service.ApplyAsync(input with { Revision = refreshed.Revision }, default)).ReviewChanged.Should().BeTrue();
        Directory.GetFiles(dir).Should().HaveCount(2);
    }

    [TestMethod]
    public async Task DeletesApprovedTreeAndItsSelectedNestedRecordOnce()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "book")).FullName;
        var file = Path.Combine(Directory.CreateDirectory(Path.Combine(dir, "pages")).FullName, "one.bin");
        await File.WriteAllTextAsync(file, "bytes");
        int album = await Add(dir, false), page = await Add(file);
        (await Confirm(true, album, page)).Should().BeEquivalentTo([album, page]);
        Directory.Exists(dir).Should().BeFalse();
    }

    [TestMethod]
    public async Task UnixRecoveryRestoresNonemptyDirectoriesAndNeverOverwritesAnOccupiedName()
    {
        if (OperatingSystem.IsWindows()) Assert.Inconclusive("Unix recovery names use renameat.");
        var folder = Directory.CreateDirectory(Path.Combine(_root, "album")).FullName;
        var file = Path.Combine(folder, "unreviewed");
        await File.WriteAllTextAsync(file, "retain contents");
        // Only the directory name was approved; rmdir must refuse and restore a nonempty directory.
        var directory = ReviewedDeletionNode.Read(folder);
        Action remove = () => ReviewedDeletionNode.RemoveUnixTree(folder, [directory]);
        remove.Should().Throw<IOException>();
        (await File.ReadAllTextAsync(file)).Should().Be("retain contents");
        Directory.EnumerateDirectories(_root, ".bakabase-recovery-*").Should().BeEmpty();

        // Exercise the no-replacement recovery primitive with two already-existing names.
        var held = Path.Combine(_root, "held");
        await File.WriteAllTextAsync(held, "recoverable");
        var exception = Assert.ThrowsException<ReviewedDeletionRecoveryException>(() =>
            ReviewedDeletionNode.RestoreUnixOrReport(-1, held, -1, file, held, new IOException()));
        exception.RecoveryPath.Should().Be(held);
        (await File.ReadAllTextAsync(file)).Should().Be("retain contents");
        (await File.ReadAllTextAsync(exception.RecoveryPath)).Should().Be("recoverable");
    }

    [TestMethod]
    public async Task AppOwnedAigcCleanupRetainsItsInternalContractAndUserReviewProtectsAppData()
    {
        var appOutput = Path.Combine(_services.GetRequiredService<IFileManager>().GetAigcRunDir(1, 1),
            $"absent-test-output-{Guid.NewGuid():N}");
        var registered = await Add(appOutput);
        var review = await Service.PreviewAsync(new() {Ids = [registered], DeleteFiles = true}, default);
        review.Items.Single().Action.Should().Be("keep");
        // AIGC also calls this method to clear records when its owned run output was already removed.
        var resources = _services.GetRequiredService<IResourceService>();
        await resources.DeleteByKeys([registered], deleteFiles: true);
        (await resources.Get(registered)).Should().BeNull();

        var output = Path.Combine(_root, "generated.png");
        await File.WriteAllTextAsync(output, "owned output");
        await resources.DeleteByKeys([await Add(output)], deleteFiles: true);
        File.Exists(output).Should().BeFalse();
    }

    [TestMethod]
    public async Task MetadataOnlyLeavesDiskInPlaceAndIgnoresAbsentIds()
    {
        var file = Path.Combine(_root, "untouched");
        await File.WriteAllTextAsync(file, "unchanged");
        var id = await Add(file);
        (await Confirm(false, id, int.MaxValue)).Should().BeEquivalentTo([id, int.MaxValue]);
        (await File.ReadAllTextAsync(file)).Should().Be("unchanged");
    }

    [TestMethod]
    [DataRow(false, false)]
    [DataRow(true, false)]
    [DataRow(false, true)]
    [DataRow(true, true)]
    public async Task ExplicitSelectionCanRemoveRecommendedMemberOrWholeGroup(bool wholeGroup, bool deleteFiles)
    {
        var firstPath = Path.Combine(_root, "recommended.jpg");
        var secondPath = Path.Combine(_root, "alternative.jpg");
        await File.WriteAllTextAsync(firstPath, "first");
        await File.WriteAllTextAsync(secondPath, "second");
        var keeper = await Add(firstPath);
        var candidate = await Add(secondPath);
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var group = new ComparisonResultGroupDbModel { PlanId = 18, MemberCount = 2 };
        db.ComparisonResultGroups.Add(group);
        await db.SaveChangesAsync();
        db.ComparisonResultGroupMembers.AddRange(
            new ComparisonResultGroupMemberDbModel { GroupId = group.Id, ResourceId = keeper, IsSuggestedPrimary = true },
            new ComparisonResultGroupMemberDbModel { GroupId = group.Id, ResourceId = candidate });
        db.ComparisonResultPairs.Add(new() { GroupId = group.Id, Resource1Id = keeper, Resource2Id = candidate, TotalScore = 99 });
        await db.SaveChangesAsync();

        int[] selected = wholeGroup ? [keeper, candidate] : [keeper];
        var input = new ReviewedResourceDeletionInput { Ids = selected, DeleteFiles = true,
            ComparisonGroups = [new(18, group.Id, keeper, selected)] };
        var preview = await Service.PreviewAsync(input, default);
        preview.SelectionChanged.Should().BeFalse();
        preview.Items.Should().HaveCount(selected.Length).And.OnlyContain(item => item.Action == "file");
        var outcome = await Service.ApplyAsync(input with {
            DeleteFiles = deleteFiles, Revision = deleteFiles ? preview.Revision : preview.RecordOnlyRevision
        }, default);
        outcome.DeletedIds.Should().BeEquivalentTo(selected);
        outcome.FailedIds.Should().BeEmpty();
        File.Exists(firstPath).Should().Be(!deleteFiles);
        File.Exists(secondPath).Should().Be(!(deleteFiles && wholeGroup));
        (await db.ResourcesV2.AnyAsync(r => r.Id == candidate)).Should().Be(!wholeGroup);
        (await db.ComparisonResultGroups.AnyAsync(g => g.Id == group.Id)).Should().BeFalse();
    }

    [TestMethod]
    public async Task RecordOnlyRevisionMatchesLegacyPreviewAndCannotAuthorizeDiskChanges()
    {
        var path = Path.Combine(_root, "resource");
        await File.WriteAllTextAsync(path, "original");
        var id = await Add(path);
        var protectedId = await Add(path);
        var missing = await Add(Path.Combine(_root, "offline"));
        const int absent = int.MaxValue;
        var input = new ReviewedResourceDeletionInput { Ids = [id, missing, absent], DeleteFiles = true };
        var preview = await Service.PreviewAsync(input, default);
        preview.Items.Select(i => i.Action).Should().BeEquivalentTo(["keep", "missing", "absent"]);
        var legacy = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(),
            new TestPolicy(_ => throw new AssertFailedException("Record-only operations must not inspect any files.")),
            _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var recordInput = input with { DeleteFiles = false };
        (await legacy.PreviewAsync(recordInput, default)).Revision.Should().Be(preview.RecordOnlyRevision);

        var wrongMode = await Service.ApplyAsync(input with { Revision = preview.RecordOnlyRevision }, default);
        wrongMode.ReviewChanged.Should().BeTrue();
        wrongMode.DeletedIds.Should().BeEmpty();
        var records = await legacy.ApplyAsync(recordInput with { Revision = preview.RecordOnlyRevision }, default);
        records.DeletedIds.Should().BeEquivalentTo(input.Ids);
        (await File.ReadAllTextAsync(path)).Should().Be("original");
        (await _services.GetRequiredService<IResourceService>().Get(protectedId)).Should().NotBeNull();
    }

    [TestMethod]
    public async Task ConfirmingAfterKeeperRemovalKeepsTheFormerCandidate()
    {
        int keeper = await Add(Path.Combine(_root, "keeper")), candidate = await Add(Path.Combine(_root, "candidate"));
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var group = new ComparisonResultGroupDbModel { PlanId = 18, MemberCount = 2 };
        db.ComparisonResultGroups.Add(group);
        await db.SaveChangesAsync();
        db.ComparisonResultGroupMembers.AddRange(
            new ComparisonResultGroupMemberDbModel { GroupId = group.Id, ResourceId = keeper, IsSuggestedPrimary = true },
            new ComparisonResultGroupMemberDbModel { GroupId = group.Id, ResourceId = candidate });
        await db.SaveChangesAsync();
        var input = new ReviewedResourceDeletionInput { Ids = [candidate],
            ComparisonGroups = [new(18, group.Id, keeper, [candidate])] };
        var preview = await Service.PreviewAsync(input, default);
        preview.SelectionChanged.Should().BeFalse();
        await db.ComparisonResultGroupMembers.Where(m => m.ResourceId == keeper).ExecuteDeleteAsync();
        var result = await Service.ApplyAsync(input with { Revision = preview.Revision }, default);
        result.SelectionChanged.Should().BeTrue();
        result.DeletedIds.Should().BeEmpty();
        (await db.ResourcesV2.AnyAsync(r => r.Id == candidate)).Should().BeTrue();
    }

    private sealed class TestPolicy(Action<string> check) : IUserStoragePolicy
    {
        public bool IsRestricted => false;
        public IReadOnlyList<UserStorageRoot> GetRoots(UserStoragePurpose purpose = UserStoragePurpose.UserFiles) => [];
        public bool IsPathAllowed(string path, UserStoragePurpose purpose = UserStoragePurpose.UserFiles) => true;
        public void EnsurePathAllowed(string path, UserStoragePurpose purpose = UserStoragePurpose.UserFiles) => check(path);
        public void EnsureTreeMutationAllowed(string path) => check(path);
    }

    [TestMethod]
    public async Task PartialDiskFailureKeepsAffectedRecordAndReportsOnlyConfirmedDeletions()
    {
        string a = Path.Combine(_root, "a"), b = Path.Combine(_root, "b");
        await File.WriteAllTextAsync(a, "delete"); await File.WriteAllTextAsync(b, "keep");
        int first = await Add(a), second = await Add(b);
        int visits = 0;
        var policy = new TestPolicy(path =>
        {
            if (path == b && ++visits == 3) throw new UnauthorizedAccessException();
        });
        var deletion = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(), policy,
            _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var input = new ReviewedResourceDeletionInput { Ids = [first, second], DeleteFiles = true };
        var review = await deletion.PreviewAsync(input, default);
        var result = await deletion.ApplyAsync(input with { Revision = review.Revision }, default);
        result.DeletedIds.Should().Equal(first);
        result.FailedIds.Should().Equal(second);
        File.Exists(a).Should().BeFalse(); File.Exists(b).Should().BeTrue();
        (await _services.GetRequiredService<IResourceService>().Get(second)).Should().NotBeNull();
    }

    [TestMethod]
    public async Task MetadataOnlyNeedsNoFilesystemValidationAndCannotDeleteMoveLockedRecords()
    {
        var path = Path.Combine(_root, "missing");
        int id = await Add(path);
        var guard = _services.GetRequiredService<ResourceMoveGuard>();
        guard.TryReserve("move", [id], [path], out _).Should().BeTrue();
        var deletion = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(),
            new TestPolicy(_ => throw new AssertFailedException()), guard, _services);
        var input = new ReviewedResourceDeletionInput { Ids = [id] };
        var locked = await deletion.PreviewAsync(input, default);
        locked.Items.Single().Action.Should().Be("locked");
        var result = await deletion.ApplyAsync(input with { Revision = locked.Revision }, default);
        result.FailedIds.Should().Equal(id);
        guard.Release("move");
        (await deletion.ApplyAsync(input with { Revision = locked.Revision }, default)).ReviewChanged.Should().BeTrue();
        var review = await deletion.PreviewAsync(input, default);
        (await deletion.ApplyAsync(input with { Revision = review.Revision }, default)).DeletedIds.Should().Equal(id);
    }

    [TestMethod]
    public async Task SymlinksAndRetainedAliasesProtectTheTarget()
    {
        if (OperatingSystem.IsWindows()) Assert.Inconclusive("Creating symlinks requires elevation on this host.");
        var real = Directory.CreateDirectory(Path.Combine(_root, "real")).FullName;
        var content = Path.Combine(real, "file");
        await File.WriteAllTextAsync(content, "keep");
        var alias = Directory.CreateSymbolicLink(Path.Combine(_root, "alias"), real);
        var retained = await Add(Path.Combine(alias.FullName, "file"));
        var id = await Add(real, false);
        var viaAlias = await Service.PreviewAsync(new() { Ids = [id], DeleteFiles = true }, default);
        viaAlias.Items.Single().Action.Should().Be("keep");
        var link = await Add(alias.FullName, false);
        var selected = new ReviewedResourceDeletionInput { Ids = [id, link, retained], DeleteFiles = true };
        (await Service.PreviewAsync(selected, default)).Items.Single(x => x.Id == link).Action.Should().Be("keep");
        (await File.ReadAllTextAsync(content)).Should().Be("keep");
    }
}
