import type * as Zustand from "zustand";
import type { BakabaseInsideWorldBusinessComponentsConfigurationsModelsDomainResourceOptionsSavedSearch as SavedSearch } from "@/sdk/Api";

import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ResourcePage from "../index";
import { normalizeTabColor } from "../components/ResourceTabBar/tabColors";

import { useResourceOptionsStore } from "@/stores/options";
import { usePendingSearchStore } from "@/stores/pendingSearch";
import { PropertyType, SearchCombinator } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  dark: false,
  language: "cn",
  save: vi.fn(),
  getSaved: vi.fn(),
  getAllSaved: vi.fn(),
  rename: vi.fn(),
  setColor: vi.fn(),
  remove: vi.fn(),
  removeMany: vi.fn(),
  reorder: vi.fn(),
  onDragEnd: null as
    | ((event: { active: { id: string }; over: { id: string } | null }) => void)
    | null,
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: mocks.language },
    t: (key: string) => key,
  }),
}));

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ isDarkMode: mocks.dark }),
}));

vi.mock("@dnd-kit/core", async () => {
  const actual = await vi.importActual<Record<string, any>>("@dnd-kit/core");

  return {
    ...actual,
    DndContext: ({ children, onDragEnd }: any) => {
      mocks.onDragEnd = onDragEnd;

      return <>{children}</>;
    },
  };
});

vi.mock("react-color", () => ({
  SketchPicker: ({ color, onChange, onChangeComplete }: any) => (
    <div data-testid="sketch-picker" data-color={color}>
      <button
        type="button"
        onClick={() => {
          onChange?.({ hex: "#12ab34" });
          onChangeComplete?.({ hex: "#12ab34" });
        }}
      >
        pick-custom-color
      </button>
    </div>
  ),
}));

vi.mock("@/sdk/BApi", () => ({
  default: {
    baseUrl: "http://localhost",
    resource: {
      saveNewResourceSearch: mocks.save,
      getSavedSearch: mocks.getSaved,
      getSavedSearches: mocks.getAllSaved,
      putSavedSearchName: mocks.rename,
      putSavedSearchColor: mocks.setColor,
      putSavedSearchOrder: mocks.reorder,
      deleteSavedSearch: mocks.remove,
      deleteSavedSearches: mocks.removeMany,
    },
  },
}));

vi.mock("@/features/management/useManagementSources", () => ({
  useManagementSources: () => ({
    sources: [{ isLocal: true, serverId: "this-server", libraryEpoch: "epoch" }],
    loading: false,
    refresh: vi.fn(),
  }),
}));

vi.mock("@/components/bakaui", () => ({
  Button: ({
    children,
    onPress,
    isDisabled,
    isIconOnly: _isIconOnly,
    variant: _variant,
    size: _size,
    ...rest
  }: any) => (
    <button disabled={isDisabled} type="button" onClick={onPress} {...rest}>
      {children}
    </button>
  ),
  Input: ({
    value,
    onValueChange,
    isClearable: _isClearable,
    startContent: _startContent,
    classNames: _classNames,
    size: _size,
    variant: _variant,
    ...rest
  }: any) => (
    <input value={value ?? ""} onChange={(e) => onValueChange?.(e.target.value)} {...rest} />
  ),
  Popover: ({ trigger, children, visible, onVisibleChange }: any) => (
    <div>
      {React.cloneElement(trigger, {
        onPress: () => onVisibleChange?.(!visible),
      })}
      {visible ? <div data-testid="switcher-popover">{children}</div> : null}
    </div>
  ),
  Tooltip: ({ children }: any) => <>{children}</>,
}));

vi.mock("@/stores/options", async () => {
  const { create } = await vi.importActual<typeof Zustand>("zustand");

  return {
    useResourceOptionsStore: create(() => ({ initialized: false, data: { savedSearches: [] } })),
  };
});

vi.mock("../components/ResourceTabContent", () => ({
  default: (props: any) => (
    <div data-active={String(props.activated)} data-search-id={props.searchId} />
  ),
}));

