using Bakabase.Abstractions.Components.FileSystem;
using Bakabase.Abstractions.Components.ResourceMove;
using Bakabase.Modules.Acquisition.Renaming;

namespace Bakabase.Modules.Acquisition.Tests;

[TestClass]
public sealed class ResourceNamingTests
{
    private string _root = null!;
    private string _temp = null!;
    private ResourceNamingPlanStore _store = null!;
    private readonly Library _library = new();
    private readonly Provider _provider = new();
    private readonly ResourceMoveGuard _reservations = new();
    private ResourceNamingService Service => new([_provider], _store, new UserStoragePolicy(false), _library, _reservations);
    private sealed class Library : IResourceNamingLibrary
    {
        public List<ResourceNamingBinding> Bindings { get; } = [];
        public List<string> Roots { get; } = [];
        public Task<IReadOnlyCollection<string>> GetRootPathsAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyCollection<string>>(Roots);
        public Task<IReadOnlyList<ResourceNamingBinding>> GetBindingsAsync(CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<ResourceNamingBinding>>(Bindings);
        public Task<string> QueueRenameAsync(int id, string expectedSource, string destinationParent, string name, string requestId) =>
            Task.FromResult("move-" + id);
    }
    private sealed class Provider : IResourceNamingProvider
    {
        public string Id => "fake";
        public string? ReviewNameChangeReason { get; set; }
        public ResourceNamingSuggestion? Work { get; set; }
        public IReadOnlyList<ResourceNamingSuggestion> Loose { get; set; } = [];
        public Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestLooseAsync(string directoryName, IReadOnlyList<string> files, CancellationToken ct) =>
            Task.FromResult(Loose);
        public Task<IReadOnlyList<ResourceNamingSuggestion>> SuggestAsync(ResourceNamingEntry entry, bool useAi, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<ResourceNamingSuggestion>>(Work != null ? [Work] : entry.Name == "Pack"
                ? [new(["S01"], "作品", "中文", ["S01"], "https://example.org/1", null),
                   new(["S02"], "続編", null, [], "https://example.org/2", null)]
                : [new([""], "映画", null, entry.Name.Contains("720p") ? ["720p"] : entry.Name.EndsWith(".mkv") ? ["1080p"] : [],
                    "https://example.org/3", null, WorkId: "3", IsCompanion: entry.Name.EndsWith(".ass"),
                    ReviewNameChangeReason: ReviewNameChangeReason)]);
    }

    [TestInitialize]
    public void SetUp()
    {
        _temp = Directory.CreateTempSubdirectory("resource-naming-").FullName;
        _root = Directory.CreateDirectory(Path.Combine(_temp, "library")).FullName;
        _store = new(Path.Combine(_temp, "journal"));
    }

    [TestCleanup]
    public void TearDown()
    {
        _store.Dispose();
        Directory.Delete(_temp, true);
    }

    private Task<ResourceNamingPreview> Preview() => Service.PreviewAsync(new(_root, "fake", false, true), default);
    private Task<ResourceNamingResult> Apply(ResourceNamingPreview plan, params ResourceNamingSelection[] items) =>
        Service.ApplyAsync(new(_root, plan.PlanId, items), default);

