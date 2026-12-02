import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import FileExplorer from "../FileExplorer";
import { Modal } from "@/components/bakaui";
import PlayableFilePicker from "@/components/Resource/components/PlayControl/PlayableFilePicker";
import { MainLineHeight } from "@/core/models/FileExplorer/Entry";
import { ResourceOwnerProvider } from "@/features/management/resourceContext";
import { DataOrigin } from "@/sdk/constants";

const filesystemRequest = vi.hoisted(() => vi.fn());
vi.mock("@/sdk/BApi", async importOriginal => {
  const { default: api } = await importOriginal<typeof import("@/sdk/BApi")>();
  return { default: { ...api, file: new Proxy({}, { get: () => filesystemRequest }) } };
});
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn(), createWindow: vi.fn() }),
}));
vi.mock("../components/ContextMenu", () => ({ default: () => null }));
vi.mock("../components/RightOperations", () => ({ default: () => null }));
vi.mock("../components/TailingOperations", () => ({ default: () => null }));
vi.mock("../components/WrapModal", () => ({ default: () => null }));
vi.mock("../components/ExtractModal", () => ({ default: () => null }));
vi.mock("@/components/FolderSelector", () => ({ default: () => null }));
vi.mock("@/components/MediaPlayer", () => ({ default: () => null }));
vi.mock("@/components/utils", async importOriginal => ({
  ...(await importOriginal<typeof import("@/components/utils")>()),
  buildLogger: () => () => {},
}));
vi.mock("react-i18next", async importOriginal => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (key: string, options?: { count: number }) =>
      key === "fileExplorer.row.fileCount" ? `${options?.count} files` : key,
    i18n: { language: "en" },
  }),
}));

beforeEach(() => {
  filesystemRequest.mockClear();
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  }));
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("browses a supplied thumbnail grid and plays the exact owner's file without filesystem discovery", async () => {
  const owner = {
    name: "Photo archive", serverId: "owner/nas", libraryEpoch: "photos-7",
    isLocal: false, available: true, contractVersion: 1,
  };
  const album = "\\\\nas\\media\\Album";
  const chosen = { origin: DataOrigin.FileSystem, key: album + "\\Vol 2\\Extras\\001 #.JPG" };
  const items = [
    { origin: DataOrigin.FileSystem, key: album + "\\Vol 1\\001 #.JPG" },
    chosen,
    { origin: DataOrigin.FileSystem, key: album + "\\preview.jpg" },
  ];
  const onPlay = vi.fn();
  const user = userEvent.setup();
  const picker = () => render(
    <ResourceOwnerProvider resourceId={42} source={owner}>
      <Modal defaultVisible disableAnimation footer={false} title="Choose a playable file">
        <PlayableFilePicker items={items} resourceDirectory={album} resourceId={42} onPlay={onPlay} />
      </Modal>
    </ResourceOwnerProvider>,
  );
  const view = picker();
  expect(await screen.findByRole("button", { name: "preview.jpg" })).toBeVisible();
  const viewButton = screen.getByRole("button", { name: "fileExplorer.view.choose" });
  await user.click(viewButton);
  const dialog = screen.getByRole("dialog", { name: "Choose a playable file" });
  const menu = within(dialog).getByRole("menu");
  expect(menu.closest('[aria-hidden="true"]')).toBeNull();
  expect(within(menu).getByRole("menuitemradio", { name: "fileExplorer.view.list" })).toBeChecked();
  await user.click(within(menu).getByRole("menuitemradio", { name: "fileExplorer.view.thumbnails" }));

  const card = (name: string) => waitFor(() => {
    const grid = dialog.querySelector<HTMLElement>("[data-thumbnail-grid]")!;
    return within(grid).getByRole("button", { name });
  });
  const folder = await card("Vol 2");
  await user.click(folder);
  await user.click(await card("Extras"));
  expect(onPlay).not.toHaveBeenCalled();
  const file = await card("001 #.JPG");
  const url = new URL(file.querySelector("img")!.src);
  expect(url.pathname).toBe("/federation/local/management/owner%2Fnas/asset");
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    libraryEpoch: "photos-7", resourceId: "42", key: chosen.key, thumbnail: "true",
  });
  act(() => file.focus());
  await user.keyboard("[Enter]");
  expect(onPlay).toHaveBeenCalledExactlyOnceWith(chosen);
  view.unmount();

  picker();
  await user.click(await screen.findByRole("button", { name: "fileExplorer.view.choose" }));
  expect(screen.getByRole("menuitemradio", { name: "fileExplorer.view.thumbnails" })).toBeChecked();
  expect(filesystemRequest).not.toHaveBeenCalled();
});

