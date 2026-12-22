import type { SearchOptions } from "@/hooks/useResourceSearch";
import type { ResourceSelectionKey } from "@/features/management/resourceIdentity";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ResourceTabContent from "../components/ResourceTabContent";

const PageSize = 6;
const TotalCount = 30; // 5 pages

const pageResources = (page: number) =>
  Array.from({ length: PageSize }, (_, i) => {
    const id = (page - 1) * PageSize + i + 1;

    return {
      id,
      path: `/p${page}/${id}`,
      displayName: `Resource ${id}`,
      tags: [],
    };
  });

const harness = vi.hoisted(() => ({
  restore: vi.fn(),
  failNextSearch: false,
  savedInitialPage: 1,
  saveCriteria: vi.fn(),
  searchCalls: [] as { page: number; mode: string }[],
  pendingResolver: null as (() => void) | null,
  holdNextSearch: false,
  latestGridProps: null as any,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("@/sdk/BApi", () => ({
  default: {
    resource: {
      putSavedSearchCriteria: harness.saveCriteria,
      getSavedSearch: harness.restore,
    },
    options: { patchResourceOptions: vi.fn(), patchUiOptions: vi.fn() },
  },
}));

vi.mock("@/stores/remoteAccess", () => ({
  useCanAdministerShownServer: () => true,
}));

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));

vi.mock("@/features/management/resourceSourcesContext", () => ({
  useResourceSources: () => ({
    sources: [],
    loading: false,
    error: undefined,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/stores/resourceEntities", () => ({
  getResourceEntity: (key: ResourceSelectionKey) => ({
    id: Number(key),
    path: `/${key}`,
    displayName: `Resource ${key}`,
    tags: [],
  }),
  useResourceEntitySignalRSync: vi.fn(),
}));

vi.mock("@/hooks/useResourceSearch", () => ({
  useResourceSearch: () => {
    const [resourceKeys, setResourceKeys] = useState<ResourceSelectionKey[]>([]);
    const [loading, setLoading] = useState(false);
    const [response, setResponse] = useState<
      { pageIndex: number; pageSize: number; totalCount: number } | undefined
    >(undefined);

    const search = React.useCallback(async (form: { page?: number }, options?: SearchOptions) => {
      const page = form.page ?? 1;
      const mode = options?.mode ?? "replace";

      harness.searchCalls.push({ page, mode });
      setLoading(true);
      if (harness.failNextSearch) {
        harness.failNextSearch = false;
        options?.onResult?.(0, "failed");
        setLoading(false);
        throw new Error("Search failed");
      }

      if (harness.holdNextSearch) {
        harness.holdNextSearch = false;
        await new Promise<void>((resolve) => {
          harness.pendingResolver = resolve;
        });
      }

      const items = pageResources(page);
      const keys = items.map((item) => item.id);

      setResourceKeys((prev) => {
        if (mode === "append") {
          const seen = new Set(prev);

          return [...prev, ...keys.filter((k) => !seen.has(k))];
        }
        if (mode === "prepend") {
          const seen = new Set(prev);

          return [...keys.filter((k) => !seen.has(k)), ...prev];
        }

        return keys;
      });

      options?.onPageApplied?.({
        mode,
        pageIndex: page,
        pageSize: PageSize,
        totalCount: TotalCount,
        keys,
        addedCount: keys.length,
      });

      setResponse({
        pageIndex: page,
        pageSize: PageSize,
        totalCount: TotalCount,
      });
      options?.onResult?.(TotalCount, "success");
      setLoading(false);

      return items;
    }, []);

    return {
      resources: [],
      resourceKeys,
      loading,
      loadingDetails: false,
      response,
      search,
      setResources: vi.fn(),
      reloadResources: vi.fn(),
      removeResources: vi.fn(),
      searchAllResourceKeys: vi.fn(async () => []),
      cancelResourceSelection: vi.fn(),
    };
  },
}));

vi.mock("@/stores/options", () => ({
  useUiOptionsStore: (selector?: (state: any) => unknown) => {
    const state = { initialized: true, data: { resource: { colCount: 3 } } };

    return selector ? selector(state) : state;
  },
  useResourceOptionsStore: (selector?: (state: any) => unknown) => {
    const state = { initialized: true, data: {} };

    return selector ? selector(state) : state;
  },
}));

vi.mock("@/stores/bTasks", () => ({
  useBTasksStore: Object.assign((selector: any) => selector({ tasks: [] }), {
    getState: () => ({ tasks: [] }),
  }),
  selectResourceMovingTask: () => () => undefined,
}));

vi.mock("@/stores/resourceMovePanel", () => ({
  bindMovePayload: (value: any) => value,
  clearMovePanelContext: vi.fn(),
  setMovePanelContext: vi.fn(),
  setMovePanelDragging: vi.fn(),
  RESOURCE_MOVE_MIME: "move",
  RESOURCE_MOVE_SUBMITTED_EVENT: "move-submitted",
  RESOURCE_MOVE_UPDATED_EVENT: "move-updated",
  selectPanelResourceReservation: () => () => undefined,
  useResourceMovePanelStore: Object.assign((selector: any) => selector({ panelEnabled: false }), {
    getState: () => ({ panelEnabled: false }),
  }),
}));

vi.mock("@/components/ResizablePanelDivider", () => ({
  default: ({ leftPanel, rightPanel }: any) => (
    <>
      {leftPanel}
      {rightPanel}
    </>
  ),
}));

vi.mock("../components/FilterPanel", () => ({
  default: ({ selectedResourceCount }: any) => (
    <div data-testid="selected-count">{selectedResourceCount}</div>
  ),
}));

vi.mock("../components/Resources", async () => {
  const React = await import("react");

  return {
    default: React.forwardRef((props: any, ref) => {
      harness.latestGridProps = props;
      React.useImperativeHandle(ref, () => ({
        measure: vi.fn(),
        rearrange: vi.fn(),
        scrollToTop: vi.fn(),
      }));

      return (
        <div
          data-item-keys={JSON.stringify(props.itemKeys)}
          data-scroll-reset-token={props.scrollResetToken}
          data-testid="mock-resources-grid"
        >
          {Array.from({ length: props.cellCount }, (_, index) =>
            props.renderCell({
              columnIndex: index % props.columnCount,
              rowIndex: Math.floor(index / props.columnCount),
              style: {},
            }),
          )}
        </div>
      );
    }),
  };
});

vi.mock("@/components/Resource", () => ({
  default: (props: any) => (
    <div data-id={props.resourceKey}>
      <button
        data-testid={`card-${props.resourceKey}`}
        onClick={(event) => props.onSelectKey?.(props.resourceKey, event.shiftKey)}
      >
        {props.resourceKey}:{String(props.selected)}
      </button>
    </div>
  ),
}));

beforeEach(() => {
  harness.restore.mockReset().mockImplementation(async () => ({
    data: { search: { page: harness.savedInitialPage, pageSize: PageSize } },
  }));
  harness.failNextSearch = false;
  harness.savedInitialPage = 1;
  harness.saveCriteria.mockReset().mockImplementation(async ({ page }) => {
    harness.savedInitialPage = page;

    return { code: 0 };
  });
  harness.searchCalls = [];
  harness.pendingResolver = null;
  harness.holdNextSearch = false;
  harness.latestGridProps = null;
});

afterEach(cleanup);

describe("ResourceTabContent quick jump and upward previous-page loading", () => {
  it("lets the user retry criteria and query failures on the restored page", async () => {
    harness.savedInitialPage = 2;
    harness.restore.mockRejectedValueOnce(new Error("Read failed"));
    harness.failNextSearch = true;
    render(<ResourceTabContent activated searchId="retry" />);
    const retry = async () => {
      expect(await screen.findByRole("alert")).toBeVisible();
      expect(screen.queryByText("resource.empty.title")).toBeNull();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "common.action.retry" }));
      });
    };

    await retry();
    await retry();
    expect(await screen.findByTestId("card-7")).toBeVisible();
    expect(harness.restore).toHaveBeenCalledTimes(2);
    expect(harness.searchCalls.map((request) => request.page)).toEqual([2, 2]);
  });

  it("shows one page loader until the first search returns and then reveals the grid", async () => {
    harness.holdNextSearch = true;
    render(<ResourceTabContent activated searchId="slow" />);

    expect(await screen.findByText("common.state.loading")).toBeVisible();
    expect(screen.queryByText("resource.empty.title")).toBeNull();
    expect(screen.queryByText("resource.search.searching")).toBeNull();
    await act(async () => harness.pendingResolver?.());
    expect(await screen.findByTestId("card-1")).toBeVisible();
    expect(screen.queryByText("common.state.loading")).toBeNull();
  });

  it("restores the visible page of this tab after scrolling, without saving a prefetch", async () => {
    const tab = <ResourceTabContent activated searchId="scroll-tab" />;
    const view = render(tab);
    const scroll = (scrollTop: number) =>
      harness.latestGridProps.onScroll({
        clientHeight: 200,
        clientWidth: 300,
        scrollHeight: 600,
        scrollLeft: 0,
        scrollTop,
        scrollWidth: 300,
      });

    await screen.findByTestId("card-1");
    await act(async () => scroll(300));
    const nextPageCard = await screen.findByTestId("card-7");

    expect(harness.saveCriteria).not.toHaveBeenCalled();
    // jsdom has no layout. Put the first row of page 2 in the viewport center.
    Object.defineProperty(nextPageCard.closest("[data-resource-selection-key]")!, "offsetTop", {
      value: 200,
    });
    act(() => scroll(100));
    await waitFor(() =>
      expect(harness.saveCriteria).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ page: 2 }),
        { id: "scroll-tab" },
      ),
    );
    view.unmount();
    render(tab);
    await screen.findByTestId("card-7");
    expect(harness.searchCalls.at(-1)).toEqual({ page: 2, mode: "replace" });
    expect(screen.queryByTestId("card-1")).toBeNull();
  });

  it("jumps directly to a target page via the pagination quick jumper and resets scroll", async () => {
    render(<ResourceTabContent activated searchId="tab-1" />);

    const jumpInput = (await screen.findByLabelText(
      "common.pagination.pageNumber",
    )) as HTMLInputElement;

    expect(jumpInput.placeholder).toBe("1");
    const tokenBefore = Number(
      screen.getByTestId("mock-resources-grid").getAttribute("data-scroll-reset-token"),
    );

    fireEvent.change(jumpInput, { target: { value: "4" } });
    fireEvent.submit(jumpInput.closest("form")!);

    await waitFor(() => expect(harness.searchCalls).toContainEqual({ page: 4, mode: "replace" }));
    await waitFor(() => expect(jumpInput.placeholder).toBe("4"));

    const grid = screen.getByTestId("mock-resources-grid");

    expect(JSON.parse(grid.getAttribute("data-item-keys")!)).toEqual([19, 20, 21, 22, 23, 24]);
    expect(Number(grid.getAttribute("data-scroll-reset-token"))).toBeGreaterThan(tokenBefore);
  });

  it("loads previous pages on scroll-to-top, stops at page 1, and appends from the highest loaded page", async () => {
    harness.savedInitialPage = 3;
    render(<ResourceTabContent activated searchId="tab-2" />);

    await screen.findByTestId("card-13");
    expect(harness.searchCalls).toEqual([{ page: 3, mode: "replace" }]);

    // Hold page 2 prepend to verify top loading indicator & duplicate-request guard
    harness.holdNextSearch = true;
    act(() => {
      harness.latestGridProps.onScrollToTop();
    });

    expect(await screen.findByText("resource.search.loadingPreviousPage")).toBeTruthy();
    expect(screen.queryByText("resource.search.searching")).toBeNull();

    // A second scroll-to-top while prepend is in flight must be ignored
    act(() => {
      harness.latestGridProps.onScrollToTop();
    });
    expect(harness.searchCalls).toEqual([
      { page: 3, mode: "replace" },
      { page: 2, mode: "prepend" },
    ]);

    await act(async () => {
      harness.pendingResolver?.();
    });

    await waitFor(() =>
      expect(screen.queryByText("resource.search.loadingPreviousPage")).toBeNull(),
    );
    expect(
      JSON.parse(screen.getByTestId("mock-resources-grid").getAttribute("data-item-keys")!),
    ).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);

    // Scrolling to bottom after prepending page 2 must append page 4 (NOT page 3!)
    await act(async () => {
      harness.latestGridProps.onScroll({
        clientHeight: 600,
        clientWidth: 800,
        scrollHeight: 700,
        scrollLeft: 0,
        scrollTop: 550,
        scrollWidth: 800,
      });
    });

    await waitFor(() => expect(harness.searchCalls).toContainEqual({ page: 4, mode: "append" }));
    expect(harness.searchCalls.filter((c) => c.page === 3 && c.mode === "append")).toHaveLength(0);

    // Prepend page 1
    await act(async () => {
      harness.latestGridProps.onScrollToTop();
    });
    await waitFor(() => expect(harness.searchCalls).toContainEqual({ page: 1, mode: "prepend" }));
    expect(
      JSON.parse(screen.getByTestId("mock-resources-grid").getAttribute("data-item-keys")!).slice(
        0,
        6,
      ),
    ).toEqual([1, 2, 3, 4, 5, 6]);

    // Once at page 1, scrolling up at top must stop and trigger no further requests
    const countAtPage1 = harness.searchCalls.length;

    await act(async () => {
      harness.latestGridProps.onScrollToTop();
    });
    expect(harness.searchCalls).toHaveLength(countAtPage1);
  });

  it("does nothing on scroll-to-top when already starting on page 1", async () => {
    harness.savedInitialPage = 1;
    render(<ResourceTabContent activated searchId="tab-3" />);

    await screen.findByTestId("card-1");
    expect(harness.searchCalls).toEqual([{ page: 1, mode: "replace" }]);

    await act(async () => {
      harness.latestGridProps.onScrollToTop();
    });
    expect(harness.searchCalls).toEqual([{ page: 1, mode: "replace" }]);
  });

  it("shifts the Shift+Click range selection anchor after prepending a previous page", async () => {
    harness.savedInitialPage = 2;
    render(<ResourceTabContent activated searchId="tab-4" />);

    // Page 2 has keys 7..12. Click card 8 (index 1).
    fireEvent.click(await screen.findByTestId("card-8"), { ctrlKey: true });
    expect(screen.getByTestId("selected-count").textContent).toBe("1");

    // Prepend page 1 (keys 1..6). Card 8 is now at index 7; card 5 is at index 4.
    await act(async () => {
      harness.latestGridProps.onScrollToTop();
    });
    await screen.findByTestId("card-5");

    // Shift+Click card 5 should select cards 5, 6, 7, 8 (4 items total).
    fireEvent.click(screen.getByTestId("card-5"), { shiftKey: true });
    expect(screen.getByTestId("selected-count").textContent).toBe("4");
  });
});
