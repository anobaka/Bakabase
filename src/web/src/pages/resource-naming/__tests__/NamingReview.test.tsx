import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ResourceNamingPage from "..";
import NamingReview, { type NamingPlan } from "../NamingReview";
import i18n from "@/i18n";
import cnHelp from "@/locales/cn/components/helpResourceNaming.json";
import enHelp from "@/locales/en/components/helpResourceNaming.json";
import type BApi from "@/sdk/BApi";
import { ResourceNamingDefaultTemplate } from "@/sdk/constants";
import { interfaceLanguage, readPreferences } from "../namingPreferences";

const { apply, preview, providers, languages } = vi.hoisted(() => ({
  apply: vi.fn(),
  preview: vi.fn(),
  providers: vi.fn(),
  languages: vi.fn(),
}));
vi.mock("@/sdk/BApi", async (importOriginal) => {
  const actual = await importOriginal<{ default: typeof BApi }>();
  return {
    default: {
      ...actual.default,
      resourceNaming: {
        applyResourceNaming: apply,
        previewResourceNaming: preview,
        getResourceNamingProviders: providers,
        getResourceNamingLanguages: languages,
      },
    },
  };
});
vi.mock("@/services/Analytics", () => ({ trackAnalyticsEvent: vi.fn() }));
vi.mock("../NamingGroupEditor", () => ({
  default: ({
    plan,
    rows,
    initialGroupId,
    onClose,
    onRegrouped,
  }: {
    plan: NamingPlan;
    rows: ReadonlyArray<NamingPlan["items"][number] & { targetName: string }>;
    initialGroupId?: string;
    onClose: () => void;
    onRegrouped: (plan: NamingPlan) => void;
  }) => (
    <div role="dialog" aria-label="File assignments">
      {initialGroupId && <span>Editing {initialGroupId}</span>}
      <span>{rows.find((row) => row.id === "season")?.targetName}</span>
      <button onClick={onClose}>Cancel adjustments</button>
      <button
        onClick={() =>
          onRegrouped({
            ...plan,
            planId: "regrouped",
            items: plan.items.map((item) =>
              item.id === "movie" ? { ...item, id: "new-group", suggestedName: "New group" } : item,
            ),
          })
        }
      >
        Preview adjustments
      </button>
    </div>
  ),
}));
vi.mock("@/components/FileSystemSelector", () => ({
  FileSystemSelectorButton: ({
    fileSystemSelectorProps: picker,
  }: {
    fileSystemSelectorProps: { onSelected: (item: { path: string }) => void };
  }) => <button onClick={() => picker.onSelected({ path: "/library" })}>Choose directory</button>,
}));
const plan: NamingPlan = {
  planId: "preview",
  rootPath: "/library",
  items: [
    {
      id: "season",
      canRegroup: true,
      isDirectoryRename: true,
      status: "ready",
      sources: ["Show.S01"],
      suggestedName: "Season one",
    },
    {
      id: "movie",
      canRegroup: true,
      isDirectoryRename: false,
      status: "review",
      sources: ["Movie.mkv"],
    },
    {
      id: "linked",
      canRegroup: false,
      isDirectoryRename: false,
      status: "blocked",
      sources: ["Link"],
      note: "RN_LINK",
    },
  ],
};
beforeEach(() => {
  localStorage.clear();
  languages.mockResolvedValue({ code: 0, data: ["zh-Hans", "en", "ja"] });
});
afterEach(() => {
  cleanup();
  for (const api of [apply, providers, preview, languages]) api.mockReset();
});

