import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import FileExplorer from "../FileExplorer";
import RenameEntryModal from "../components/RenameEntryModal";
import { IwFsType } from "@/sdk/constants";
import { useUserStorageStore } from "@/stores/userStorage";

const mocks = vi.hoisted(() => ({ list: vi.fn(), createPortal: vi.fn() }));
vi.mock("@/sdk/BApi", async importOriginal => {
  const { default: api } = await importOriginal<typeof import("@/sdk/BApi")>();
  return { default: { ...api, file: { ...api.file,
    checkPathIsFile: async () => ({data: false}), getIwFsInfo: async () => ({data: {}}), getChildrenIwFsInfo: mocks.list,
  } } };
});
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: mocks.createPortal, createWindow: vi.fn() }),
}));
vi.mock("@/components/MediaPlayer", () => ({ default: () => null }));
vi.mock("@/components/FolderSelector", () => ({ default: () => null }));
vi.mock("../components/WrapModal", () => ({ default: () => null }));
vi.mock("../components/ExtractModal", () => ({ default: () => null }));
vi.mock("@/components/utils", async importOriginal => ({
  ...(await importOriginal<typeof import("@/components/utils")>()), buildLogger: () => () => {},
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
