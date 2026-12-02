import type * as BApiModule from "@/sdk/BApi";
import type * as ComponentUtils from "@/components/utils";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FileExplorer from "../FileExplorer";
import RenameEntryModal from "../components/RenameEntryModal";
import { IwFsType } from "@/sdk/constants";
import { useUserStorageStore } from "@/stores/userStorage";

const mocks = vi.hoisted(() => ({ list: vi.fn(), move: vi.fn(), createPortal: vi.fn() }));
vi.mock("@/sdk/BApi", async importOriginal => {
  const { default: api } = await importOriginal<typeof BApiModule>();
  return { default: { ...api, file: { ...api.file,
    checkPathIsFile: async () => ({data: false}), getIwFsInfo: async () => ({data: {}}),
    getChildrenIwFsInfo: mocks.list, moveEntries: mocks.move,
  } } };
});

it("lets a live explorer accept host-owned badge drops without interfering with normal file moves", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1100);
  mocks.move.mockResolvedValue({});
  const badgeDrop = vi.fn();
  const {container} = render(<FileExplorer rootPath="/library" watchChanges={false} selectable="multiple"
    capabilities={["select", "move"]} getEntryBadges={entry => entry.name === "cover.jpg" ? [
      { id: 1, label: "Published", onDragStart: event => event.dataTransfer.setData("example/label", "42") },
    ] : []}
    getEntryDropProps={entry => ({
      onDrop: event => {
        if (!event.dataTransfer.types.includes("example/label")) return;
        event.preventDefault();
        badgeDrop(entry.path);
      },
    })}
    renderInspector={({selectedEntries, directory}) =>
      <span data-testid="current-entry">{selectedEntries[0]?.path || directory?.path}</span>} />);
  await screen.findByText("cover.jpg");
  const album = container.querySelector('[data-entry-path="/library/Album"]')!;
  const cover = container.querySelector<HTMLElement>('[data-entry-path="/library/cover.jpg"]')!;
  await userEvent.click(cover);
  expect(screen.getByTestId("current-entry")).toHaveTextContent("/library/cover.jpg");
  const hostPayload = { types: ["example/label"], setData: vi.fn() };
  fireEvent.dragStart(within(cover).getByText("Published"), {dataTransfer: hostPayload});
  expect(hostPayload.setData).toHaveBeenCalledExactlyOnceWith("example/label", "42");
  fireEvent.drop(album, {dataTransfer: hostPayload});
  expect(badgeDrop).toHaveBeenCalledExactlyOnceWith("/library/Album");
  expect(mocks.move).not.toHaveBeenCalled();
  const filePayload = {types: ["text/plain"], getData: () => JSON.stringify(["/library/cover.jpg"])};
  fireEvent.drop(album, {dataTransfer: filePayload});
  expect(mocks.move).toHaveBeenCalledExactlyOnceWith({destDir: "/library/Album", entryPaths: ["/library/cover.jpg"]});
});
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: mocks.createPortal, createWindow: vi.fn() }),
}));
vi.mock("@/components/MediaPlayer", () => ({ default: () => null }));
vi.mock("@/components/FolderSelector", () => ({ default: () => null }));
vi.mock("../components/WrapModal", () => ({ default: () => null }));
vi.mock("../components/ExtractModal", () => ({ default: () => null }));
vi.mock("@/components/utils", async importOriginal => ({
  ...(await importOriginal<typeof ComponentUtils>()), buildLogger: () => () => {},
}));
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useUserStorageStore.setState({ settings: { isRestricted: false, roots: [] } });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  }));
  for (const name of ["clientWidth", "offsetWidth"] as const)
    vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(650);
  for (const name of ["clientHeight", "offsetHeight"] as const)
    vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(400);
  mocks.list.mockImplementation(async ({root}: {root: string}) => ({
    data: { entries: (root === "/library" ? ["Album", "cover.jpg", "note.txt"] : ["inside.jpg"]).map(name => ({
      path: root + "/" + name, name, type: name === "Album" ? IwFsType.Directory : IwFsType.Unknown,
    })) },
  }));
});
afterEach(() => {
  cleanup();
  useUserStorageStore.setState({settings: undefined});
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("uses the working directory, file selection and commands in both views", async () => {
  const user = userEvent.setup();
  const open = vi.fn().mockReturnValue(true);
  const selected = vi.fn();
  const initialized = vi.fn();
  const {container} = render(<FileExplorer rootPath="/library" keyboard watchChanges={false}
    capabilities={["select", "rename", "enter-directory"]} selectable="multiple"
    onInitialized={initialized} onDoubleClick={open} onSelected={selected} />);
  const card = (name: string) => waitFor(() => within(container.querySelector<HTMLElement>("[data-thumbnail-grid]")!)
    .getByRole("button", {name}));
  await screen.findByText("cover.jpg");
  const viewMenu = screen.getByRole("button", {name: "fileExplorer.view.choose"});
  expect(viewMenu.nextElementSibling).toBe(screen.getByRole("button", {name: "fileExplorer.label.shortcuts"}));
  act(() => viewMenu.focus());
  await user.keyboard("[Enter]");
  expect(screen.getByRole("menuitemradio", {name: "fileExplorer.view.list"})).toBeChecked();
  await user.keyboard("[Escape]");
  await waitFor(() => expect(viewMenu).toHaveFocus());
  const switchView = async (label: string) => {
    await user.click(viewMenu);
    await user.click(screen.getByRole("menuitemradio", {name: label}));
  };
  await user.keyboard("[ArrowDown][End][Enter]");
  const cover = await card("cover.jpg");
  await user.click(cover);
  expect(selected).toHaveBeenLastCalledWith([expect.objectContaining({path:"/library/cover.jpg"})]);
  act(() => cover.focus());
  await user.keyboard("[Enter]");
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ type: "dblclick" }), expect.objectContaining({ path:"/library/cover.jpg" }));
  expect(cover).toHaveFocus();
  expect(cover).toHaveAttribute("aria-pressed", "true");
  fireEvent.keyDown(cover, { key: "F2" });
  expect(mocks.createPortal).toHaveBeenCalledWith(RenameEntryModal, expect.objectContaining({
    entry: expect.objectContaining({path:"/library/cover.jpg"}),
  }));
  fireEvent.contextMenu(await card("note.txt"));
  await user.click(await screen.findByRole("menuitem", {name:"fileExplorer.contextMenu.rename"}));
  expect(mocks.createPortal).toHaveBeenLastCalledWith(RenameEntryModal, expect.objectContaining({
    entry: expect.objectContaining({path:"/library/note.txt"}),
  }));
  await user.dblClick(await card("Album"));
  await card("inside.jpg");
  expect(initialized).toHaveBeenLastCalledWith("/library/Album");
  const crumbs = screen.getByRole("navigation", {name: "fileExplorer.navigation.path"});
  await user.click(within(crumbs).getByRole("button", {name: "fileExplorer.navigation.parent"}));
  await waitFor(async () => expect(await card("Album")).toHaveAttribute("aria-pressed", "true"));
  const calls = mocks.list.mock.calls.length;
  await switchView("fileExplorer.view.list");
  expect(await screen.findByText("note.txt")).toBeVisible();
  expect(mocks.list).toHaveBeenCalledTimes(calls);
  fireEvent.doubleClick(container.querySelector('[data-entry-path="/library/Album"]')!);
  await user.click(await screen.findByText("inside.jpg"));
  await switchView("fileExplorer.view.thumbnails");
  await waitFor(async () => expect(await card("inside.jpg")).toHaveAttribute("aria-pressed", "true"));
});