it("restricts apply to the reviewed sources and keeps a preflight error editable", async () => {
  apply
    .mockResolvedValueOnce({ code: 400, message: "RN_COLLISION" })
    .mockResolvedValueOnce({ code: 0, data: { items: [{ id: "movie", success: true }] } });
  render(<NamingReview plan={plan} onApplying={() => {}} />);
  const [season, movie, linked] = screen.getAllByRole("article").map((row) => within(row));
  expect(season.getByRole("checkbox")).not.toBeChecked();
  expect(movie.getByRole("checkbox")).not.toBeChecked();
  expect(linked.getByRole("checkbox")).toBeDisabled();
  fireEvent.click(movie.getByRole("checkbox"));
  const submit = screen.getByRole("button", { name: "resourceNaming.apply" });
  expect(submit).toBeDisabled();
  fireEvent.change(movie.getByRole("textbox"), { target: { value: "Film" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("resourceNaming.note.RN_COLLISION");
  fireEvent.change(movie.getByRole("textbox"), { target: { value: "Film.2024" } });
  fireEvent.click(submit);
  expect(await screen.findByText("resourceNaming.applied")).toBeVisible();
  expect(apply).toHaveBeenLastCalledWith(
    {
      rootPath: "/library",
      planId: "preview",
      items: [{ id: "movie", targetName: "Film.2024" }],
    },
    expect.any(Object),
  );
  expect(screen.queryByRole("button", { name: "resourceNaming.apply" })).toBeNull();
});

it("preserves a formatted folder until its prefilled suggestion is selected", async () => {
  const item = {
    id: "named",
    canRegroup: true,
    isDirectoryRename: true,
    status: "review",
    note: "RN_EXISTING_NAME",
    sources: ["Title.2024.TV.720p"],
    suggestedName: "Title.译名.2024.TV",
  };
  apply.mockResolvedValue({ code: 0, data: { items: [{ id: item.id, success: true }] } });
  render(<NamingReview plan={{ ...plan, items: [item] }} onApplying={() => {}} />);
  expect(screen.getByText("resourceNaming.note.RN_EXISTING_NAME")).toBeVisible();
  expect(screen.getByRole("textbox")).toHaveValue(item.suggestedName);
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  const submit = screen.getByRole("button", { name: "resourceNaming.apply" });
  expect(submit).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(submit);
  expect(await screen.findByText("resourceNaming.applied")).toBeVisible();
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({ items: [{ id: item.id, targetName: item.suggestedName }] }),
    expect.any(Object),
  );
});

it("requires a new scan after an interrupted apply response", async () => {
  apply.mockRejectedValue(new Error("Connection lost"));
  render(<NamingReview plan={plan} onApplying={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.selectReady" }));
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.apply" }));
  expect(await screen.findByText("resourceNaming.uncertain")).toBeVisible();
  expect(screen.getByText("Connection lost")).toBeVisible();
  expect(screen.queryByRole("button", { name: "resourceNaming.apply" })).toBeNull();
});

it("regroups independently of apply selection and preserves only unaffected row edits and selections", async () => {
  apply.mockResolvedValue({ code: 0, data: { items: [{ id: "season", success: true }] } });
  render(<NamingReview plan={plan} onApplying={() => {}} />);
  const [season, movie] = screen.getAllByRole("article").map((row) => within(row));
  const edit = screen.getByRole("button", { name: "resourceNaming.editGroups" });
  expect(edit).toBeEnabled();
  fireEvent.change(season.getByRole("textbox"), { target: { value: "Season 01.1080p" } });
  fireEvent.click(season.getByRole("checkbox"));
  fireEvent.change(movie.getByRole("textbox"), { target: { value: "Old grouping" } });
  fireEvent.click(movie.getByRole("checkbox"));
  fireEvent.click(edit);
  expect(within(screen.getByRole("dialog")).getByText("Season 01.1080p")).toBeVisible();
  expect(screen.getByRole("button", { name: "resourceNaming.apply" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel adjustments" }));
  expect(movie.getByRole("textbox")).toHaveValue("Old grouping");
  fireEvent.click(edit);
  fireEvent.click(screen.getByRole("button", { name: "Preview adjustments" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  const [retained, regrouped] = screen.getAllByRole("article").map((row) => within(row));
  expect(retained.getByRole("checkbox")).toBeChecked();
  expect(retained.getByRole("textbox")).toHaveValue("Season 01.1080p");
  expect(regrouped.getByRole("checkbox")).not.toBeChecked();
  expect(regrouped.getByRole("textbox")).toHaveValue("New group");
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.apply" }));
  expect(await screen.findByText("resourceNaming.applied")).toBeVisible();
  expect(screen.queryByRole("button", { name: "resourceNaming.editGroups" })).toBeNull();
  expect(apply).toHaveBeenCalledWith(
    {
      rootPath: "/library",
      planId: "regrouped",
      items: [{ id: "season", targetName: "Season 01.1080p" }],
    },
    expect.any(Object),
  );
});

it("disables assignment editing when all source groups are protected", () => {
  render(<NamingReview plan={{ ...plan, items: [plan.items[2]] }} onApplying={() => {}} />);
  expect(screen.getByRole("button", { name: "resourceNaming.editGroups" })).toBeDisabled();
});

it("leaves official season suggestions unselected and opens assignments scoped to the suggested group", () => {
  const item = {
    ...plan.items[0],
    id: "official-season",
    status: "review",
    note: "RN_EPISODE_GUIDE",
    episodeGuide: {
      seriesTitle: "Series",
      season: 2,
      episodes: [
        {
          source: "Pack/S01E13.mkv",
          number: 1,
          absoluteNumber: 13,
          numbering: "releaseAbsolute",
          evidenceUrl: "https://bokuyaba-anime.com/story/",
        },
      ],
    },
  };
  const unresolved = { ...plan.items[1], note: "RN_EPISODE_AMBIGUOUS" };
  render(<NamingReview plan={{ ...plan, items: [item, unresolved] }} onApplying={() => {}} />);
  const [official, ambiguous] = screen.getAllByRole("article").map((r) => within(r));
  expect(official.getByRole("checkbox")).not.toBeChecked();
  expect(ambiguous.getByText("resourceNaming.note.RN_EPISODE_AMBIGUOUS")).toBeVisible();
  expect(ambiguous.queryByText("resourceNaming.guide.title")).toBeNull();
  fireEvent.click(official.getByRole("button", { name: "resourceNaming.guide.editGroup" }));
  expect(within(screen.getByRole("dialog")).getByText("Editing official-season")).toBeVisible();
  expect(apply).not.toHaveBeenCalled();
});

it("can reassign a verified keep-in-place file without selecting it for a move", () => {
  const item = { ...plan.items[2], canRegroup: true, sources: ["01.srt"], note: "RN_KEEP" };
  render(<NamingReview plan={{ ...plan, items: [item] }} onApplying={() => {}} />);
  expect(screen.getByRole("checkbox")).toBeDisabled();
  expect(screen.getByRole("button", { name: "resourceNaming.apply" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.editGroups" }));
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("requires an actual target change for manually grouped files already in their destination", () => {
  const item = {
    ...plan.items[0],
    status: "unchanged",
    isDirectoryRename: false,
    sources: ["Season/01.mkv", "Season/01.srt"],
    suggestedName: "Season",
  };
  render(<NamingReview plan={{ ...plan, items: [item] }} onApplying={() => {}} />);
  const box = screen.getByRole("checkbox");
  expect(box).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Season 2" } });
  fireEvent.click(box);
  expect(box).toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.restore" }));
  expect(box).toBeDisabled();
  expect(box).not.toBeChecked();
});

it("updates the directory diff and omits an unchanged target after restoring its name", async () => {
  const item = {
    id: "match",
    canRegroup: true,
    status: "unchanged",
    sources: ["Title.2023"],
    suggestedName: "Title.2023",
    isDirectoryRename: true,
  };
  apply.mockResolvedValue({ code: 0, data: { items: [{ id: item.id, success: true }] } });
  render(<NamingReview plan={{ ...plan, items: [item] }} onApplying={() => {}} />);
  const box = screen.getByRole("checkbox");
  const input = screen.getByRole("textbox");
  expect(box).toBeDisabled();
  fireEvent.change(input, { target: { value: "Title.2024" } });
  expect(screen.getByText("resourceNaming.after").parentElement).toHaveTextContent("Title.2024");
  fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.restore" }));
  expect(input).toHaveValue("Title.2023");
  expect(box).not.toBeChecked();
  expect(box).toBeDisabled();
  fireEvent.change(input, { target: { value: "Title.S02" } });
  fireEvent.click(box);
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.apply" }));
  expect(await screen.findByText("resourceNaming.applied")).toBeVisible();
  expect(apply).toHaveBeenCalledWith(
    expect.objectContaining({ items: [{ id: item.id, targetName: "Title.S02" }] }),
    expect.any(Object),
  );
});

it("binds a preview to the selected folder and options and discards it after these options change", async () => {
  providers.mockResolvedValue({ code: 0, data: ["anime"] });
  preview.mockResolvedValue({ code: 0, data: plan });
  render(<ResourceNamingPage />);
  await screen.findByText("resourceNaming.animeFormat");
  expect(interfaceLanguage("zh-CN")).toBe("zh-Hans");
  expect(interfaceLanguage("zh-TW")).toBe("zh-Hant");
  fireEvent.click(screen.getByRole("button", { name: "Choose directory" }));
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.preview" }));
  expect(await screen.findByDisplayValue("Season one")).toBeVisible();
  expect(preview).toHaveBeenCalledWith(
    {
      providerId: "anime",
      rootPath: "/library",
      includeChineseTitle: false,
      targetLanguage: "en",
      nameTemplate: ResourceNamingDefaultTemplate,
      useAi: false,
    },
    expect.any(Object),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "resourceNaming.useAi" }));
  expect(screen.queryByDisplayValue("Season one")).toBeNull();
  expect(screen.queryByRole("button", { name: "resourceNaming.apply" })).toBeNull();
  expect(apply).not.toHaveBeenCalled();
});

it("previews a custom template and remembers the language and format for each resource type", async () => {
  providers.mockResolvedValue({ code: 0, data: ["anime", "film"] });
  preview.mockResolvedValue({ code: 0, data: plan });
  const user = userEvent.setup();
  render(<ResourceNamingPage />);
  await screen.findByText("resourceNaming.animeFormat");
  const choose = async (label: string, option: string) => {
    await user.click(screen.getByRole("button", { name: new RegExp(label + "$") }));
    await user.click(await screen.findByRole("option", { name: option }));
  };
  await choose("resourceNaming.language", "Japanese");
  expect(readPreferences("anime").language).toBe("ja");
  await choose("resourceNaming.template", "resourceNaming.template.custom");
  const custom = "[Anime] {originalTitle} ({year})";
  fireEvent.change(screen.getByRole("textbox", { name: "resourceNaming.customTemplate" }), {
    target: { value: custom },
  });
  await choose("resourceNaming.language", "resourceNaming.noTranslation");
  fireEvent.click(screen.getByRole("button", { name: "Choose directory" }));
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.preview" }));
  await screen.findByDisplayValue("Season one");
  expect(preview).toHaveBeenCalledWith(
    expect.objectContaining({
      targetLanguage: "none",
      includeChineseTitle: false,
      nameTemplate: custom,
    }),
    expect.any(Object),
  );
  await choose("resourceNaming.resourceType", "resourceNaming.provider.film");
  expect(screen.queryByDisplayValue(custom)).toBeNull();
  await choose("resourceNaming.resourceType", "resourceNaming.provider.anime");
  expect(await screen.findByDisplayValue(custom)).toBeVisible();
  expect(readPreferences("anime")).toMatchObject({ language: "none", customTemplate: custom });
  expect(readPreferences("film")).toMatchObject({ language: "auto", preset: "default" });
});

it("opens the naming guide from the page and finds it again in the help center", async () => {
  providers.mockResolvedValue({ code: 0, data: ["anime"] });
  const scroll = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  try {
    render(<ResourceNamingPage />);
    await screen.findByText("resourceNaming.animeFormat");
    fireEvent.click(screen.getByRole("button", { name: "helpCenter.button.tooltip" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(
      dialog.getByRole("heading", { name: "helpCenter.resourceNaming.headline" }),
    ).toBeInTheDocument();
    expect(
      dialog.getByText("ゼロの使い魔.合集/ゼロの使い魔F.零之使魔F.2012.TV"),
    ).toBeInTheDocument();
    expect(dialog.getByText("Boku.no.Kokoro.no.Yabai.Yatsu.S01E13.…mkv")).toBeInTheDocument();
    expect(dialog.getByText("Date.A.Live.Date.A.Bullet.1080P")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "helpCenter.topic.collectionMemo" }));
    expect(dialog.queryByText("helpCenter.resourceNaming.headline")).toBeNull();
    fireEvent.click(dialog.getByRole("button", { name: "helpCenter.topic.resourceNaming" }));
    expect(
      dialog.getByText("helpCenter.resourceNaming.example.numbering.desc"),
    ).toBeInTheDocument();
  } finally {
    HTMLElement.prototype.scrollIntoView = scroll;
  }
});

it("loads all naming guide translations in Chinese and English", () => {
  expect(Object.keys(enHelp).sort()).toEqual(Object.keys(cnHelp).sort());
  for (const [lng, entries] of [
    ["en-US", enHelp],
    ["zh-CN", cnHelp],
  ] as const) {
    for (const [key, value] of Object.entries(entries)) {
      expect(value.trim()).not.toBe("");
      expect(i18n.getResource(lng, "translation", key)).toBe(value);
    }
  }
});

it("shows the move task for a managed folder while the rename is queued", async () => {
  apply.mockResolvedValue({
    code: 0,
    data: { items: [{ id: "season", success: true, message: "RN_QUEUED", batchId: "move-1" }] },
  });
  render(<NamingReview plan={plan} onApplying={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.selectReady" }));
  fireEvent.click(screen.getByRole("button", { name: "resourceNaming.apply" }));
  expect(await screen.findByText("resourceNaming.queued")).toBeVisible();
  expect(screen.getByRole("button", { name: "resourceNaming.moveTasks" })).toBeEnabled();
  expect(screen.queryByText("resourceNaming.applied")).toBeNull();
});
