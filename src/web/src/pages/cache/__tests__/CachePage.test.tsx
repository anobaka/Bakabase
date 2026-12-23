import type { ManagementSource } from "@/features/management/api";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CachePage from "..";

import { BakaUIProvider } from "@/components/bakaui-next";
import { ResourceCacheType } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  management: vi.fn(),
  refreshSources: vi.fn(),
  getCacheOverview: vi.fn(),
  deleteAll: vi.fn(),
  deleteLib: vi.fn(),
  deleteUnassociated: vi.fn(),
  clearTemp: vi.fn(),
  clearAi: vi.fn(),
  rebuild: vi.fn(),
  fetch: vi.fn(),
  toastSuccess: vi.fn(),
  toastWarning: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${JSON.stringify(values)}` : key,
  }),
}));
vi.mock("@/features/management/useManagementSources", () => ({
  useManagementSources: mocks.management,
}));
vi.mock("@/features/management/DeviceDot", () => ({ default: () => null }));
vi.mock("@/components/bakaui", async () => {
  const actual = await vi.importActual<any>("@heroui/react");

  return {
    ...actual,
    toast: {
      success: mocks.toastSuccess,
      warning: mocks.toastWarning,
      danger: vi.fn(),
    },
  };
});
vi.mock("@/sdk/BApi", () => ({
  default: {
    cache: {
      getCacheOverview: mocks.getCacheOverview,
      deleteAllResourceCacheByCacheType: mocks.deleteAll,
      deleteResourceCacheByMediaLibraryIdAndCacheType: mocks.deleteLib,
      deleteUnassociatedResourceCacheByCacheType: mocks.deleteUnassociated,
      clearTemporaryCache: mocks.clearTemp,
      clearExpiredAiCache: mocks.clearAi,
      rebuildResourceCache: mocks.rebuild,
    },
  },
}));

const localSource: ManagementSource = {
  serverId: "self",
  name: "Mac Studio",
  libraryEpoch: "epoch-self",
  isLocal: true,
  available: true,
  contractVersion: 1,
};

const nasSource: ManagementSource = {
  serverId: "nas",
  name: "Living Room NAS",
  libraryEpoch: "epoch-nas",
  isLocal: false,
  available: true,
  contractVersion: 1,
};

const offlineSource: ManagementSource = {
  serverId: "pc",
  name: "Bedroom PC",
  libraryEpoch: "epoch-pc",
  isLocal: false,
  available: false,
  contractVersion: 1,
};

const localOverviewData = {
  totalResourceCount: 100,
  totalResourceCacheCountMap: {
    [ResourceCacheType.Covers]: 80,
    [ResourceCacheType.PlayableFiles]: 90,
  },
  mediaLibraryCaches: [
    {
      mediaLibraryId: 1,
      mediaLibraryName: "Anime",
      resourceCount: 100,
      resourceCacheCountMap: {
        [ResourceCacheType.Covers]: 80,
        [ResourceCacheType.PlayableFiles]: 90,
      },
    },
  ],
  disableCoverCache: false,
  disablePlayableFileCache: false,
  aiCache: { enabled: true, totalCount: 12, expiredCount: 4 },
  storage: {
    coverBytes: 10 * 1024 * 1024,
    coverFileCount: 80,
    temporaryBytes: 5 * 1024 * 1024,
    temporaryFileCount: 20,
    enhancerBytes: 2 * 1024 * 1024,
    browserBytes: 0,
    federationBytes: 1024 * 1024,
    totalAppDataBytes: 50 * 1024 * 1024,
    fromCache: true,
    partial: false,
  },
};

const nasOverviewData = {
  totalResourceCount: 50,
  totalResourceCacheCountMap: {
    [ResourceCacheType.Covers]: 40,
    [ResourceCacheType.PlayableFiles]: 50,
  },
  mediaLibraryCaches: [
    {
      mediaLibraryId: 10,
      mediaLibraryName: "Movies 4K",
      resourceCount: 50,
      resourceCacheCountMap: {
        [ResourceCacheType.Covers]: 40,
        [ResourceCacheType.PlayableFiles]: 50,
      },
    },
  ],
  disableCoverCache: false,
  disablePlayableFileCache: false,
  aiCache: { enabled: true, totalCount: 3, expiredCount: 1 },
  storage: {
    coverBytes: 20 * 1024 * 1024,
    coverFileCount: 40,
    temporaryBytes: 2 * 1024 * 1024,
    temporaryFileCount: 5,
    enhancerBytes: 0,
    browserBytes: 0,
    federationBytes: 0,
    totalAppDataBytes: 30 * 1024 * 1024,
    fromCache: true,
    partial: false,
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.management.mockReturnValue({
    sources: [localSource, nasSource, offlineSource],
    refresh: mocks.refreshSources,
  });
  mocks.getCacheOverview.mockResolvedValue({ code: 0, data: localOverviewData });
  mocks.deleteAll.mockResolvedValue({ code: 0 });
  mocks.deleteLib.mockResolvedValue({ code: 0 });
  mocks.clearTemp.mockResolvedValue({ code: 0, data: { deletedFileCount: 20, freedBytes: 5 * 1024 * 1024 } });
  mocks.clearAi.mockResolvedValue({ code: 0 });
  mocks.rebuild.mockResolvedValue({ code: 0 });
  mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ code: 0, data: nasOverviewData })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("CachePage", () => {
  it("aggregates local and online paired devices inline, shows offline banner, and switches views", async () => {
    render(
      <MemoryRouter>
        <BakaUIProvider>
          <CachePage />
        </BakaUIProvider>
      </MemoryRouter>,
    );

    // Wait for both local and remote NAS overview to load.
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    expect((await screen.findAllByText(/Living Room NAS/)).length).toBeGreaterThan(0);
    // Offline device shows inline non-blocking banner.
    expect(screen.getByText(/cache\.device\.offlineBanner.*Bedroom PC/)).toBeVisible();
    // Combined clearable bytes: (10+5) + (20+2) = 37 MB.
    expect(screen.getByText("37.0 MB")).toBeVisible();

    // Switch to Library dimension and verify both local and remote libraries appear inline.
    fireEvent.click(screen.getByRole("button", { name: "cache.view.library" }));
    expect(await screen.findByText("Anime")).toBeVisible();
    expect(screen.getByText("Movies 4K")).toBeVisible();

    // Switch to Device comparison dimension.
    fireEvent.click(screen.getByRole("button", { name: "cache.view.device" }));
    expect(screen.getAllByText(/cache\.device\.totalUsage/).length).toBe(2);
  });

  it("requires confirmation before clearing temporary cache and calls the API only after confirm", async () => {
    mocks.management.mockReturnValue({
      sources: [localSource],
      refresh: mocks.refreshSources,
    });

    render(
      <MemoryRouter>
        <BakaUIProvider>
          <CachePage />
        </BakaUIProvider>
      </MemoryRouter>,
    );

    const clearTempBtn = await screen.findByRole("button", { name: /cache\.action\.clearTempAll/ });

    fireEvent.click(clearTempBtn);
    expect(mocks.clearTemp).not.toHaveBeenCalled();

    const confirmBtn = await screen.findByRole("button", { name: "cache.action.confirmClear" });

    fireEvent.click(confirmBtn);
    await waitFor(() => expect(mocks.clearTemp).toHaveBeenCalledTimes(1));
  });
});