it("keeps a mobile folder choice across discovery refreshes and resets when the owner or resource changes", async () => {
  const user = userEvent.setup();
  const onPlay = vi.fn();
  const picker = (id: number, serverId: string, name: string) => {
    const source = { name: serverId, serverId, libraryEpoch: "1", isLocal: false, available: true, contractVersion: 1 };
    const items = ["cover.jpg", `Vol 2/${name}`].map(path => ({
      origin: DataOrigin.FileSystem, key: `/books/${path}`,
    }));
    return (
      <ResourceOwnerProvider resourceId={id} source={source}>
        <PlayableFilePicker items={items} resourceId={id} resourceDirectory="/books" onPlay={onPlay} />
      </ResourceOwnerProvider>
    );
  };
  const view = render(picker(42, "library-a", "first.jpg"));
  const card = (name: string) => waitFor(() =>
    within(view.container.querySelector<HTMLElement>("[data-thumbnail-grid]")!).getByRole("button", { name }));
  await user.click(await screen.findByRole("button", { name: "fileExplorer.view.choose" }));
  await user.click(screen.getByRole("menuitemradio", { name: "fileExplorer.view.thumbnails" }));
  await user.click(await screen.findByRole("button", { name: "fileExplorer.thumbnails.showFolders" }));
  const overlay = await screen.findByRole("dialog");
  await user.click(await within(overlay).findByRole("button", { name: "Vol 2" }));
  expect(await card("first.jpg")).toBeVisible();

  view.rerender(picker(42, "library-a", "updated.jpg"));
  const updated = await card("updated.jpg");
  expect(screen.queryByRole("button", { name: "first.jpg" })).not.toBeInTheDocument();
  await user.click(updated);
  expect(onPlay).toHaveBeenCalledExactlyOnceWith({
    origin: DataOrigin.FileSystem, key: "/books/Vol 2/updated.jpg",
  });

  view.rerender(picker(43, "library-a", "next.jpg"));
  await user.click(await card("Vol 2"));
  expect(await card("next.jpg")).toBeVisible();
  view.rerender(picker(43, "library-b", "another.jpg"));
  expect(await card("cover.jpg")).toBeVisible();
  expect(screen.queryByRole("button", { name: "next.jpg" })).not.toBeInTheDocument();
  expect(filesystemRequest).not.toHaveBeenCalled();
});

it("activates supplied files and expands directories by keyboard or click without touching the filesystem", async () => {
  const activate = vi.fn();
  const user = userEvent.setup();
  const loadChildren = vi.fn().mockResolvedValue({
    childCount: 1,
    entries: [{ relativePath: "dir/leaf", name: "cover.jpg", isDirectory: false }],
  });
  const page = { directory: "", loadChildren, entries: [
    { relativePath: "dir", name: "Volume one", isDirectory: true, fileCount: 17 },
  ] };
  const view = render(<FileExplorer directoryPage={page} onActivateFile={activate}
    fileActionIcon={<span data-testid="play-icon" />} maxContentHeight={300} />);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  const directory = await screen.findByRole("button", { name: "Volume one" });
  expect(directory).toHaveAttribute("aria-expanded", "false");
  await user.click(directory);
  expect(directory).toHaveAttribute("aria-expanded", "true");
  expect(directory).toHaveAccessibleDescription("17 files");
  const file = await screen.findByRole("button", { name: "cover.jpg" });
  expect(within(file).getByTestId("play-icon")).toBeInTheDocument();
  expect(file.querySelector(".file-system-entry-icon")).toBeNull();
  await user.click(file);
  expect(activate).toHaveBeenCalledExactlyOnceWith("dir/leaf");
  activate.mockClear();
  act(() => directory.focus());
  await user.keyboard("[Space]");
  expect(screen.queryByRole("button", { name: "cover.jpg" })).not.toBeInTheDocument();
  await user.keyboard("[Enter]");
  const reopened = await screen.findByRole("button", { name: "cover.jpg" });
  act(() => reopened.focus());
  await user.keyboard("[Enter][Space]");
  expect(activate.mock.calls).toEqual([["dir/leaf"], ["dir/leaf"]]);
  expect(loadChildren).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(filesystemRequest).not.toHaveBeenCalled();
});

it("virtualizes a large supplied directory and reaches its last file by scrolling", async () => {
  const entries = Array.from({ length: 1200 }, (_, i) => ({
    relativePath: `album/${i}.jpg`, isDirectory: false,
  }));
  const page = { directory: "", entries: [{ relativePath: "album", isDirectory: true }],
    loadChildren: async () => ({ entries, childCount: entries.length }) };
  const activate = vi.fn();
  render(<FileExplorer directoryPage={page} onActivateFile={activate} maxContentHeight={300} />);
  await userEvent.click(await screen.findByRole("button", { name: "album" }));
  const first = await screen.findByRole("button", { name: "0.jpg" });
  expect(screen.queryByRole("button", { name: "1199.jpg" })).not.toBeInTheDocument();
  const viewport = first.closest(".ReactVirtualized__Grid")!;
  fireEvent.scroll(viewport, { target: { scrollTop: entries.length * MainLineHeight } });
  const last = await screen.findByRole("button", { name: "1199.jpg" });
  expect(screen.queryByRole("button", { name: "0.jpg" })).not.toBeInTheDocument();
  act(() => last.focus());
  await userEvent.keyboard("[Enter]");
  expect(activate).toHaveBeenCalledExactlyOnceWith("album/1199.jpg");
  expect(filesystemRequest).not.toHaveBeenCalled();
});
