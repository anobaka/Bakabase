import type * as ReactVirtualized from "react-virtualized";
import type * as Bakaui from "@/components/bakaui";

import { useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import type { AutoSizerProps } from "react-virtualized";
import ThumbnailBrowser, { defaultThumbnailSize, type ThumbnailBrowserProps, type ThumbnailEntry } from ".";

vi.mock("react-virtualized", async importOriginal => ({
  ...(await importOriginal<typeof ReactVirtualized>()),
  AutoSizer: ({ children }: AutoSizerProps) => children({ width: 520, height: 260 }),
}));
vi.mock("@/components/FileSystemEntryIcon", () => ({
  default: ({ path }: { path: string }) => <span data-testid="file-icon">{path}</span>,
}));
vi.mock("@/components/bakaui", async importOriginal => ({
  ...(await importOriginal<typeof Bakaui>()),
  Modal: ({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) =>
    <div role="dialog" aria-label={title}><button onClick={onClose}>close</button>{children}</div>,
}));

const root = "opaque-root";
const album = { path: "opaque-album", name: "Album", isDirectory: true, fileCount: 4 };
const jpg = { path: "original-key", name: "cover.jpg", isDirectory: false };
const note = { path: "note-id", name: "notes.txt", isDirectory: false };
const child = { path: "other-cover", name: "cover.jpg", isDirectory: false };
const sample: Record<string, readonly ThumbnailEntry[]> = { [root]: [album, jpg, note], [album.path]: [child] };
const grid = () => within(document.querySelector<HTMLElement>("[data-thumbnail-grid]")!);
function setup(overrides: Partial<ThumbnailBrowserProps> = {}) {
  const activate = vi.fn();
  const select = vi.fn();
  const menu = vi.fn();
  const load = vi.fn(async (path: string) => sample[path] ?? []);
  const navigate = vi.fn();
  const thumbnail = vi.fn((entry: ThumbnailEntry) => entry.path === note.path ? undefined : `/thumb/${entry.path}`);
  function Example() {
    const [directory, setDirectory] = useState(root);
    const [size, setSize] = useState<number>(defaultThumbnailSize);
    return <ThumbnailBrowser rootPath={root} rootLabel="Library" directory={directory} entries={sample[directory]!}
      size={size} onSizeChange={setSize} singleClickActivation
      onActivate={activate} onSelect={select} onContextMenu={menu} getThumbnailUrl={thumbnail}
      loadChildren={load} maxContentHeight={400} onNavigate={path => { navigate(path); setDirectory(path); }} {...overrides} />;
  }
  const view = render(<Example />);
  return { ...view, activate, select, menu, navigate, load, thumbnail };
}
afterEach(cleanup);

it("navigates using opaque keys, activates only the chosen directory's file and restores focus", async () => {
  const { activate, load, navigate } = setup();
  const folder = grid().getByRole("button", { name: "Album" });
  expect(folder.querySelector("img")).toHaveAttribute("src", "/thumb/opaque-album");
  expect(load).not.toHaveBeenCalled();
  await userEvent.click(folder);
  expect(navigate).toHaveBeenCalledWith(album.path);
  expect(load).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "fileExplorer.navigation.parent" })).toBeEnabled();
  await userEvent.click(grid().getByRole("button", { name: "cover.jpg" }));
  expect(activate.mock.calls[0]![0]).toBe(child.path);
  await userEvent.click(screen.getByRole("button", { name: "fileExplorer.navigation.parent" }));
  await waitFor(() => expect(grid().getByRole("button", { name: "Album" })).toHaveFocus());
});

