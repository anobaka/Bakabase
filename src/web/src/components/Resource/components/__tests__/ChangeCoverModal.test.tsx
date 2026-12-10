import type { Resource } from "@/core/models/Resource";
import type * as Bakaui from "@/components/bakaui";
import type * as ReactI18next from "react-i18next";

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/components/FileExplorer/FileExplorer";
import ChangeCoverModal from "../ChangeCoverModal";

import { CoverSaveMode } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  getCandidates: vi.fn(),
  saveCoverFromFile: vi.fn(),
  deleteResourceFiles: vi.fn(),
  toastSuccess: vi.fn(),
  toastDanger: vi.fn(),
}));

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn(), createWindow: vi.fn() }),
}));
vi.mock("@/components/FileExplorer/components/ContextMenu", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/RightOperations", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/TailingOperations", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/WrapModal", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/ExtractModal", () => ({ default: () => null }));
vi.mock("@/components/FolderSelector", () => ({ default: () => null }));
vi.mock("@/components/MediaPlayer", () => ({ default: () => null }));

vi.mock("@/components/bakaui", async (importOriginal) => {
  const actual = await importOriginal<typeof Bakaui>();

  return {
    ...actual,
    toast: {
      ...actual.toast,
      success: mocks.toastSuccess,
      danger: mocks.toastDanger,
    },
  };
});

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactI18next>()),
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en" },
  }),
}));

const api = {
  resource: {
    getResourceCoverCandidates: mocks.getCandidates,
    saveCoverFromFile: mocks.saveCoverFromFile,
    deleteResourceFiles: mocks.deleteResourceFiles,
  },
} as any;

const resource = {
  id: 42,
  path: "/library/album",
  isFile: false,
  hasLocalPath: true,
} as Resource;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(420);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(420);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ChangeCoverModal", () => {
  it("opens in thumbnail mode by default and saves the clicked image as the new cover", async () => {
    mocks.getCandidates.mockResolvedValue({
      code: 0,
      data: ["/library/album/001.jpg", "/library/album/002.png"],
    });
    mocks.saveCoverFromFile.mockResolvedValue({ code: 0 });
    const onCoverChanged = vi.fn();
    const user = userEvent.setup();

    render(<ChangeCoverModal api={api} resource={resource} onCoverChanged={onCoverChanged} />);

    const dialog = await screen.findByRole("dialog");
    const grid = await waitFor(() => {
      const el = dialog.querySelector<HTMLElement>("[data-thumbnail-grid]");

      expect(el).not.toBeNull();
      return el!;
    });

    const imageCard = await within(grid).findByRole("button", { name: "002.png" });

    await user.click(imageCard);

    await waitFor(() =>
      expect(mocks.saveCoverFromFile).toHaveBeenCalledExactlyOnceWith(42, {
        filePath: "/library/album/002.png",
        saveMode: CoverSaveMode.Replace,
      }),
    );
    expect(onCoverChanged).toHaveBeenCalledTimes(1);
    expect(mocks.toastSuccess).toHaveBeenCalledWith("resource.changeCover.saveSuccess");
  });

  it("deletes an unwanted ad image in place without closing, then allows selecting another cover", async () => {
    mocks.getCandidates.mockResolvedValue({
      code: 0,
      data: ["/library/album/000_ad.jpg", "/library/album/001_cover.jpg"],
    });
    mocks.deleteResourceFiles.mockResolvedValue({ code: 0 });
    mocks.saveCoverFromFile.mockResolvedValue({ code: 0 });
    const onCoverChanged = vi.fn();
    const user = userEvent.setup();

    render(<ChangeCoverModal api={api} resource={resource} onCoverChanged={onCoverChanged} />);

    const deleteButton = await screen.findByRole("button", {
      name: "resource.changeCover.deleteFile 000_ad.jpg",
    });

    await user.click(deleteButton);
    const confirmDelete = await screen.findByRole("button", {
      name: "resource.changeCover.deleteConfirmAction",
    });

    await user.click(confirmDelete);

    await waitFor(() =>
      expect(mocks.deleteResourceFiles).toHaveBeenCalledExactlyOnceWith(42, {
        filePaths: ["/library/album/000_ad.jpg"],
      }),
    );
    expect(mocks.saveCoverFromFile).not.toHaveBeenCalled();

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "000_ad.jpg" })).not.toBeInTheDocument(),
    );

    const realCover = await screen.findByRole("button", { name: "001_cover.jpg" });

    await user.click(realCover);
    await waitFor(() =>
      expect(mocks.saveCoverFromFile).toHaveBeenCalledExactlyOnceWith(42, {
        filePath: "/library/album/001_cover.jpg",
        saveMode: CoverSaveMode.Replace,
      }),
    );
  });

  it("uses owner-scoped thumbnail URLs for remote managed resources", async () => {
    const owner = {
      name: "NAS",
      serverId: "nas-1",
      libraryEpoch: "epoch-9",
      isLocal: false,
      available: true,
      contractVersion: 1,
    };

    mocks.getCandidates.mockResolvedValue({
      code: 0,
      data: ["/library/album/poster.jpg"],
    });

    render(<ChangeCoverModal api={api} owner={owner} resource={resource} />);

    const poster = await screen.findByRole("button", { name: "poster.jpg" });
    const img = poster.querySelector("img");

    expect(img).not.toBeNull();
    const url = new URL(img!.src);

    expect(url.pathname).toBe("/federation/local/management/nas-1/asset");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      libraryEpoch: "epoch-9",
      resourceId: "42",
      key: "/library/album/poster.jpg",
      thumbnail: "true",
    });
  });
});
