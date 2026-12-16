import type { ComponentProps } from "react";
import type { MarkConfig } from "../../../types";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import GuidedPreview from "..";
import { branchSummary } from "../PathTree";

import {
  IwFsType,
  PathFilterFsType,
  PathMarkType,
  PathMatchMode,
  PathMarkValueBasePath,
  PropertyPool,
  PropertyValueType,
} from "@/sdk/constants";
import en from "@/locales/en/pages/pathMarkSample.json";

const api = vi.hoisted(() => ({ list: vi.fn(), known: vi.fn(), preview: vi.fn() }));

vi.mock("@/sdk/BApi", () => ({
  default: {
    file: { getChildrenIwFsInfo: api.list },
    resource: { searchResourcePaths: api.known },
    pathMark: { previewPathMarkMatchedPaths: api.preview },
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (k: string, vars: Record<string, string> = {}) =>
      (en[k as keyof typeof en] ?? k).replace(/\{\{(\w+)\}\}/g, (_, v) => String(vars[v])),
  }),
}));
vi.mock("@/components/bakaui", () => ({
  Button: ({
    isDisabled,
    children,
    onPress,
    startContent,
    isIconOnly: _icon,
    size: _size,
    variant: _variant,
    color: _color,
    ...rest
  }: any) => (
    <button disabled={isDisabled} onClick={onPress} {...rest}>
      {startContent}
      {children}
    </button>
  ),
  Chip: ({ children }: any) => <span>{children}</span>,
  Spinner: () => null,
}));

const root = "/Art",
  folder = root + "/Summer",
  file = folder + "/tile.PNG",
  missing = folder + "/skip.pdf";
const config: MarkConfig = {
  matchMode: PathMatchMode.Layer,
  layer: 1,
  fsTypeFilter: PathFilterFsType.Directory,
};
const list = (entries: { path: string; type: number }[]) => ({ code: 0, data: { entries } });
const directory = { path: folder, type: IwFsType.Directory };
const props = (): ComponentProps<typeof GuidedPreview> => ({
  config,
  rootPath: root,
  groups: [
    { id: 23, name: "Site photos", extensions: [".PNG", ".jpg"] },
    { id: 30, name: "Books", extensions: [".pdf"] },
  ],
  markType: PathMarkType.Resource,
  t: (key) => key,
  loading: false,
  error: null,
  results: [directory],
  onApply: vi.fn(),
  onPickingChange: vi.fn(),
});

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}
beforeEach(() => {
  vi.resetAllMocks();
  api.list.mockImplementation(({ root: query }) =>
    Promise.resolve(
      query === root
        ? list([directory])
        : list([
            { path: file, type: IwFsType.Image },
            { path: missing, type: IwFsType.Unknown },
          ]),
    ),
  );
  api.known.mockResolvedValue({
    code: 0,
    data: [{ path: file }, { path: root + "work/Summer/skip.pdf" }],
  });
  api.preview.mockResolvedValue({ code: 0, data: [{ path: file }] });
});
afterEach(cleanup);
async function chooseSample() {
  click("Fill from an example");
  fireEvent.click(await screen.findByRole("button", { name: "Expand Summer" }));
  await waitFor(() => expect(screen.getByTitle(file)).not.toBeDisabled());
  fireEvent.click(screen.getByTitle(file));
}