    [TestMethod]
    public async Task LooseOfficialSuggestionsAreReviewOnlyAndNeverClaimForeignOrManagedFiles()
    {
        Put("one.mkv");
        Put("two.mkv");
        Put("other/untouched.txt");
        ResourceNamingSuggestion Part(string source, int season) => new([source], "作品" + season, null, [], "https://example.org/official",
            "RN_EPISODE_GUIDE", WorkId: "same-raw", EpisodeGuide: new("作品", season, null, null,
                [new(source, 1, null, "season", "https://example.org/official")]));
        _provider.Loose = [Part("one.mkv", 1), Part("two.mkv", 2)];
        var plan = await Preview();
        var official = plan.Items.Where(i => i.EpisodeGuide != null).ToArray();
        Assert.AreEqual(2, official.Length);
        Assert.IsTrue(official.All(i => i.Status == "review" && i.Sources.Single() == i.EpisodeGuide!.Episodes.Single().Source));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "one.mkv")));
        _library.Bindings.Add(new(5, Path.Combine(_root, "two.mkv")));
        Assert.AreEqual("blocked", (await Preview()).Items.Single(i => i.EpisodeGuide?.Season == 2).Status);
        _provider.Loose = [Part("../foreign", 2)];
        await Assert.ThrowsExactlyAsync<InvalidDataException>(Preview);
    }

    [TestMethod]
    public async Task NestedSeasonEvidenceCannotSplitAWholeLibraryRoot()
    {
        Put("Release/Subs/a.mkv");
        _provider.Work = new(["Subs/a.mkv"], "作品", null, [], null, "RN_EPISODE_GUIDE",
            EpisodeGuide: new("作品", 2, null, null, [new("Subs/a.mkv", 1, 13, "absolute", "https://example.org/official")]),
            RequiresUnboundEntry: true);
        var plan = await Preview();
        Assert.AreEqual("Release/Subs/a.mkv", plan.Items.Single().EpisodeGuide!.Episodes.Single().Source);
        _library.Roots.Add(Path.Combine(_root, "Release"));
        Assert.AreEqual("RN_MANAGED", (await Preview()).Items.Single().Note);
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            Apply(plan, new ResourceNamingSelection(plan.Items.Single().Id, "第二季")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "Release/Subs/a.mkv")));
    }

    private void Put(string relative)
    {
        var file = Path.Combine(_root, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        File.WriteAllText(file, relative);
    }

    private Task<ResourceNamingRegroupResult> Regroup(ResourceNamingPreview plan, string[] groups,
        ResourceNamingAssignment[]? assignments = null) =>
        Service.RegroupAsync(new(_root, plan.PlanId, groups, assignments), default);

    [TestMethod]
    public async Task ManualRegroupKeepsStructureAndCanReassignFilesPreviouslyLeftInPlace()
    {
        foreach (var file in new[] {"Pack/S01/01.mkv", "Pack/S01/02.mkv", "Pack/S01/Subs/01.zh.ass",
                     "Pack/S01/booklet.txt", "Pack/S02/Subs/02.zh.ass", "unrelated/other.mkv"}) Put(file);
        var original = await Preview();
        var ids = original.Items.Where(i => i.Sources[0].StartsWith("Pack/", StringComparison.Ordinal)).Select(i => i.Id).ToArray();
        Assert.AreEqual(2, ids.Length);
        var inspect = await Regroup(original, ids);
        Assert.IsNull(inspect.Preview);
        Assert.AreEqual(5, inspect.Members.Count);
        Assert.AreEqual("Subs/02.zh.ass", inspect.Members.Single(m => m.Source.Contains("02.zh")).RelativePath);
        var assignments = inspect.Members.Select(m => new ResourceNamingAssignment(m.Source,
            m.Source.EndsWith("txt") ? null : m.Source.Contains("02") ? "Season 2" : "Season 1")).ToArray();
        var manual = (await Regroup(original, ids, assignments)).Preview!;
        Assert.AreNotEqual(original.PlanId, manual.PlanId);
        Assert.AreEqual(original.Items.Single(i => i.Sources[0] == "unrelated").Id,
            manual.Items.Single(i => i.Sources[0] == "unrelated").Id);
        var keep = manual.Items.Single(i => i.Note == "RN_KEEP");
        Assert.IsTrue(keep.CanRegroup);
        Assert.AreEqual("blocked", keep.Status);
        var choices = await Regroup(manual, [keep.Id]);
        var edited = (await Regroup(manual, [keep.Id], [new(choices.Members.Single().Source, "Booklets")])).Preview!;
        Assert.IsTrue(edited.Items.Any(i => i.SuggestedName == "Booklets"));
        await Assert.ThrowsExactlyAsync<ArgumentException>(() => Apply(manual, new ResourceNamingSelection(keep.Id, "Invalid")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "Pack/S01/02.mkv")));
        Assert.IsFalse(Directory.Exists(Path.Combine(_root, "Season 2")));
        Assert.IsTrue((await Apply(manual, manual.Items.Where(i => i.Note == "RN_MANUAL")
            .Select(i => new ResourceNamingSelection(i.Id, i.SuggestedName!)).ToArray())).Items.All(i => i.Success));
        Assert.AreEqual("Pack/S01/02.mkv", File.ReadAllText(Path.Combine(_root, "Season 2/02.mkv")));
        Assert.AreEqual("Pack/S02/Subs/02.zh.ass", File.ReadAllText(Path.Combine(_root, "Season 2/Subs/02.zh.ass")));
        Assert.AreEqual("Pack/S01/Subs/01.zh.ass", File.ReadAllText(Path.Combine(_root, "Season 1/Subs/01.zh.ass")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "Pack/S01/booklet.txt")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "unrelated/other.mkv")));
    }

    [TestMethod]
    public async Task ExistingDirectoryAcceptsOnlyAuthorizedAdditionsAndNeverOverwritesAFile()
    {
        Put("Existing/01.mkv");
        Put("Incoming/02.mkv");
        Put("Unselected/other.mkv");
        var original = await Preview();
        var ids = original.Items.Where(i => i.Sources[0] != "Unselected").Select(i => i.Id).ToArray();
        var members = (await Regroup(original, ids)).Members;
        var unauthorized = await Assert.ThrowsExactlyAsync<ArgumentException>(() => Regroup(original, ids,
            members.Select(m => new ResourceNamingAssignment(m.Source, "Unselected")).ToArray()));
        Assert.AreEqual("RN_COLLISION", unauthorized.Message);
        var manual = (await Regroup(original, ids, members.Select(m => new ResourceNamingAssignment(m.Source, "Existing")).ToArray())).Preview!;
        var row = manual.Items.Single(i => i.Note == "RN_MANUAL");
        Assert.IsTrue((await Apply(manual, new ResourceNamingSelection(row.Id, "Existing"))).Items.Single().Success);
        Assert.AreEqual("Existing/01.mkv", File.ReadAllText(Path.Combine(_root, "Existing/01.mkv")));
        Assert.AreEqual("Incoming/02.mkv", File.ReadAllText(Path.Combine(_root, "Existing/02.mkv")));

        Put("Incoming/01.mkv");
        original = await Preview();
        ids = original.Items.Where(i => i.Sources[0] != "Unselected").Select(i => i.Id).ToArray();
        members = (await Regroup(original, ids)).Members;
        // Even a retained file with no incoming move protects its original destination.
        var collision = await Assert.ThrowsExactlyAsync<ArgumentException>(() => Regroup(original, ids,
            members.Select(m => new ResourceNamingAssignment(m.Source, m.Source.StartsWith("Existing/") ? null : "Existing")).ToArray()));
        Assert.AreEqual("RN_DESTINATION", collision.Message);
        Assert.AreEqual("Existing/01.mkv", File.ReadAllText(Path.Combine(_root, "Existing/01.mkv")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "Incoming/01.mkv")));
    }

    [TestMethod]
    public async Task RevisedPlansRejectStaleMembersForgedSourcesAndLibraryBindings()
    {
        Put("Release/01.mkv");
        Put("Release/02.mkv");
        var plan = await Preview();
        var source = plan.Items.Single().Id;
        var members = (await Regroup(plan, [source])).Members;
        foreach (var invalid in new ResourceNamingAssignment[][]
                 {
                     [new(members[0].Source, "A")],
                     [new(members[0].Source, "A"), new(members[0].Source, null)],
                     [new(members[0].Source, "A"), new("../../foreign", null)],
                     [new(members[0].Source, "../escape"), new(members[1].Source, null)]
                 })
            await Assert.ThrowsExactlyAsync<ArgumentException>(() => Regroup(plan, [source], invalid));
        var assigned = members.Select(m => new ResourceNamingAssignment(m.Source, "Target")).ToArray();
        var revised = (await Regroup(plan, [source], assigned)).Preview!;
        _library.Roots.Add(Path.Combine(_root, "Release"));
        // An assigned library root cannot be edited as a whole.
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => Regroup(plan, [source]));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => Apply(revised,
            new ResourceNamingSelection(revised.Items.Single().Id, "Target")));
        Assert.IsFalse((await Preview()).Items.Single().CanRegroup);
        _library.Roots.Clear();
        _library.Bindings.Add(new(99, Path.Combine(_root, "Release")));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => Apply(revised,
            new ResourceNamingSelection(revised.Items.Single().Id, "Target")));
        _library.Bindings.Clear();
        Put("Release/03.mkv");
        await Assert.ThrowsExactlyAsync<IOException>(() => Regroup(plan, [source], assigned));
        await Assert.ThrowsExactlyAsync<IOException>(() => Apply(revised, new ResourceNamingSelection(revised.Items.Single().Id, "Target")));
        Assert.IsFalse(Directory.Exists(Path.Combine(_root, "Target")));
    }

    [TestMethod]
    public async Task ManualAssignmentRechecksReservationsAndTheContentsOfAnEmptyExistingDestination()
    {
        Directory.CreateDirectory(Path.Combine(_root, "Empty"));
        Put("Incoming/Subs/episode.zh.ass");
        var plan = await Preview();
        var groups = plan.Items.Select(i => i.Id).ToArray();
        Assert.IsTrue(_reservations.TryReserve("other-task", [], [Path.Combine(_root, "Incoming")], out _));
        var busy = await Assert.ThrowsExactlyAsync<InvalidOperationException>(() => Regroup(plan, groups));
        Assert.AreEqual("RN_BUSY", busy.Message);
        _reservations.Release("other-task");
        var member = (await Regroup(plan, groups)).Members.Single();
        var manual = (await Regroup(plan, groups, [new(member.Source, "Empty")])).Preview!;
        Put("Empty/newly-created.txt");
        await Assert.ThrowsExactlyAsync<IOException>(() => Apply(manual, new ResourceNamingSelection(manual.Items.Single().Id, "Empty")));
        Assert.IsFalse(File.Exists(Path.Combine(_root, "Empty/Subs/episode.zh.ass")));
        Assert.IsTrue(File.Exists(Path.Combine(_root, "Incoming/Subs/episode.zh.ass")));
    }

    [TestMethod]
    public async Task OrderedFieldsOfficialTranslationsAndOptionalLabelsRenderWithoutStraySeparators()
    {
        Directory.CreateDirectory(Path.Combine(_root, "Release"));
        _provider.Work = new([""], "原名", "旧中文", ["2020", "S02", "1080p", "AVC"], "evidence", null,
            LocalizedTitles: new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
                {["fr"] = "Titre", ["en"] = "Title", ["ja"] = "原名"},
            Year: "2020", Season: "S02", Type: "TV", TechnicalAttributes: ["1080p", "AVC"]);
        async Task<ResourceNamingItem> Item(string? language = null, string? template = null, bool chinese = true) =>
            (await Service.PreviewAsync(new(_root, "fake", false, chinese, language, template), default)).Items.Single();
        Assert.AreEqual("原名.旧中文.2020.S02.1080p.AVC", (await Item()).SuggestedName);
        Assert.AreEqual("原名.2020.S02.1080p.AVC", (await Item(chinese: false)).SuggestedName);
        Assert.AreEqual("原名.Title.2020.S02.1080p.AVC", (await Item("EN", chinese: false)).SuggestedName);
        Assert.AreEqual("原名.2020.S02.1080p.AVC", (await Item("none")).SuggestedName);
        Assert.AreEqual("原名.2020.S02.1080p.AVC", (await Item("ja")).SuggestedName);
        const string custom = "[Anime] {originalTitle} ({localizedTitle}) - {year} - Season {season} [{technicalAttributes}]";
        Assert.AreEqual("[Anime] 原名 (Titre) - 2020 - Season S02 [1080p.AVC]", (await Item("fr", custom)).SuggestedName);
        Assert.AreEqual("[Anime] 原名 - 2020 - Season S02 [1080p.AVC]", (await Item("de", custom)).SuggestedName);
        Assert.AreEqual("Titre - TV - S02", (await Item("fr", "{localizedTitle} - {type} - {seasonOrType}")).SuggestedName);
        Assert.AreEqual("原名 (2020年)", (await Item("de", "{localizedTitle} - {originalTitle} ({year}年)")).SuggestedName);
        _provider.Work = _provider.Work with {Season = null};
        Assert.AreEqual("原名", (await Item("none", "{originalTitle} - Season {season}")).SuggestedName);
        Assert.AreEqual("原名 [TV]", (await Item("none", "{originalTitle} [{seasonOrType}]")).SuggestedName);
        var missing = await Item("de", "{localizedTitle} - {year}");
        Assert.IsNull(missing.SuggestedName);
        Assert.AreEqual("review", missing.Status);
        Assert.IsTrue(missing.IsDirectoryRename);
    }

    [TestMethod]
    public async Task InvalidTemplatesInvalidLanguagesAndDuplicateFormattedNamesCannotAuthorizeMoves()
    {
        Directory.CreateDirectory(Path.Combine(_root, "one"));
        Directory.CreateDirectory(Path.Combine(_root, "two"));
        foreach (var template in new[] {"{unknown}", "{year}", "../{originalTitle}", "{originalTitle}\\file",
                     "C:{originalTitle}", "{{originalTitle}}", "{originalTitle} ({year}]", "{originalTitle}\nextra"})
        {
            var error = await Assert.ThrowsExactlyAsync<ArgumentException>(() =>
                Service.PreviewAsync(new(_root, "fake", false, false, "none", template), default));
            Assert.AreEqual("RN_TEMPLATE", error.Message, template);
        }
        var languageError = await Assert.ThrowsExactlyAsync<ArgumentException>(() =>
            Service.PreviewAsync(new(_root, "fake", false, false, "../en"), default));
        Assert.AreEqual("RN_LANGUAGE", languageError.Message);
        var plan = await Service.PreviewAsync(new(_root, "fake", false, false, "none", "[Anime] {originalTitle}"), default);
        Assert.IsTrue(plan.Items.All(i => i.Status == "conflict" && i.SuggestedName == "[Anime] 映画"));
        var overrideName = "Manual directory";
        Assert.IsTrue((await Apply(plan, new ResourceNamingSelection(plan.Items[0].Id, overrideName))).Items.Single().Success);
        Assert.IsTrue(Directory.Exists(Path.Combine(_root, overrideName)));
    }

    [TestMethod]
    public async Task UnchangedDirectoryCanBeRenamedManuallyWithItsOriginalBinding()
    {
        var current = Directory.CreateDirectory(Path.Combine(_root, "映画"));
        _library.Bindings.Add(new(21, current.FullName));
        var plan = await Preview();
        var item = plan.Items.Single();
        Assert.AreEqual("unchanged", item.Status);
        var noChange = await Assert.ThrowsExactlyAsync<ArgumentException>(() =>
            Apply(plan, new ResourceNamingSelection(item.Id, "映画")));
        Assert.AreEqual("RN_UNCHANGED", noChange.Message);
        var changed = await Apply(plan, new ResourceNamingSelection(item.Id, "Other title"));
        Assert.AreEqual("move-21", changed.Items.Single().BatchId);
        _library.Bindings.Add(new(22, current.FullName));
        Assert.AreEqual("blocked", (await Preview()).Items.Single().Status);
    }

    [TestMethod]
    public async Task MixedQualityLooseEpisodesRenderTheCustomTemplateAfterGrouping()
    {
        File.WriteAllText(Path.Combine(_root, "first.mkv"), "1080p episode");
        File.WriteAllText(Path.Combine(_root, "second-720p.mkv"), "720p episode");
        var plan = await Service.PreviewAsync(new(_root, "fake", false, false, "none",
            "[Archive] {originalTitle} [{attributes}]"), default);
        var item = plan.Items.Single();
        Assert.IsFalse(item.IsDirectoryRename);
        Assert.AreEqual(2, item.Sources.Count);
        Assert.AreEqual("[Archive] 映画", item.SuggestedName);
        Assert.AreEqual("ready", item.Status);
    }

    [TestMethod]
    public async Task ExistingDirectoryNameChangeKeepsEvidenceAndNeedsExplicitSelection()
    {
        var source = Directory.CreateDirectory(Path.Combine(_root, "Film.2022.Movie.4K"));
        File.WriteAllText(Path.Combine(source.FullName, "original.mkv"), "movie");
        Assert.AreEqual("ready", (await Preview()).Items.Single().Status);
        _provider.ReviewNameChangeReason = "RN_EXISTING_NAME";
        var preview = await Preview();
        var item = preview.Items.Single();
        Assert.AreEqual("review", item.Status);
        Assert.AreEqual("RN_EXISTING_NAME", item.Note);
        Assert.AreEqual("映画", item.SuggestedName);
        Assert.AreEqual("https://example.org/3", item.EvidenceUrl);
        var result = await Apply(preview, new ResourceNamingSelection(item.Id, item.SuggestedName!));
        Assert.IsTrue(result.Items.Single().Success);
        Assert.AreEqual("movie", File.ReadAllText(Path.Combine(_root, "映画", "original.mkv")));
        var unchanged = (await Preview()).Items.Single();
        Assert.AreEqual("unchanged", unchanged.Status);
        Assert.IsNull(unchanged.Note);
    }

    [TestMethod]
    public async Task SeasonsAndLooseFilmKeepContentsAndUnassignedExtras()
    {
        foreach (var season in new[] {"S01", "S02"})
        {
            var dir = Directory.CreateDirectory(Path.Combine(_root, "Pack", season));
            File.WriteAllText(Path.Combine(dir.FullName, "01.mkv"), season);
        }
        File.WriteAllText(Path.Combine(_root, "Pack", "booklet.pdf"), "booklet");
        File.WriteAllText(Path.Combine(_root, "release.mkv"), "movie");
        File.WriteAllText(Path.Combine(_root, "release.zh.ass"), "subtitle");
        File.WriteAllText(Path.Combine(_root, "release-720p.mkv"), "other encode");
        var plan = await Preview();
        var ready = plan.Items.Where(i => i.Status == "ready").ToArray();
        Assert.AreEqual(3, ready.Length);
        Assert.AreEqual("Pack/booklet.pdf", plan.Items.Single(i => i.Status == "blocked").Sources.Single());
        Assert.IsTrue(Directory.Exists(Path.Combine(_root, "Pack", "S01")));
        var result = await Apply(plan, ready.Select(i => new ResourceNamingSelection(i.Id, i.SuggestedName!)).ToArray());
        Assert.IsTrue(result.Items.All(r => r.Success));
        Assert.AreEqual("S01", File.ReadAllText(Path.Combine(_root, "作品.中文.S01", "01.mkv")));
        Assert.AreEqual("S02", File.ReadAllText(Path.Combine(_root, "続編", "01.mkv")));
        Assert.AreEqual("movie", File.ReadAllText(Path.Combine(_root, "映画", "release.mkv")));
        Assert.AreEqual("subtitle", File.ReadAllText(Path.Combine(_root, "映画", "release.zh.ass")));
        Assert.AreEqual("booklet", File.ReadAllText(Path.Combine(_root, "Pack", "booklet.pdf")));
        Assert.AreEqual(3, Directory.GetFiles(Path.Combine(_temp, "journal")).Length);
    }

    [TestMethod]
    public async Task LooseSubtitleWithoutTheWorkIsLeftForReview()
    {
        File.WriteAllText(Path.Combine(_root, "release.zh.ass"), "subtitle");
        var item = (await Preview()).Items.Single();
        Assert.AreEqual("review", item.Status);
        Assert.AreEqual("RN_COMPANION", item.Note);
    }

    [TestMethod]
    public async Task EditedNamesAreValidatedAndStaleNestedContentsDoNotMove()
    {
        var dir = Directory.CreateDirectory(Path.Combine(_root, "Raw", "nested"));
        File.WriteAllText(Path.Combine(dir.FullName, "one.mkv"), "1");
        var plan = await Preview();
        var id = plan.Items.Single().Id;
        await Assert.ThrowsExactlyAsync<ArgumentException>(() => Apply(plan, new ResourceNamingSelection(id, "../escape")));
        Directory.CreateDirectory(Path.Combine(_root, "EXISTING"));
        await Assert.ThrowsExactlyAsync<ArgumentException>(() => Apply(plan, new ResourceNamingSelection(id, "existing")));
        File.WriteAllText(Path.Combine(dir.FullName, "two.mkv"), "2");
        await Assert.ThrowsExactlyAsync<IOException>(() => Apply(plan, new ResourceNamingSelection(id, "映画")));
        Assert.IsTrue(Directory.Exists(dir.FullName));
        Assert.IsFalse(Directory.Exists(Path.Combine(_root, "映画")));
    }

    [TestMethod]
    public async Task RegisteredDirectoryUsesDurableMoveButAmbiguousAndNewBindingsBlockWrites()
    {
        var raw = Directory.CreateDirectory(Path.Combine(_root, "Raw")).FullName;
        _library.Bindings.Add(new(17, raw));
        var plan = await Preview();
        var result = await Apply(plan, new ResourceNamingSelection(plan.Items.Single().Id, "Target"));
        Assert.AreEqual("move-17", result.Items.Single().BatchId);
        Assert.IsTrue(Directory.Exists(raw));

        _library.Bindings.Add(new(18, raw));
        Assert.AreEqual("RN_MANAGED", (await Preview()).Items.Single().Note);
        _library.Bindings.Clear();
        plan = await Preview();
        _library.Bindings.Add(new(20, Path.Combine(raw, "nested")));
        await Assert.ThrowsExactlyAsync<InvalidOperationException>(() =>
            Apply(plan, new ResourceNamingSelection(plan.Items.Single().Id, "Target")));
        Assert.IsTrue(Directory.Exists(raw));
    }

    [TestMethod]
    public async Task OverlappingUnicodeAliasesAndSymlinksNeverBecomeMoveSources()
    {
        var raw = Directory.CreateDirectory(Path.Combine(_root, "Résumé")).FullName;
        _library.Bindings.Add(new(1, raw.Normalize(System.Text.NormalizationForm.FormC)));
        _library.Bindings.Add(new(2, raw.Normalize(System.Text.NormalizationForm.FormD)));
        var alias = (await Preview()).Items.Single();
        Assert.AreEqual("RN_MANAGED", alias.Note);
        if (OperatingSystem.IsWindows()) return;
        Directory.CreateSymbolicLink(Path.Combine(_root, "another"), raw);
        Assert.AreEqual("RN_LINK", (await Preview()).Items.Single(i => i.Sources.Contains("another")).Note);
    }
}
