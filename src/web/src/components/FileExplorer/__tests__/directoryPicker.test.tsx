import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import FileExplorer from "../FileExplorer";
import { MainLineHeight } from "@/core/models/FileExplorer/Entry";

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
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  }));
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(500);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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
