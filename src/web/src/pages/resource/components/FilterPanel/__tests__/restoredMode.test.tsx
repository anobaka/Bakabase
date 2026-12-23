import type { ComponentProps, ReactElement, ReactNode } from "react";
import type { ManagementSource } from "@/features/management/api";
import type DeviceFilter from "../DeviceFilter";
import type { ResourceFilterControllerProps } from "@/components/ResourceFilter/components/ResourceFilterController";
import type { SearchFilterGroup } from "@/components/ResourceFilter/models";
import type { SearchForm } from "@/pages/resource/models";
import type BApi from "@/sdk/BApi";

import { HeroUIProvider } from "@heroui/react";
import { createRoot } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import FilterPanel from "..";

import { resourceStatusOptions, setRootStatus } from "../../../utils/resourceStatusFilters";
import { GroupCombinator } from "@/components/ResourceFilter/models";
import { PropertyPool, SearchOperation } from "@/sdk/constants";

const state = vi.hoisted(() => ({
  createPortal: vi.fn(),
  removeMissing: vi.fn(),
  controller: undefined as ResourceFilterControllerProps | undefined,
  sources: [] as ManagementSource[],
}));
vi.mock("@/features/management/resourceSourcesContext", () => ({
  useResourceSources: () => ({ sources: state.sources }),
}));
vi.mock("@/components/bakaui", async () => ({
  ...(await vi.importActual("@heroui/react")),
  toast: { success: vi.fn(), danger: vi.fn() },
  Popover: (await import("@/components/bakaui/components/Popover")).default,
}));
vi.mock("@/components/ResourceFilter", async () => ({
  ...(await vi.importActual("@/components/ResourceFilter/models")),
  ResourceFilterController: (props: ResourceFilterControllerProps) => {
    state.controller = props;
    return <div data-filter-mode={props.filterDisplayMode} />;
  },
}));
vi.mock("../OrderSelector", () => ({ default: () => null }));
vi.mock("../ShortcutsButton", () => ({ default: () => null }));
vi.mock("../MiscellaneousOptions", () => ({ default: () => null }));
vi.mock("@/components/Playlist", () => ({ PlaylistCollection: () => null }));
vi.mock("@/sdk/BApi", async (importOriginal) => {
  const { default: api } = await importOriginal<{ default: typeof BApi }>();
  return {
    default: {
      ...api,
      resource: { ...api.resource, removeFilesMissingResourceRecords: state.removeMissing },
    },
  };
});
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: state.createPortal }),
}));
vi.mock("@/hooks/useReferenceValueResourceCounts", () => ({
  ReferenceValueSearchProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  state.controller = undefined;
  state.sources = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const plainGroup: SearchFilterGroup = {
  combinator: GroupCombinator.And,
  disabled: false,
  filters: [
    {
      propertyId: 2,
      propertyPool: PropertyPool.Custom,
      operation: SearchOperation.Contains,
      dbValue: "keep",
      disabled: false,
    },
  ],
};
const advancedCases: [string, SearchFilterGroup][] = [
  ["OR", { ...plainGroup, combinator: GroupCombinator.Or }],
  ["disabled group", { ...plainGroup, disabled: true }],
  [
    "disabled condition",
    { ...plainGroup, filters: [{ ...plainGroup.filters![0], disabled: true }] },
  ],
  [
    "nested groups",
    {
      ...plainGroup,
      groups: [{ ...plainGroup, groups: [{ ...plainGroup, combinator: GroupCombinator.Or }] }],
    },
  ],
];

function form(group?: SearchFilterGroup): SearchForm {
  return { page: 3, pageSize: 50, keyword: "book", group };
}
async function render(
  searchForm: SearchForm,
  props: Partial<ComponentProps<typeof FilterPanel>> = {},
) {
  await act(async () =>
    root.render(
      <HeroUIProvider disableAnimation>
        <FilterPanel
          searchForm={searchForm}
          reloadResources={vi.fn()}
          onSelectAllChange={vi.fn()}
          {...props}
        />
      </HeroUIProvider>,
    ),
  );
}

describe("restored resource filter mode", () => {
  it("keeps the saved page when default pickers load and resets it on a real edit", async () => {
    vi.useFakeTimers();
    try {
      const onSearch = vi.fn().mockResolvedValue(undefined);
      const restored = form();
      const defaults = { ...plainGroup, filters: [{ disabled: false }] };

      await render(restored, { onSearch });
      await act(async () => state.controller!.onInitializeGroup!(defaults));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(onSearch).not.toHaveBeenCalled();
      expect(state.controller!.group).toBe(defaults);

      await render({ ...restored, page: 4 }, { onSearch });
      expect(state.controller!.group).toBe(defaults);
      await act(async () => state.controller!.onGroupChange(plainGroup));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      expect(onSearch).toHaveBeenCalledExactlyOnceWith(
        { ...restored, page: 1, group: plainGroup },
        false,
      );
      expect(state.controller!.group).toBe(plainGroup);
    } finally {
      vi.useRealTimers();
    }
  });

  it("places device scope in the controller condition region and searches only with deviceIds", async () => {
    state.sources = ["local", "remote"].map((serverId) => ({
      serverId,
      name: serverId,
      libraryEpoch: `${serverId}-epoch`,
      isLocal: serverId === "local",
      available: true,
      contractVersion: 1,
    }));
    const searchForm = form(structuredClone(plainGroup));
    const onSearch = vi.fn().mockResolvedValue(undefined);
    await render(searchForm, { onSearch });
    const prefix = state.controller!.filterGroupsPrefix as ReactElement<
      ComponentProps<typeof DeviceFilter>
    >;

    expect(prefix.props.sources).toEqual(state.sources);
    await act(async () => prefix.props.onChange(["remote"]));
    expect(onSearch).toHaveBeenCalledExactlyOnceWith(
      { ...searchForm, page: 1, owner: undefined, deviceIds: ["remote"] },
      false,
    );
    expect(state.controller!.group).toBe(searchForm.group);
  });

  it.each(advancedCases)(
    "reveals %s on first render without changing the query",
    async (_, group) => {
      const searchForm = form(structuredClone(group));
      const original = structuredClone(searchForm);
      const onSearch = vi.fn().mockResolvedValue(undefined);
      const onSearchFormLiveChange = vi.fn();
      await render(searchForm, { onSearch, onSearchFormLiveChange });
      expect(state.controller!.editableTree).toBe(true);
      expect(state.controller!.filterGroupsPrefix).toBeUndefined();
      expect(state.controller!.group).toBe(searchForm.group);
      expect(searchForm).toEqual(original);
      expect(onSearchFormLiveChange).toHaveBeenLastCalledWith(original);
      expect(onSearch).not.toHaveBeenCalled();
      const search = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
        (button) => button.textContent === "resource.search.button",
      );
      expect(search).toBeDefined();
      await act(async () => search!.click());
      expect(onSearch).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ ...original, page: 1 }),
        false,
      );
    },
  );

  it("keeps a restored complex query editable in the same tree", async () => {
    await render(form(structuredClone(plainGroup)));
    expect(state.controller!.editableTree).toBe(true);
    const restored = form(structuredClone(advancedCases[3][1]));
    const original = structuredClone(restored);
    const onSearch = vi.fn();
    await render(restored, { onSearch });
    expect(state.controller!.editableTree).toBe(true);
    expect(state.controller!.group).toBe(restored.group);
    expect(restored).toEqual(original);
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("sends the same nested query to the current or a new tab and blocks repeated submissions", async () => {
    const original = form(structuredClone({ ...plainGroup, groups: [plainGroup] }));
    let finish!: () => void;
    const onSearch = vi.fn().mockImplementationOnce(
      () => new Promise<void>((resolve) => { finish = resolve; }),
    ).mockResolvedValue(undefined);
    await render(original, { onSearch });
    const [current, next] = host.querySelectorAll<HTMLButtonElement>(".resource-search-actions button");

    await act(async () => current.click());
    expect(current).toBeDisabled();
    expect(next).toBeDisabled();
    await act(async () => next.click());
    expect(onSearch).toHaveBeenCalledExactlyOnceWith({ ...original, page: 1 }, false);
    await act(async () => finish());
    await act(async () => next.click());
    expect(onSearch).toHaveBeenNthCalledWith(2, { ...original, page: 1 }, true);
    expect(original.page).toBe(3);
  });

  it("uses the guarded missing-file cleanup only after confirming the selected local IDs", async () => {
    const onSearch = vi.fn();
    await render(form(setRootStatus(undefined, resourceStatusOptions[0], true)), {
      selectedResourceIds: [7, 9],
      selectedResourceCount: 2,
      totalFilteredResourceCount: 51,
      onSearch,
    });
    const remove = host.querySelector<HTMLButtonElement>('[aria-label="resource.review.remove"]')!;
    await act(async () => remove.click());
    expect(state.removeMissing).not.toHaveBeenCalled();
    const confirm = state.createPortal.mock.lastCall![1];
    state.removeMissing.mockResolvedValueOnce({ code: 0, data: 1 });
    await act(async () => {
      await confirm.onOk();
    });
    expect(state.removeMissing).toHaveBeenCalledExactlyOnceWith([7, 9]);
    expect(onSearch).toHaveBeenCalledWith({ page: 1 }, false);
  });

  it("selects loaded items first and offers an explicit banner to select all unloaded matches", async () => {
    const onSelectAllChange = vi.fn();
    await render(form(), { resourceCount: 50, totalFilteredResourceCount: 833, onSelectAllChange });
    const checkbox = host.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    expect(checkbox).toHaveAttribute("aria-label", "resource.search.selectLoadedTooltip");
    await act(async () => checkbox.click());
    expect(onSelectAllChange).toHaveBeenCalledWith(true, false);

    // Once loaded items are selected, show explicit banner to opt in to selecting all 833 matches.
    await render(form(), {
      resourceCount: 50,
      selectedResourceCount: 50,
      totalFilteredResourceCount: 833,
      onSelectAllChange,
    });
    const expandBtn = Array.from(host.querySelectorAll("button")).find(
      (b) => b.textContent === "resource.search.selectAllMatchesAction",
    )!;
    expect(expandBtn).toBeDefined();
    await act(async () => expandBtn.click());
    expect(onSelectAllChange).toHaveBeenLastCalledWith(true, true);

    expect(host.querySelector('a[href="#/path-mark-config"]')).not.toBeNull();
    expect(host.querySelector('a[href*="filesMissing"]')).toBeNull();
  });
});