it.each([
  ["list", "Win32", "Control"], ["grid", "Win32", "Control"],
  ["list", "MacIntel", "Meta"], ["grid", "MacIntel", "Meta"],
] as const)("isolates badge events from file selection in %s on %s", async (view, platform, primary) => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1100);
  const user = userEvent.setup();
  const edit = vi.fn();
  const escape = vi.fn();
  const { container } = render(<div role="presentation" onKeyDown={event => { if (event.key === "Escape") escape(); }}>
    <FileExplorer rootPath="/library" defaultView={view} watchChanges={false} selectable="multiple"
      capabilities={["select", "multi-select", "rename", "delete", "move"]}
      getEntryBadges={entry => entry.name === "Album" ? [
        { id: "edit", label: "Edit label", onPress: edit,
          onDragStart: event => event.dataTransfer.setData("example/label", "my-label") },
        { id: "read", label: "Read-only label" },
      ] : []}
      renderInspector={({selectedEntries}) =>
        <output data-testid="selection">{selectedEntries.map(item => item.name).join(",")}</output>} />
  </div>);
  const item = (name: string) => waitFor(() => {
    const selector = view === "list" ? ".entry-main" : ".thumbnail-card-button";
    const target = container.querySelector<HTMLElement>(`${selector}[data-entry-path="/library/${name}"]`);
    expect(target).toBeVisible();
    return target!;
  });
  await user.click(await item("cover.jpg"));
  await user.keyboard(`{${primary}>}`);
  await user.click(await item("note.txt"));
  const selection = screen.getByTestId("selection");
  expect(selection.textContent).toBe("cover.jpg,note.txt");
  const album = await item("Album");
  const scope = view === "list" ? album : album.closest<HTMLElement>(".thumbnail-card")!;
  const badge = within(scope).getByRole("button", {name: "Edit label"});
  const passive = within(scope).getByText("Read-only label");
  await user.click(badge);
  await user.click(passive);
  fireEvent.doubleClick(passive);
  fireEvent.contextMenu(badge);
  expect(selection.textContent).toBe("cover.jpg,note.txt");
  const modifiers = primary === "Control" ? {ctrlKey: true} : {metaKey: true};
  const dataTransfer = {setData: vi.fn()};
  fireEvent.pointerDown(badge, modifiers);
  fireEvent.mouseDown(badge, modifiers);
  expect(fireEvent.dragStart(badge, {dataTransfer, ...modifiers})).toBe(true);
  expect(dataTransfer.setData).toHaveBeenCalledExactlyOnceWith("example/label", "my-label");
  fireEvent.dragEnd(badge, {dataTransfer});
  expect(selection.textContent).toBe("cover.jpg,note.txt");
  await user.keyboard(`{/${primary}}`);
  act(() => badge.focus());
  fireEvent.keyDown(badge, {key: "F2"});
  fireEvent.keyDown(badge, {key: "Delete"});
  fireEvent.keyDown(badge, {key: "a", ...modifiers});
  fireEvent.keyDown(badge, {key: "ArrowDown"});
  expect(selection.textContent).toBe("cover.jpg,note.txt");
  expect(mocks.createPortal).not.toHaveBeenCalled();
  expect(scope.querySelector("input")).toBeNull();
  await user.keyboard("[Escape]");
  expect(escape).toHaveBeenCalledOnce();
  edit.mockClear();
  await user.keyboard("[Enter]");
  expect(edit).toHaveBeenCalledOnce();
  if (view === "list") {
    // Browsers can retarget a drag from non-draggable text to its draggable ancestor.
    fireEvent.mouseDown(passive);
    expect(fireEvent.dragStart(album, {dataTransfer})).toBe(false);
    dataTransfer.setData.mockClear();
    fireEvent.mouseDown(album);
    expect(fireEvent.dragStart(album, {dataTransfer})).toBe(true);
    expect(dataTransfer.setData).toHaveBeenCalledExactlyOnceWith("text/plain", '["/library/Album"]');
  }
  expect(selection.textContent).toBe("cover.jpg,note.txt");
});