it("browses actual children, proposes only the suffix, and patches the draft only on confirmation", async () => {
  const p = props();

  render(<GuidedPreview {...p} />);
  await chooseSample();
  expect(p.onPickingChange).toHaveBeenCalledWith(true);
  expect(screen.getByRole("button", { name: "Only .png" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("Books")).toBeNull();
  click("Site photos");
  click("Files at every level");
  click("Named “tile”");
  expect(p.onApply).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  const request = api.preview.mock.calls.at(-1)![0];

  expect(JSON.parse(request.configJson)).toMatchObject({
    extensionGroupIds: [23],
    extensions: [],
    matchMode: PathMatchMode.Regex,
  });
  click("Apply suggestion");
  expect(p.onApply).toHaveBeenCalledWith(
    expect.objectContaining({
      extensionGroupIds: [23],
      quick: { level: "all", nameMode: "equals", text: "tile" },
    }),
  );
  expect(p.onPickingChange).toHaveBeenLastCalledWith(false);
});
it("does not apply stale suggestions after a canceled preview or unavailable sample", async () => {
  api.preview.mockResolvedValue({ code: 0, data: [] });
  const p = props();

  render(<GuidedPreview {...p} />);
  await chooseSample();
  await screen.findByText(/selected example did not match/);
  expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeDisabled();
  click("Cancel selection");
  expect(p.onApply).not.toHaveBeenCalled();
  expect(p.onPickingChange).toHaveBeenLastCalledWith(false);
});
it("restricts property examples to collected resources and asks which path segment to use", async () => {
  const p = props();

  p.markType = PathMarkType.Property;
  p.config = {
    matchMode: PathMatchMode.Layer,
    layer: 2,
    propertyPool: PropertyPool.Custom,
    propertyId: 8,
    valueType: PropertyValueType.Fixed,
    fixedValue: "A",
  };
  api.preview.mockResolvedValue({ code: 0, data: [{ path: file, propertyValue: "Summer" }] });
  render(<GuidedPreview {...p} />);
  await chooseSample();
  expect(screen.getByTitle(missing)).toBeDisabled();
  expect(screen.getByRole("button", { name: "Keep current setting" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  click("Level 1 · Summer");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  click("Apply suggestion");
  const patch = p.onApply as ReturnType<typeof vi.fn>;

  expect(patch.mock.calls[0][0]).toMatchObject({
    valueType: PropertyValueType.Dynamic,
    valueBasePath: PathMarkValueBasePath.MarkPath,
    valueLayer: 1,
  });
  expect(patch.mock.calls[0][0]).not.toHaveProperty("propertyId");
});
it("keeps grouped batch previews and custom regex details without starting a directory scan", () => {
  const p = props();
  const view = render(
    <GuidedPreview {...p} isMultiplePaths resultsByPath={[{ path: root, results: [directory] }]} />,
  );

  expect(screen.getByText(root)).toBeVisible();
  expect(screen.queryByText("Fill from an example")).toBeNull();
  view.rerender(
    <GuidedPreview {...p} config={{ matchMode: PathMatchMode.Regex, regex: "custom" }} />,
  );
  expect(screen.getByText(folder)).toBeVisible();
  expect(api.list).not.toHaveBeenCalled();
});
it("distinguishes read errors from an empty directory and retries", async () => {
  api.list.mockRejectedValueOnce(new Error("I/O failure"));
  render(<GuidedPreview {...props()} />);
  await screen.findByRole("alert");
  click("common.action.retry");
  await screen.findByText("Summer");
});

it("replaces file suggestions with folder conditions without carrying over an extension or name", async () => {
  const p = props();

  api.preview.mockResolvedValue({ code: 0, data: [directory] });
  render(<GuidedPreview {...p} />);
  await chooseSample();
  click("Site photos");
  click("Named “tile”");
  fireEvent.click(screen.getByTitle(folder));
  expect(screen.queryByText("Site photos")).toBeNull();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  click("Apply suggestion");
  expect(p.onApply).toHaveBeenCalledWith(
    expect.objectContaining({
      fsTypeFilter: PathFilterFsType.Directory,
      extensions: [],
      extensionGroupIds: [],
      matchMode: PathMatchMode.Layer,
      layer: 1,
      quick: { level: 1, nameMode: "any", text: "" },
    }),
  );
});

it("keeps explicit level zero distinct from a regex with a legacy inactive layer", async () => {
  const p = props();
  const view = render(
    <GuidedPreview
      {...p}
      config={{ matchMode: PathMatchMode.Layer, layer: 0 }}
      results={[{ path: root }]}
    />,
  );

  expect(await screen.findByText(/Collect “Art” itself/)).toBeVisible();
  view.rerender(
    <GuidedPreview
      {...p}
      config={{ matchMode: PathMatchMode.Regex, regex: "^Summer", layer: 0 }}
    />,
  );
  expect(screen.queryByText(/Collect “Art” itself/)).toBeNull();
  expect(screen.getByText(/custom rule/)).toBeVisible();
  expect(screen.getByText(folder)).toBeVisible();
  expect(p.onApply).not.toHaveBeenCalled();
});

it("uses all matches, including samples beyond the original five display cards", async () => {
  const p = props();
  const others = Array.from({ length: 7 }, (_, i) => ({ path: folder + "/other" + i + ".png" }));

  api.preview.mockResolvedValue({ code: 0, data: [...others, { path: file }] });
  render(<GuidedPreview {...p} />);
  await chooseSample();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  expect(screen.getByText("Matches: 8")).toBeVisible();
});

it("does not allow a request or example to cross a root change", async () => {
  const p = props();
  const view = render(<GuidedPreview {...p} />);

  await chooseSample();
  const newPath = "/Other";

  view.rerender(<GuidedPreview {...p} results={[]} rootPath={newPath} />);
  expect(screen.queryByText("Apply suggestion")).toBeNull();
  expect(p.onPickingChange).toHaveBeenLastCalledWith(false);
  expect(p.onApply).not.toHaveBeenCalled();
});

it("keeps fixed library selections and displays their server-resolved names", async () => {
  const p = props();

  p.markType = PathMarkType.MediaLibrary;
  p.config = {
    matchMode: PathMatchMode.Layer,
    layer: 1,
    mediaLibraryValueType: PropertyValueType.Fixed,
    mediaLibraryIds: [11, 13],
  };
  api.preview.mockResolvedValue({
    code: 0,
    data: [{ path: file, propertyValue: "Design, Favorites" }],
  });
  render(<GuidedPreview {...p} />);
  await chooseSample();
  expect(await screen.findByText(/Link matching resources to “Design, Favorites”/)).toBeVisible();
  expect(screen.queryByText("Parent folder · Summer")).toBeNull();
  click("Apply suggestion");
  const patch = p.onApply as ReturnType<typeof vi.fn>;

  expect(patch.mock.calls[0][0]).not.toHaveProperty("mediaLibraryIds");
});

it("updates the proposed file filter when a folder is replaced and blocks a removed group", async () => {
  const p = props();
  const view = render(<GuidedPreview {...p} />);

  click("Fill from an example");
  fireEvent.click(await screen.findByTitle(folder));
  expect(screen.getByText("Folder name")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", { name: "Expand Summer" }));
  fireEvent.click(await screen.findByTitle(file));
  expect(screen.getByRole("button", { name: "Only .png" })).toHaveAttribute("aria-pressed", "true");
  click("Site photos");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  view.rerender(<GuidedPreview {...p} groups={[]} />);
  expect(screen.getByRole("alert")).toHaveTextContent("no longer includes");
  expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeDisabled();
  expect(p.onApply).not.toHaveBeenCalled();
});

it("reveals nested results, counts matches beneath collapsed folders and remembers manual collapse", async () => {
  const p = props();
  const paths = [folder, "/Art/Fall", "/Art/Winter", "/Art/Spring"];
  const allMatches = paths.flatMap((dir, i) =>
    Array.from({ length: i === 0 ? 3 : 2 }, (_, j) => ({ path: dir + "/" + j + ".png" })),
  );

  api.list.mockImplementation(({ root: query }) =>
    Promise.resolve(
      list(
        query === root
          ? paths.map((path) => ({ path, type: IwFsType.Directory }))
          : allMatches
              .filter((x) => x.path.startsWith(query + "/"))
              .map((x) => ({ ...x, type: IwFsType.Image })),
      ),
    ),
  );
  const view = render(
    <GuidedPreview
      {...p}
      allMatches={allMatches}
      matchedPathCount={allMatches.length}
      results={allMatches.slice(0, 5)}
    />,
  );

  await waitFor(() => expect(screen.getAllByRole("button", { name: /Collapse/ })).toHaveLength(3));
  expect(api.list).toHaveBeenCalledTimes(4);
  expect(screen.getByText("2 matches inside")).toBeVisible();
  click("Collapse Summer");
  expect(screen.getByText("3 matches inside")).toBeVisible();
  view.rerender(<GuidedPreview {...p} loading results={[]} />);
  view.rerender(<GuidedPreview {...p} allMatches={allMatches} results={allMatches.slice(0, 5)} />);
  expect(await screen.findByRole("button", { name: "Expand Summer" })).toBeVisible();
  expect(screen.getByText("3 matches inside")).toBeVisible();
});

it("keeps descendants of deeper folders counted without recursively opening them", () => {
  const { automatic, inside } = branchSummary("/Art", [
    "/Art/F/1/2/File",
    "/Art/F/1/2/Other",
    "/Artwork/Outside",
  ]);

  expect([...automatic]).toEqual(["/Art/F", "/Art/F/1"]);
  expect(inside.get("/Art/F/1/2")).toBe(2);
  expect(inside.has("/Artwork")).toBe(false);
});

it("preserves the complete filename for property conditions", async () => {
  const p = props();

  p.markType = PathMarkType.Property;
  p.config = {
    matchMode: PathMatchMode.Layer,
    layer: 2,
    propertyPool: PropertyPool.Custom,
    propertyId: 8,
    valueType: PropertyValueType.Fixed,
    fixedValue: "A",
  };
  render(<GuidedPreview {...p} />);
  await chooseSample();
  click("Named “tile.PNG”");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  click("Apply suggestion");
  expect(p.onApply).toHaveBeenCalledWith(
    expect.objectContaining({ quick: { level: 2, nameMode: "equals", text: "tile.PNG" } }),
  );
});

it("uses the selected segment for dynamic library names without altering the target ids", async () => {
  const p = props();

  p.markType = PathMarkType.MediaLibrary;
  p.config = {
    matchMode: PathMatchMode.Layer,
    layer: 2,
    mediaLibraryValueType: PropertyValueType.Dynamic,
    mediaLibraryIds: [23],
    valueMatchMode: PathMatchMode.Regex,
    regexToMediaLibrary: "^(.*)$",
  };
  render(<GuidedPreview {...p} />);
  await chooseSample();
  click("Parent folder · Summer");
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
  );
  click("Apply suggestion");
  const apply = p.onApply as ReturnType<typeof vi.fn>;

  expect(apply.mock.calls[0][0]).toMatchObject({
    valueMatchMode: PathMatchMode.Layer,
    valueBasePath: PathMarkValueBasePath.ResourcePath,
    layerToMediaLibrary: -1,
  });
  expect(apply.mock.calls[0][0]).not.toHaveProperty("mediaLibraryIds");
});

it("shows proposals and actions in the editor slot and brings a new sample into view on a narrow display", async () => {
  const p = props();
  const slot = document.createElement("div");
  const scroll = vi.fn();

  slot.scrollIntoView = scroll;
  document.body.append(slot);
  vi.stubGlobal("innerWidth", 420);
  const view = render(<GuidedPreview {...p} sampleSlot={slot} />);

  try {
    expect(slot).toBeEmptyDOMElement();
    click("Fill from an example");
    expect(slot).toHaveTextContent("Suggested settings");
    expect(slot).toHaveTextContent("Your current settings stay in place");
    expect(slot).toContainElement(screen.getByRole("button", { name: "Apply suggestion" }));
    expect(view.container).toContainElement(
      screen.getByRole("button", { name: "Cancel selection" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Expand Summer" }));
    fireEvent.click(await screen.findByTitle(file));
    expect(slot).toContainElement(screen.getByRole("button", { name: "Only .png" }));
    expect(view.container).toContainElement(screen.getByText("tile.PNG"));
    expect(scroll).toHaveBeenCalledOnce();
    click("Site photos");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Apply suggestion" })).toBeEnabled(),
    );
    expect(scroll).toHaveBeenCalledOnce();
    click("Apply suggestion");
    expect(slot).toBeEmptyDOMElement();
    expect(p.onApply).toHaveBeenCalledOnce();
  } finally {
    view.unmount();
    slot.remove();
    vi.unstubAllGlobals();
  }
});