vi.mock("../components/RecentlyPlayedDrawer", () => ({ default: () => null }));
vi.mock("../components/SearchSummary", () => ({
  default: () => null,
  hasSearchSummary: () => false,
}));
vi.mock("@/components/ResourceMovePanel", () => ({
  default: () => null,
  ResourceMovePanelDock: () => null,
}));

const makeTab = (id: string, name: string, color?: string): SavedSearch => ({
  id,
  name,
  color,
  search: { page: 1, pageSize: 50 },
  displayMode: 1,
});

const tabOrder = () => screen.getAllByRole("tab").map((el) => el.getAttribute("data-tab-id"));

const setOptions = (initialized: boolean, savedSearches: SavedSearch[] = []) => {
  useResourceOptionsStore.setState({
    initialized,
    data: { ...useResourceOptionsStore.getState().data, savedSearches },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.dark = false;
  mocks.language = "cn";
  mocks.onDragEnd = null;
  mocks.save.mockReset();
  mocks.getSaved.mockReset().mockResolvedValue({ data: undefined });
  mocks.getAllSaved.mockReset().mockResolvedValue({ data: [] });
  mocks.rename.mockReset().mockResolvedValue({ code: 0 });
  mocks.setColor.mockReset().mockResolvedValue({ code: 0 });
  mocks.remove.mockReset().mockResolvedValue({ code: 0 });
  mocks.removeMany.mockReset().mockResolvedValue({ code: 0 });
  mocks.reorder.mockReset().mockResolvedValue({ code: 0 });
  localStorage.clear();
  usePendingSearchStore.setState({ pendingSearch: undefined });
  setOptions(false, []);
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("ResourceTabBar interactions", () => {
  it("tracks the host theme and language without remounting tabs or discarding a rename", async () => {
    setOptions(true, [makeTab("t1", "Films")]);
    const { container, rerender } = render(<ResourcePage />);
    const tab = await screen.findByRole("tab");
    const scope = container.querySelector(".bk-resource-page");

    expect(scope).toHaveAttribute("data-bk-theme", "light");
    expect(scope).toHaveAttribute("lang", "zh-CN");
    fireEvent.keyDown(tab, { key: "F2" });
    const field = await screen.findByLabelText("resource.tab.rename");

    fireEvent.change(field, { target: { value: "New name" } });
    mocks.dark = true;
    mocks.language = "en-US";
    rerender(<ResourcePage />);
    expect(scope).toHaveAttribute("data-bk-theme", "dark");
    expect(scope).toHaveAttribute("lang", "en-US");
    expect(screen.getByRole("tab")).toBe(tab);
    expect(screen.getByLabelText("resource.tab.rename")).toHaveValue("New name");
    expect(mocks.rename).not.toHaveBeenCalled();
  });

  it("renders a constant-height tab bar with '+' even with a single tab, hiding close and switcher", async () => {
    setOptions(true, [makeTab("t1", "All resources")]);

    render(<ResourcePage />);

    const tabs = await screen.findAllByRole("tab");

    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveTextContent("All resources");
    expect(screen.getByLabelText("resource.tab.newTab")).toBeTruthy();
    expect(screen.queryByLabelText("resource.tab.close")).toBeNull();
    expect(screen.queryByLabelText("resource.tab.allTabs")).toBeNull();

    // Clicking '+' creates a blank tab and activates it
    mocks.save.mockResolvedValueOnce({ data: makeTab("t2", "") });
    await act(async () => {
      fireEvent.click(screen.getByLabelText("resource.tab.newTab"));
    });

    expect(mocks.save).toHaveBeenCalledWith({
      search: { page: 1, pageSize: 50 },
      displayMode: 1,
    });
    expect(tabOrder()).toEqual(["t1", "t2"]);
    expect(screen.getByLabelText("resource.tab.allTabs")).toHaveTextContent("2");
  });

  it("supports inline rename, Escape cancel, and resetting to auto-name via empty string or menu", async () => {
    setOptions(true, [makeTab("t1", "Custom A"), makeTab("t2", "Custom B")]);
    mocks.getAllSaved.mockResolvedValue({
      data: [
        {
          id: "t1",
          name: "Custom A",
          displayMode: 1,
          search: {
            page: 1,
            pageSize: 50,
            group: {
              combinator: SearchCombinator.And,
              disabled: false,
              filters: [
                {
                  disabled: false,
                  bizValue: "Auto Anime",
                  property: { type: PropertyType.SingleLineText },
                },
              ],
            },
          },
        },
      ],
    });

    render(<ResourcePage />);
    await waitFor(() => expect(mocks.getAllSaved).toHaveBeenCalledTimes(1));

    // Escape cancels rename without calling API
    fireEvent.doubleClick(screen.getByText("Custom A"));
    const input = screen.getByLabelText("resource.tab.rename");

    fireEvent.change(input, { target: { value: "Aborted" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(mocks.rename).not.toHaveBeenCalled();
    expect(screen.getByText("Custom A")).toBeTruthy();

    // Context menu -> Reset to auto name clears custom name and falls back to auto filter name
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    await act(async () => {
      fireEvent.click(await screen.findByText("resource.tab.resetAutoName"));
    });

    expect(mocks.rename).toHaveBeenCalledWith("", { id: "t1" });
    expect(screen.getByText("Auto Anime")).toBeTruthy();
  });

  it("reorders tabs on drag end, persists order, and rolls back on failure", async () => {
    setOptions(true, [makeTab("t1", "One"), makeTab("t2", "Two"), makeTab("t3", "Three")]);

    render(<ResourcePage />);
    expect(tabOrder()).toEqual(["t1", "t2", "t3"]);

    await act(async () => {
      mocks.onDragEnd?.({ active: { id: "t3" }, over: { id: "t1" } });
    });

    expect(tabOrder()).toEqual(["t3", "t1", "t2"]);
    expect(mocks.reorder).toHaveBeenCalledWith(["t3", "t1", "t2"]);

    // Rollback when API fails
    mocks.reorder.mockResolvedValueOnce({ code: 500 });
    await act(async () => {
      mocks.onDragEnd?.({ active: { id: "t2" }, over: { id: "t3" } });
    });

    await waitFor(() => expect(tabOrder()).toEqual(["t3", "t1", "t2"]));
  });

  it("supports duplicate, middle-click close, close others, and close tabs to the right", async () => {
    setOptions(true, [
      makeTab("t1", "First"),
      makeTab("t2", "Second"),
      makeTab("t3", "Third"),
      makeTab("t4", "Fourth"),
    ]);

    render(<ResourcePage />);
    expect(tabOrder()).toEqual(["t1", "t2", "t3", "t4"]);

    // Duplicate t1 -> inserted right after t1 and persisted in order
    mocks.save.mockResolvedValueOnce({ data: makeTab("t1_copy", "First Copy") });
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    await act(async () => {
      fireEvent.click(await screen.findByText("resource.tab.duplicate"));
    });

    expect(tabOrder()).toEqual(["t1", "t1_copy", "t2", "t3", "t4"]);
    expect(mocks.reorder).toHaveBeenCalledWith(["t1", "t1_copy", "t2", "t3", "t4"], {
      showErrorToast: false,
    });

    // Middle-click inactive tab t2 closes it while keeping t1_copy active
    await act(async () => {
      fireEvent(
        screen.getAllByRole("tab")[2],
        new MouseEvent("auxclick", { bubbles: true, button: 1 }),
      );
    });
    expect(mocks.remove).toHaveBeenCalledWith({ id: "t2" });
    expect(tabOrder()).toEqual(["t1", "t1_copy", "t3", "t4"]);
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute("aria-selected", "true");

    // Close tabs to the right of t1_copy -> batch deletes t3 and t4
    fireEvent.contextMenu(screen.getAllByRole("tab")[1]);
    await act(async () => {
      fireEvent.click(await screen.findByText("resource.tab.closeToRight"));
    });
    expect(mocks.removeMany).toHaveBeenCalledWith({ ids: ["t3", "t4"] });
    expect(tabOrder()).toEqual(["t1", "t1_copy"]);

    // Close other tabs keeping t1 -> batch deletes t1_copy and activates t1
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    await act(async () => {
      fireEvent.click(await screen.findByText("resource.tab.closeOthers"));
    });
    expect(mocks.removeMany).toHaveBeenLastCalledWith({ ids: ["t1_copy"] });
    expect(tabOrder()).toEqual(["t1"]);
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("aria-selected", "true");
  });

  it("filters tabs by name or criteria in the searchable switcher popover", async () => {
    setOptions(true, [
      makeTab("t1", "AV TBD"),
      makeTab("t2", "Manga 3D"),
      makeTab("t3", "Movie 4K"),
    ]);
    mocks.getAllSaved.mockResolvedValue({
      data: [
        {
          id: "t3",
          name: "Movie 4K",
          displayMode: 1,
          search: { page: 1, pageSize: 50, keyword: "SciFi" },
        },
      ],
    });

    render(<ResourcePage />);
    await waitFor(() => expect(mocks.getAllSaved).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByLabelText("resource.tab.allTabs"));
    const searchInput = screen.getByLabelText("resource.tab.searchPlaceholder");

    // Search by keyword criteria rather than display name
    fireEvent.change(searchInput, { target: { value: "scifi" } });

    const pop = screen.getByTestId("switcher-popover");

    expect(pop).toHaveTextContent("Movie 4K");
    expect(pop).not.toHaveTextContent("AV TBD");

    fireEvent.keyDown(searchInput, { key: "Enter" });
    expect(screen.queryByTestId("switcher-popover")).toBeNull();
    expect(screen.getAllByRole("tab")[2]).toHaveAttribute("aria-selected", "true");
  });

  it("normalizes 3-digit and 6-digit hex colors and rejects invalid values", () => {
    expect(normalizeTabColor("#f0a")).toBe("#ff00aa");
    expect(normalizeTabColor(" #3B82F6 ")).toBe("#3b82f6");
    expect(normalizeTabColor("")).toBeUndefined();
    expect(normalizeTabColor("red")).toBeUndefined();
    expect(normalizeTabColor("#12345")).toBeUndefined();
  });

  it("sets preset colors from context menu, custom colors via SketchPicker, clears, rolls back on failure, and preserves color on duplicate", async () => {
    setOptions(true, [makeTab("t1", "AV TBD"), makeTab("t2", "Movie", "#ec4899")]);

    render(<ResourcePage />);

    // Restored color from ResourceOptions is immediately applied
    expect(screen.getAllByRole("tab")[1]).toHaveAttribute("data-tab-color", "#ec4899");
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("data-tab-color", "");

    // Right-click t1 -> click a preset swatch (#3b82f6)
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    await act(async () => {
      fireEvent.click(await screen.findByLabelText("#3b82f6"));
    });

    expect(mocks.setColor).toHaveBeenCalledWith("#3b82f6", { id: "t1" });
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("data-tab-color", "#3b82f6");

    // Duplicate colored t1 -> forwards color to saveNewResourceSearch
    mocks.save.mockResolvedValueOnce({ data: makeTab("t1_dup", "AV TBD", "#3b82f6") });
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    await act(async () => {
      fireEvent.click(await screen.findByText("resource.tab.duplicate"));
    });
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        color: "#3b82f6",
      }),
    );

    // Open custom SketchPicker palette for t1 and pick #12ab34
    fireEvent.contextMenu(screen.getAllByRole("tab")[0]);
    fireEvent.click(await screen.findByText("resource.tab.customColor"));
    expect(await screen.findByTestId("sketch-picker")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByText("pick-custom-color"));
    });

    expect(mocks.setColor).toHaveBeenLastCalledWith("#12ab34", { id: "t1" });
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("data-tab-color", "#12ab34");

    // Clear color back to default
    await act(async () => {
      fireEvent.click(screen.getByText("resource.tab.clearColor"));
    });
    expect(mocks.setColor).toHaveBeenLastCalledWith("", { id: "t1" });
    expect(screen.getAllByRole("tab")[0]).toHaveAttribute("data-tab-color", "");

    // Rollback when API fails
    mocks.setColor.mockResolvedValueOnce({ code: 500 });
    await act(async () => {
      fireEvent.click(screen.getByText("pick-custom-color"));
    });
    await waitFor(() =>
      expect(screen.getAllByRole("tab")[0]).toHaveAttribute("data-tab-color", ""),
    );
  });
});
