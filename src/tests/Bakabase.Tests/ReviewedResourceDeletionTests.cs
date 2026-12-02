using System;
using System.IO;
using System.Collections.Generic;
using System.ComponentModel;
using System.Text.Json;
using Bakabase.Abstractions.Exceptions;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.InsideWorld.Business;
using Bakabase.Modules.Comparison.Models.Db;
using Bakabase.Modules.Comparison.Abstractions.Services;
using Bakabase.Modules.Comparison.Models.Domain.Constants;
using Bakabase.Abstractions.Models.Domain.Constants;
using Bootstrap.Components.Tasks;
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
    public async Task DirectFileConfirmationUsesNewDatabaseOwnersWithoutRequiringAnotherReview()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "directory")).FullName;
        var file = Path.Combine(dir, "a.bin");
        await File.WriteAllTextAsync(file, "one");
        int id = await Add(dir, false);
        var input = new ReviewedResourceDeletionInput { Ids = [id] };
        var review = await Service.PreviewAsync(input, default);
        await Add(file);
        var result = await Service.ApplyAsync(input with { DeleteFiles = true, Revision = review.DirectFileRevision }, default);
        result.ReviewChanged.Should().BeFalse();
        result.DeletedIds.Should().Equal(id);
        result.KeptFiles!.Single().Reason.Should().Be("shared");
        File.Exists(file).Should().BeTrue();
    }

    [TestMethod]
    public async Task OneRecordPreviewAuthorizesCurrentDirectoryContentsWithoutInventoryingThem()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "folder")).FullName;
        int id = await Add(dir, false);
        var input = new ReviewedResourceDeletionInput {Ids = [id]};
        var review = await Service.PreviewAsync(input, default);
        await File.WriteAllTextAsync(Path.Combine(dir, "new-after-opening"), "also selected by directory");
        var result = await Service.ApplyAsync(input with {DeleteFiles = true, Revision = review.DirectFileRevision}, default);
        result.DeletedIds.Should().Equal(id);
        result.ReviewChanged.Should().BeFalse();
        Directory.Exists(dir).Should().BeFalse();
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
        var input = new ReviewedResourceDeletionInput { Ids = selected,
            ComparisonGroups = [new(18, group.Id, keeper, selected)] };
        var preview = await Service.PreviewAsync(input, default);
        preview.SelectionChanged.Should().BeFalse();
        preview.Items.Should().HaveCount(selected.Length).And.OnlyContain(item => item.Action == "record");
        var outcome = await Service.ApplyAsync(input with {
            DeleteFiles = deleteFiles, Revision = deleteFiles ? preview.DirectFileRevision : preview.Revision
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
        var legacy = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(),
            new TestPolicy(_ => throw new AssertFailedException("Record-only operations must not inspect any files.")),
            _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var preview = await legacy.PreviewAsync(input, default);
        // A legacy disk preview reports the stored type without asking whether that file still exists.
        preview.Items.Select(i => i.Action).Should().BeEquivalentTo(["keep", "file", "absent"]);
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
    public async Task DirectFileTokenCannotBeReusedAfterAPathOrRecordedTypeChange()
    {
        var path = Path.Combine(_root, "book");
        await File.WriteAllTextAsync(path, "book");
        var id = await Add(path);
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var input = new ReviewedResourceDeletionInput {Ids = [id]};
        var review = await Service.PreviewAsync(input, default);
        await db.ResourcesV2.Where(r => r.Id == id).ExecuteUpdateAsync(s => s.SetProperty(r => r.IsFile, false));
        var files = input with {DeleteFiles = true, Revision = review.DirectFileRevision};
        (await Service.ApplyAsync(files, default)).ReviewChanged.Should().BeTrue();
        await db.ResourcesV2.Where(r => r.Id == id).ExecuteUpdateAsync(s => s.SetProperty(r => r.IsFile, true)
            .SetProperty(r => r.Path, path + ".other"));
        (await Service.ApplyAsync(files, default)).ReviewChanged.Should().BeTrue();
        File.Exists(path).Should().BeTrue();
    }

    [TestMethod]
    [DataRow(true)]
    [DataRow(false)]
    public async Task ConflictingSelectedTypesKeepThePathRegardlessOfRecordOrder(bool firstIsFile)
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "shared-name")).FullName;
        var content = Path.Combine(dir, "keep");
        await File.WriteAllTextAsync(content, "untouched");
        var first = await Add(dir, firstIsFile);
        var second = await Add(dir, !firstIsFile);
        var input = new ReviewedResourceDeletionInput {Ids = [first, second]};
        var preview = await Service.PreviewAsync(input, default);
        var result = await Service.ApplyAsync(input with {DeleteFiles = true, Revision = preview.DirectFileRevision}, default);
        result.DeletedIds.Should().BeEquivalentTo(input.Ids);
        result.KeptFiles.Should().HaveCount(2).And.OnlyContain(item => item.Reason == "conflictingTypes");
        (await File.ReadAllTextAsync(content)).Should().Be("untouched");
    }

    [TestMethod]
    public async Task SingleCallBulkDeleteRefusesAllWhenOneFileIsShared()
    {
        var shared = Path.Combine(_root, "shared");
        var independent = Path.Combine(_root, "independent");
        await File.WriteAllTextAsync(shared, "s");
        await File.WriteAllTextAsync(independent, "i");
        var owned = await Add(independent);
        var duplicate = await Add(shared);
        await Add(shared);
        var result = await Service.DeleteBulkFilesAsync([owned, duplicate], default);
        result.KeptFiles!.Single().Id.Should().Be(duplicate);
        result.DeletedIds.Should().BeEmpty();
        File.Exists(independent).Should().BeTrue();
        (await Service.DeleteBulkFilesAsync([owned], default)).DeletedIds.Should().Equal(owned);
        File.Exists(independent).Should().BeFalse();
    }

    [TestMethod]
    [DataRow(false)]
    [DataRow(true)]
    public async Task RemovingASelectedHardLinkLeavesTheOtherNamedEntryIntact(bool selectDirectory)
    {
        var album = Directory.CreateDirectory(Path.Combine(_root, "album")).FullName;
        var selected = Path.Combine(album, "source");
        var retained = Path.Combine(_root, "alias");
        await File.WriteAllTextAsync(selected, "two names");
        if (OperatingSystem.IsWindows()) Assert.IsTrue(LinkWindows(retained, selected, IntPtr.Zero));
        else Assert.AreEqual(0, LinkUnix(selected, retained));
        var id = await Add(selectDirectory ? album : selected, file: !selectDirectory);
        await Add(retained);
        var input = new ReviewedResourceDeletionInput {Ids = [id]};
        var preview = await Service.PreviewAsync(input, default);
        (await Service.ApplyAsync(input with {DeleteFiles = true, Revision = preview.DirectFileRevision}, default)).DeletedIds.Should().Equal(id);
        File.Exists(selected).Should().BeFalse();
        (await File.ReadAllTextAsync(retained)).Should().Be("two names");
    }

    [DllImport("kernel32.dll", EntryPoint = "CreateHardLinkW", CharSet = CharSet.Unicode)]
    private static extern bool LinkWindows(string target, string source, IntPtr reserved);
    [DllImport("libc", EntryPoint = "link")]
    private static extern int LinkUnix(string source, string target);

    [TestMethod]
    public async Task PartialDiskFailureKeepsAffectedRecordAndReportsOnlyConfirmedDeletions()
    {
        string a = Path.Combine(_root, "a"), b = Path.Combine(_root, "b");
        await File.WriteAllTextAsync(a, "delete"); await File.WriteAllTextAsync(b, "keep");
        int first = await Add(a), second = await Add(b);
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var policy = new TestPolicy(path =>
        {
            if (path == b && db.Database.CurrentTransaction != null) throw new UnauthorizedAccessException();
        });
        var deletion = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(), policy,
            _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var input = new ReviewedResourceDeletionInput { Ids = [first, second], DeleteFiles = true };
        var review = await deletion.PreviewAsync(input, default);
        var result = await deletion.ApplyAsync(input with { Revision = review.Revision }, default);
        result.DeletedIds.Should().Equal(first);
        result.FailedIds.Should().Equal(second);
        result.FailedItems!.Single().Reason.Should().Be("permissionDenied");
        File.Exists(a).Should().BeFalse(); File.Exists(b).Should().BeTrue();
        (await _services.GetRequiredService<IResourceService>().Get(second)).Should().NotBeNull();
    }

    [TestMethod]
    [DataRow("none")]
    [DataRow("io")]
    [DataRow("entry-point")]
    [DataRow("library")]
    [DataRow("image")]
    public async Task DeleteEightComparisonCandidatesCommitsOnlySuccessfulDiskRemovals(string fault)
    {
        var rows = new List<ResourceDbModel>();
        var keep = Directory.CreateDirectory(Path.Combine(_root, "keep")).FullName;
        var drop = Directory.CreateDirectory(Path.Combine(_root, "drop")).FullName;
        for (var i = 0; i < 8; i++)
        {
            var name = $"Album{i}";
            foreach (var side in new[] {keep, drop})
            {
                var path = Path.Combine(side, name);
                // The success case removes eight directories. Failure cases mix files and directories,
                // including a successful file before the failing fourth candidate.
                var isFile = fault != "none" && i % 2 == 0;
                if (isFile) File.WriteAllText(path, name);
                else File.WriteAllText(Path.Combine(Directory.CreateDirectory(path).FullName, "page.txt"), name);
                rows.Add(new ResourceDbModel {Path = path, IsFile = isFile});
            }
        }

        var resources = _services.GetRequiredService<IResourceService>();
        var records = (await resources.AddAll(rows)).ToDictionary(r => r.Id);
        var comparison = _services.GetRequiredService<IComparisonService>();
        var plan = await comparison.CreatePlanAsync(new() {
            Name = "Matching albums", Threshold = 100,
            Rules = [new() {PropertyPool = PropertyPool.Internal, PropertyId = (int)InternalProperty.Filename,
                Mode = ComparisonMode.StrictEqual, Weight = 1}]
        });
        await comparison.ExecuteComparisonAsync(plan.Id, (_, _) => Task.CompletedTask, new PauseToken(), default);
        var groups = (await comparison.SearchResultGroupsAsync(plan.Id, new())).Data!;
        groups.Should().HaveCount(8);
        var guards = groups.Select(group =>
        {
            var members = group.Members!.Select(m => records[m.ResourceId]).ToArray();
            members.Should().HaveCount(2);
            var keeper = members.Single(r => Path.GetDirectoryName(r.Path) == keep).Id;
            var candidate = members.Single(r => r.Id != keeper).Id;
            return new ResourceDeletionComparisonGroup(plan.Id, group.Id, keeper, [candidate]);
        }).ToArray();
        var ids = guards.SelectMany(g => g.ResourceIds).ToArray();
        var failingPath = Path.Combine(drop, "Album3");
        var policy = new TestPolicy(path =>
        {
            if (path != failingPath || fault == "none") return;
            throw fault switch {
                "io" => new IOException("Directory is busy."),
                "entry-point" => new EntryPointNotFoundException("Directory entry point unavailable."),
                "library" => new DllNotFoundException("Directory library unavailable."),
                "image" => new BadImageFormatException("Incompatible directory library."),
                _ => new AssertFailedException()
            };
        });
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var service = new ReviewedResourceDeletion(db, policy, _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var input = new ReviewedResourceDeletionInput {Ids = ids, ComparisonGroups = guards};
        var review = await service.PreviewAsync(input, default);
        review.Items.Should().HaveCount(8);
        var outcome = await service.ApplyAsync(input with {DeleteFiles = true, Revision = review.DirectFileRevision}, default);

        var failures = ids.Where(id => fault != "none" && records[id].Path == failingPath).ToArray();
        outcome.FailedIds.Should().BeEquivalentTo(failures);
        if (failures.Length == 0) outcome.FailedItems.Should().BeNullOrEmpty();
        else
        {
            var detail = outcome.FailedItems!.Single();
            detail.Id.Should().Be(failures[0]);
            detail.Reason.Should().Be(fault == "io" ? "ioError" : "unsupported");
        }
        outcome.DeletedIds.Should().BeEquivalentTo(ids.Except(failures));
        var survivors = guards.Select(g => g.KeeperResourceId).Concat(failures).ToHashSet();
        (await db.ResourcesV2.Select(r => r.Id).ToArrayAsync()).Should().BeEquivalentTo(survivors);
        foreach (var (id, row) in records) Path.Exists(row.Path).Should().Be(survivors.Contains(id));
        var remaining = (await comparison.SearchResultGroupsAsync(plan.Id, new())).Data!;
        remaining.Select(g => g.Id).Should().BeEquivalentTo(guards.Where(g => g.ResourceIds.Intersect(failures).Any()).Select(g => g.GroupId));
    }

    [TestMethod]
    [DataRow(1, 1, 5, "permissionDenied")]
    [DataRow(13, 13, 5, "permissionDenied")]
    [DataRow(30, 30, 19, "readOnly")]
    [DataRow(16, 16, 32, "inUse")]
    [DataRow(39, 66, 145, "directoryNotEmpty")]
    public void NativeReasonsExposeOnlyTheCodeAndSystemText(int linux, int mac, int windows, string expected)
    {
        var code = OperatingSystem.IsWindows() ? windows : OperatingSystem.IsMacOS() ? mac : linux;
        var detail = ResourceDeletionErrors.Describe(12, new ResourceDeletionPathException("ioError", "rmdir",
            new Win32Exception(code, "sensitive-path-from-a-provider")));
        detail.Id.Should().Be(12);
        detail.Reason.Should().Be(expected);
        detail.Operation.Should().Be("rmdir");
        detail.NativeCode.Should().Be(code);
        detail.NativeDomain.Should().Be(OperatingSystem.IsWindows() ? "win32" : "errno");
        detail.NativeMessage.Should().Be(new Win32Exception(code).Message);
        JsonSerializer.Serialize(detail).Should().NotContain("sensitive-path-from-a-provider");
    }

    [TestMethod]
    public async Task ExistingComparisonGroupRemovesRecordsForGenuinelyAbsentFilesAndDirectoriesOnHealthyStorage()
    {
        var mount = Directory.CreateDirectory(Path.Combine(_root, "mounted")).FullName;
        var app = Directory.CreateDirectory(Path.Combine(_root, "data")).FullName;
        var kept = Path.Combine(mount, "keeper");
        var file = Path.Combine(mount, "book.jpg");
        var directory = Path.Combine(mount, "album");
        File.WriteAllText(kept, "keeper");
        File.WriteAllText(file, "gone");
        Directory.CreateDirectory(directory);
        int keeper = await Add(kept), fileId = await Add(file), directoryId = await Add(directory, false);
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var group = new ComparisonResultGroupDbModel { PlanId = 34, MemberCount = 3 };
        db.ComparisonResultGroups.Add(group);
        await db.SaveChangesAsync();
        foreach (var id in new[]{keeper, fileId, directoryId})
            db.ComparisonResultGroupMembers.Add(new() {GroupId = group.Id, ResourceId = id, IsSuggestedPrimary = id == keeper});
        foreach (var id in new[]{fileId, directoryId})
            db.ComparisonResultPairs.Add(new() {GroupId = group.Id, Resource1Id = keeper, Resource2Id = id, TotalScore = 99});
        await db.SaveChangesAsync();

        File.Delete(file);
        Directory.Delete(directory);
        var mountInfo = "1 0 0:1 / / rw - overlay overlay rw\n2 1 8:1 /source " +
            mount.Replace(" ", "\\040") + " rw - virtiofs virtiofs rw";
        var policy = new UserStoragePolicy(!OperatingSystem.IsWindows(), () => mountInfo, () => app, () => null);
        policy.IsPathAllowed(file).Should().BeTrue();
        policy.IsPathAllowed(directory).Should().BeTrue();
        var deletion = new ReviewedResourceDeletion(db, policy, _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var input = new ReviewedResourceDeletionInput {Ids = [fileId, directoryId],
            ComparisonGroups = [new(group.PlanId, group.Id, keeper, [fileId, directoryId])]};
        var preview = await deletion.PreviewAsync(input, default);
        var result = await deletion.ApplyAsync(input with {DeleteFiles = true, Revision = preview.DirectFileRevision}, default);
        result.SelectionChanged.Should().BeFalse();
        result.ReviewChanged.Should().BeFalse();
        result.FailedIds.Should().BeEmpty();
        result.FailedItems.Should().BeNullOrEmpty();
        result.DeletedIds.Should().BeEquivalentTo(input.Ids);
        (await db.ResourcesV2.Select(r => r.Id).ToArrayAsync()).Should().Equal(keeper);
        (await db.ComparisonResultGroups.AnyAsync(g => g.Id == group.Id)).Should().BeFalse();
        File.ReadAllText(kept).Should().Be("keeper");
    }

    [TestMethod]
    public async Task FailedRecordCanBeExplicitlyRemovedWithoutFilesAfterItsOriginalGroupSplits()
    {
        var keeperPath = Path.Combine(_root, "keeper");
        var bridgePath = Path.Combine(_root, "bridge");
        var waiting = Directory.CreateDirectory(Path.Combine(_root, "waiting")).FullName;
        File.WriteAllText(keeperPath, "keep");
        File.WriteAllText(bridgePath, "selected");
        var marker = Path.Combine(waiting, ".smbdeleteAAA12344.4");
        File.WriteAllText(marker, "untouched by record-only action");
        int keeper = await Add(keeperPath), bridge = await Add(bridgePath), pending = await Add(waiting, false);
        var db = _services.GetRequiredService<BakabaseDbContext>();
        var group = new ComparisonResultGroupDbModel {PlanId = 44, MemberCount = 3};
        db.ComparisonResultGroups.Add(group);
        await db.SaveChangesAsync();
        foreach (var id in new[]{keeper, bridge, pending})
            db.ComparisonResultGroupMembers.Add(new() {GroupId = group.Id, ResourceId = id, IsSuggestedPrimary = id == keeper});
        db.ComparisonResultPairs.AddRange(
            new ComparisonResultPairDbModel {GroupId = group.Id, Resource1Id = keeper, Resource2Id = bridge},
            new ComparisonResultPairDbModel {GroupId = group.Id, Resource1Id = bridge, Resource2Id = pending});
        await db.SaveChangesAsync();

        var input = new ReviewedResourceDeletionInput {Ids = [bridge, pending],
            ComparisonGroups = [new(group.PlanId, group.Id, keeper, [bridge, pending])]};
        var deletion = new ReviewedResourceDeletion(db, new TestPolicy(path =>
        {
            if (path == waiting) throw new ResourceDeletionPathException("pendingShareDelete", "rmdir");
        }), _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var preview = await deletion.PreviewAsync(input, default);
        var partial = await deletion.ApplyAsync(input with {DeleteFiles = true, Revision = preview.DirectFileRevision}, default);
        partial.DeletedIds.Should().Equal(bridge);
        partial.FailedIds.Should().Equal(pending);
        partial.FailedItems!.Single().Reason.Should().Be("pendingShareDelete");
        Assert.IsFalse(await db.ComparisonResultGroups.AnyAsync(g => g.Id == group.Id));

        var guardedRetry = new ReviewedResourceDeletionInput {Ids = partial.FailedIds,
            ComparisonGroups = [new(group.PlanId, group.Id, keeper, partial.FailedIds)]};
        (await deletion.PreviewAsync(guardedRetry, default)).SelectionChanged.Should().BeTrue();
        var recordOnly = new ReviewedResourceDeletionInput {Ids = partial.FailedIds};
        var fresh = await deletion.PreviewAsync(recordOnly, default);
        fresh.Items.Single().Path.Should().Be(waiting);
        var removed = await deletion.ApplyAsync(recordOnly with {Revision = fresh.Revision}, default);
        removed.DeletedIds.Should().Equal(pending);
        removed.FailedIds.Should().BeEmpty();
        File.Exists(marker).Should().BeTrue();
        (await db.ResourcesV2.Select(r => r.Id).ToListAsync()).Should().Equal(keeper);
        File.Exists(keeperPath).Should().BeTrue();
    }

    [TestMethod]
    public void AConfirmedShareTombstoneKeepsItsClassifiedCauseAndNativeError()
    {
        var code = OperatingSystem.IsWindows() ? 145 : OperatingSystem.IsMacOS() ? 66 : 39;
        var detail = ResourceDeletionErrors.Describe(123, new ResourceDeletionPathException("pendingShareDelete", "rmdir",
            new Win32Exception(code)));
        detail.Reason.Should().Be("pendingShareDelete");
        detail.Operation.Should().Be("rmdir");
        detail.NativeCode.Should().Be(code);
    }

    [TestMethod]
    public async Task FailureOfContainingDirectoryReturnsTheSameReasonForEachAffectedRecord()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "unavailable")).FullName;
        var file = Path.Combine(dir, "photo");
        File.WriteAllText(file, "kept");
        var directoryId = await Add(dir, false);
        var fileId = await Add(file);
        var policy = new TestPolicy(_ => throw new UserStoragePathException("private-other-mount", mountUnavailable: true));
        var deletion = new ReviewedResourceDeletion(_services.GetRequiredService<BakabaseDbContext>(), policy,
            _services.GetRequiredService<ResourceMoveGuard>(), _services);
        var input = new ReviewedResourceDeletionInput {Ids = [directoryId, fileId]};
        var review = await deletion.PreviewAsync(input, default);
        var outcome = await deletion.ApplyAsync(input with {DeleteFiles = true, Revision = review.DirectFileRevision}, default);
        outcome.DeletedIds.Should().BeEmpty();
        outcome.FailedIds.Should().BeEquivalentTo(input.Ids);
        outcome.FailedItems!.Select(f => f.Id).Should().BeEquivalentTo(input.Ids);
        outcome.FailedItems.Should().OnlyContain(item => item.Reason == "storageUnavailable" && item.Operation == "checkStorage");
        JsonSerializer.Serialize(outcome).Should().NotContain("private-other-mount");
        File.Exists(file).Should().BeTrue();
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
        result.FailedItems!.Single().Reason.Should().Be("locked");
        guard.Release("move");
        (await deletion.ApplyAsync(input with { Revision = locked.Revision }, default)).ReviewChanged.Should().BeTrue();
        var review = await deletion.PreviewAsync(input, default);
        (await deletion.ApplyAsync(input with { Revision = review.Revision }, default)).DeletedIds.Should().Equal(id);
    }

    [TestMethod]
    public async Task DirectDeletionDoesNotFollowASymlinkedParentToUserFiles()
    {
        if (OperatingSystem.IsWindows()) Assert.Inconclusive("Creating symlinks requires elevation on this host.");
        var real = Directory.CreateDirectory(Path.Combine(_root, "real")).FullName;
        var content = Path.Combine(real, "file");
        await File.WriteAllTextAsync(content, "keep");
        var alias = Directory.CreateSymbolicLink(Path.Combine(_root, "alias"), real);
        var id = await Add(Path.Combine(alias.FullName, "file"));
        var input = new ReviewedResourceDeletionInput {Ids = [id]};
        var preview = await Service.PreviewAsync(input, default);
        var result = await Service.ApplyAsync(input with {DeleteFiles = true, Revision = preview.DirectFileRevision}, default);
        result.FailedIds.Should().Equal(id);
        (await File.ReadAllTextAsync(content)).Should().Be("keep");
    }
}