it("navigates with the narrow-screen directory picker", async () => {
  const { navigate } = setup();
  await userEvent.click(screen.getByRole("button", { name: "fileExplorer.thumbnails.showFolders" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Album" }));
  expect(navigate).toHaveBeenCalledWith(album.path);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(grid().getByRole("button", { name: "cover.jpg" })).toHaveAttribute("data-entry-path", child.path);
});

it("lists nested folders on demand, retries a failed branch, and leaves the current page intact", async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue([
    child, { path: "nested-id", name: "Nested", isDirectory: true },
  ]);
  setup({ loadChildren: load });
  const tree = within(screen.getByRole("complementary", { name: "fileExplorer.thumbnails.folders" }));
  await userEvent.click(tree.getByRole("button", { name: "fileExplorer.contextMenu.expand Album" }));
  await userEvent.click(await tree.findByRole("button", { name: "fileExplorer.storage.retry Album" }));
  expect(await tree.findByRole("button", { name: "Nested" })).toBeVisible();
  expect(tree.queryByText("cover.jpg")).toBeNull();
  expect(grid().getByRole("button", { name: "cover.jpg" })).toHaveAttribute("data-entry-path", jpg.path);
  expect(load).toHaveBeenCalledTimes(2);
});

it("falls back after thumbnail errors and keeps selection, actions and activation independent", async () => {
  const { activate, select, menu, navigate } = setup({
    singleClickActivation: false, selectedPaths: [jpg.path],
    renderDetails: entry => entry.path === jpg.path ? <button>edit tag</button> : null,
  });
  const cover = grid().getByRole("button", { name: "cover.jpg" });
  const card = cover.parentElement!;
  expect(cover).toHaveAttribute("aria-pressed", "true");
  fireEvent.error(cover.querySelector("img")!);
  expect(within(cover).getByTestId("file-icon")).toBeVisible();
  expect(within(grid().getByRole("button", { name: "notes.txt" })).getByTestId("file-icon")).toBeVisible();
  await userEvent.click(within(card).getByText("edit tag"));
  expect(select).not.toHaveBeenCalled();
  await userEvent.click(cover);
  expect(select.mock.lastCall![0]).toBe(jpg.path);
  expect(activate).not.toHaveBeenCalled();
  await userEvent.dblClick(cover);
  expect(activate.mock.lastCall![0]).toBe(jpg.path);
  activate.mockClear();
  await userEvent.keyboard("{Enter}");
  expect(activate).toHaveBeenCalledExactlyOnceWith(jpg.path, expect.objectContaining({ type: "dblclick" }));
  fireEvent.contextMenu(cover);
  expect(menu.mock.lastCall![1]).toBe(jpg.path);
  await userEvent.click(within(card).getByRole("button", { name: "fileExplorer.row.actions" }));
  expect(menu).toHaveBeenCalledTimes(2);
  await userEvent.click(grid().getByRole("button", { name: "Album" }));
  expect(navigate).not.toHaveBeenCalled();
  await userEvent.click(grid().getByRole("button", { name: "fileExplorer.shortcut.enterDirectory Album" }));
  expect(navigate).toHaveBeenCalledWith(album.path);
});

it("refreshes already-expanded sidebar branches after a virtual index is replaced", async () => {
  const browser = (name: string) => <ThumbnailBrowser rootPath={root} directory={root}
    entries={sample[root]!} loadChildren={async () => [{ ...album, path: "child", name }]}
    listingVersion={name} onNavigate={vi.fn()} size={defaultThumbnailSize} onSizeChange={vi.fn()} singleClickActivation />;
  const view = render(browser("Old folder"));
  const tree = within(screen.getByRole("complementary"));
  await userEvent.click(tree.getByRole("button", { name: "fileExplorer.contextMenu.expand Album" }));
  expect(await tree.findByRole("button", { name: "Old folder" })).toBeVisible();
  view.rerender(browser("New folder"));
  expect(await tree.findByRole("button", { name: "New folder" })).toBeVisible();
  expect(tree.queryByRole("button", { name: "Old folder" })).toBeNull();
});

it("keeps a recorded file without an action read-only", () => {
  setup({ onActivate: undefined });
  expect(grid().getByRole("button", { name: "cover.jpg" })).toBeDisabled();
  expect(grid().getByRole("button", { name: "Album" })).toBeEnabled();
});

it("windows large directories and moves keyboard focus to an unmounted file", async () => {
  const entries = Array.from({ length: 1400 }, (_, i) => ({ path: `f${i}`, name: `${i}.jpg`, isDirectory: false }));
  const { activate, thumbnail } = setup({ entries });
  const first = grid().getByRole("button", { name: "0.jpg" });
  expect(grid().queryByRole("button", { name: "1399.jpg" })).toBeNull();
  expect(thumbnail.mock.calls.length).toBeLessThan(200);
  act(() => first.focus());
  await userEvent.keyboard("{End}");
  const last = await grid().findByRole("button", { name: "1399.jpg" });
  await waitFor(() => expect(last).toHaveFocus());
  await userEvent.keyboard("{Enter}");
  expect(activate).toHaveBeenCalledTimes(1);
  expect(activate.mock.lastCall![0]).toBe("f1399");
});

it("reaches the final thumbnail in one drag to the initially advertised scroll extent", async () => {
  const entries = Array.from({ length: 900 }, (_, i) => ({ path: `f${i}`, name: `${i}.jpg`, isDirectory: false }));
  setup({ entries, size: 218 });
  expect(screen.queryByRole("complementary")).toBeNull();
  const first = grid().getByRole("button", { name: "0.jpg" });
  const viewport = first.closest<HTMLElement>(".ReactVirtualized__Grid")!;
  const content = viewport.querySelector<HTMLElement>(".ReactVirtualized__Grid__innerScrollContainer")!;
  const bottom = parseFloat(content.style.height) - parseFloat(viewport.style.height);
  fireEvent.scroll(viewport, { target: { scrollTop: bottom } });
  expect(await grid().findByRole("button", { name: "899.jpg" })).toBeVisible();
  expect(grid().queryByRole("button", { name: "0.jpg" })).toBeNull();
});

it("fits a small grid, changes thumbnail size, and makes no requests while hidden", async () => {
  const { container } = setup({ entries: [jpg] });
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(screen.queryByRole("navigation")).toBeNull();
  const browser = container.querySelector<HTMLElement>(".thumbnail-browser")!;
  expect(browser.style.height).not.toContain("400px");
  await userEvent.click(grid().getByRole("button", { name: "fileExplorer.thumbnails.larger" }));
  expect(grid().getByRole("button", { name: "fileExplorer.thumbnails.larger" })).toBeDisabled();
  cleanup();
  const { thumbnail, load } = setup({ active: false });
  expect(thumbnail).not.toHaveBeenCalled();
  expect(load).not.toHaveBeenCalled();
});
