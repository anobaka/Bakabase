"use client";

import type { ResourcesRef } from "./Resources";
import type { RectSelectionEnd, RectSelectionMode } from "./Resources/useRectSelection";
import type { SearchForm } from "@/pages/resource/models";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { usePrevious, useUpdate } from "react-use";
import { FolderOpenOutlined } from "@ant-design/icons";
import isEqual from "lodash/isEqual";

import Resources from "./Resources";
import { useSeenInList } from "./Resources/useSeenInList";
import { uuidv4 } from "@/components/utils";
import FilterPanel from "./FilterPanel";
import {
  removeSubmittedSelection,
  shouldStartResourceMove,
  snapshotMoveSelection,
} from "./Resources/resourceMoveSelection";

import BApi from "@/sdk/BApi";
import { trackAnalyticsEvent } from "@/services/Analytics";
import {
  type ResourceSelectionKey,
  resourceSelectionKey,
  sameResourceOwner,
} from "@/features/management/resourceIdentity";
import DeviceDot from "@/features/management/DeviceDot";
import { groupResourceSelection } from "@/features/management/resourceSelection";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import { canReadSourceMetadata, sourceSearchIdentity, sourceSearchRevision } from "@/features/management/metadata";
import ResizablePanelDivider from "@/components/ResizablePanelDivider";
import ResourceCard from "@/components/Resource";
import { getSelectionMoveBlockReasons } from "@/components/Resource/resourceMoveEligibility";
import { useResourceOptionsStore, useUiOptionsStore } from "@/stores/options";
import BusinessConstants from "@/components/BusinessConstants";
import { Button, Card, CardBody, Link, Pagination, Spinner } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useResourceSearch } from "@/hooks/useResourceSearch";
import { resourceChangedChannel } from "@/services/ResourceChangedChannel";
import { selectResourceMovingTask, useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus, BTaskType, InternalProperty, PropertyPool } from "@/sdk/constants";
import {
  isPrimaryModifierPressed,
  matchesPrimaryShortcut,
  primaryModifierKey,
  shouldIgnoreGlobalShortcut,
} from "@/core/keyboard";
import {
  bindMovePayload,
  clearMovePanelContext,
  RESOURCE_MOVE_MIME,
  RESOURCE_MOVE_SUBMITTED_EVENT,
  RESOURCE_MOVE_UPDATED_EVENT,
  selectPanelResourceReservation,
  setMovePanelContext,
  setMovePanelDragging,
  useResourceMovePanelStore,
} from "@/stores/resourceMovePanel";

const BasePageSize = 50;
const getPageSize = (cols: number) =>
  cols > 0 ? Math.ceil(BasePageSize / cols) * cols : BasePageSize;

interface IPageable {
  page: number;
  pageSize?: number;
  totalCount: number;
}

type Props = {
  searchId: string;
  searchName?: string;
  searchInNewTab?: (form: SearchForm) => any;
  activated: boolean;
  onOpenRecentlyPlayed?: () => void;
  onSearchFormChange?: (searchId: string, form: SearchForm | undefined) => void;
};

export type ResourceTabContentRef = {
  getCurrentSearch: () => SearchForm | undefined;
};

const hasActiveFilters = (group: SearchForm["group"]): boolean =>
  !!group &&
  !group.disabled &&
  (!!group.filters?.some((filter) => !filter.disabled) || !!group.groups?.some(hasActiveFilters));

const filtersSeenInList = (group: SearchForm["group"]): boolean =>
  !!group && !group.disabled &&
  (!!group.filters?.some(filter => !filter.disabled && filter.propertyPool === PropertyPool.Internal &&
    filter.propertyId === InternalProperty.SeenInList) || !!group.groups?.some(filtersSeenInList));

const ResourceTabContent = React.forwardRef<ResourceTabContentRef, Props>((props, ref) => {
  const { t } = useTranslation();
  const forceUpdate = useUpdate();

  const [pageable, setPageable] = useState<IPageable>();
  const pageableRef = useRef(pageable);

  // Use the progressive search hook for two-phase loading
  const {
    resources,
    setResources,
    loading: searching,
    response: searchResponse,
    search: progressiveSearch,
    reloadResources,
    removeResources,
    sourceErrors,
    searchAllResourceKeys,
    cancelResourceSelection,
  } = useResourceSearch();
  const resourcesRef = useRef(resources);
  // Deferred resources keep the heavy grid render low-priority so filter edits stay responsive.
  // Defer the exposure session with the rows: the previous results can stay visible while
  // a new search is loading, and their impressions still belong to the previous search.
  const displayed = useDeferredValue(useMemo(() => ({
    resources, listSessionId: searchResponse?.listSessionId,
  }), [resources, searchResponse?.listSessionId]));
  const displayResources = displayed.resources;
  const observeListCard = useSeenInList(props.activated, setResources, displayed.listSessionId);
  // Rectangle selection resolves grid indices against whatever the grid is currently
  // rendering, which is the deferred list rather than `resources`.
  const displayResourcesRef = useRef(displayResources);

  const uiOptionsStore = useUiOptionsStore();
  const uiOptions = uiOptionsStore.data;

  const resourceOptions = useResourceOptionsStore();
  const resourceOptionsInitializedRef = useRef(false);

  const [columnCount, setColumnCount] = useState<number>(0);
  const [searchForm, setSearchForm] = useState<SearchForm>();
  const searchFormRef = useRef(searchForm);
  const listSession = useRef<string>();

  const searchingRef = useRef(false);
  const searchAttemptRef = useRef(0);

  const [selectedIds, updateSelectedIds] = useState<ResourceSelectionKey[]>([]);
  const selectionVersionRef = useRef(0);
  const cancelSelectionRef = useRef(cancelResourceSelection);
  cancelSelectionRef.current = cancelResourceSelection;
  const invalidatePendingSelection = useCallback(() => {
    ++selectionVersionRef.current;
    cancelSelectionRef.current?.();
  }, []);
  const setSelectedIds = useCallback(
    (value: React.SetStateAction<ResourceSelectionKey[]>) => {
      invalidatePendingSelection();
      updateSelectedIds(value);
    },
    [invalidatePendingSelection],
  );
  useEffect(() => () => invalidatePendingSelection(), [invalidatePendingSelection]);
  const sourcesContext = useResourceSources();
  const sourcesRef = useRef(sourcesContext?.sources ?? []);
  sourcesRef.current = sourcesContext?.sources ?? [];
  const selectionGroups = useMemo(
    () => groupResourceSelection(selectedIds, resources, sourcesContext?.sources),
    [selectedIds, resources, sourcesContext?.sources],
  );
  const selectionGroupsRef = useRef(selectionGroups);
  selectionGroupsRef.current = selectionGroups;
  const localSelection = (keys: ResourceSelectionKey[]) =>
    keys.filter((key): key is number => typeof key === "number");
  const localResources = (items: typeof resources) =>
    items.filter((item) => !item.owner || item.owner.isLocal);
  const allSelectedMovesKnownBlocked = useMemo(
    () =>
      selectedIds.some((key) => typeof key !== "number") ||
      getSelectionMoveBlockReasons(localSelection(selectedIds), localResources(resources)).length >
        0,
    [selectedIds, resources],
  );
  const movePanelEnabled = useResourceMovePanelStore(
    (state) => state.panelEnabled && !!state.sourceContext && !state.sourceContextInvalidated,
  );
  const selectedIdsRef = useRef(selectedIds);
  const selectedIdSetRef = useRef<Set<ResourceSelectionKey>>(new Set());
  // Mirror of selectedIds as a stable RefObject<Resource[]> so we can pass
  // a stable reference to each ResourceCard. The contents update on selection
  // change but the ref object itself never changes, which keeps React.memo
  // effective on ResourceCard.
  const selectedResourcesRef = useRef<typeof resources>([]);
  const multiSelectionRef = useRef(false);
  const lastSelectedIndexRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Selection as it stood when a rectangle drag began, so Ctrl/Alt drags can extend or
  // shrink it, and so Escape can put it back.
  const rectSelectionBaseRef = useRef<ResourceSelectionKey[]>([]);
  // A rectangle drag ends with a click the browser still delivers. Eat it once, or it
  // clears the selection that was just made (see onClickRef below).
  const suppressNextClickRef = useRef(false);

  const resourcesComponentRef = useRef<ResourcesRef | null>();
  // Settings can open from any card or the toolbar. Invalidate cached row heights
  // after the new layout is rendered, regardless of which entry opened the modal.
  const cardLayout = JSON.stringify([
    uiOptions.resource?.inlineDisplayName,
    uiOptions.resource?.hideResourceBorder,
    uiOptions.resource?.displayProperties,
  ]);
  useEffect(() => {
    resourcesComponentRef.current?.rearrange();
  }, [cardLayout]);

  const searchActionRef = useRef<(...args: any[]) => Promise<any>>();
  const onSearch = useCallback(async (f: Partial<SearchForm>, newTab: boolean) => {
    if (newTab) {
      props.searchInNewTab?.({ page: 1, pageSize: 50, ...f });
    } else {
      return searchActionRef.current?.(
        {
          ...f,
          page: 1,
        },
        "replace",
        false,
        true,
        "manual",
      );
    }
  }, []);

  const onSelectAllChange = useCallback(
    async (selected: boolean, includeNotLoaded?: boolean) => {
      if (selected) {
        if (includeNotLoaded) {
          invalidatePendingSelection();
          const version = selectionVersionRef.current;
          try {
            const ids = await searchAllResourceKeys(
              { ...(searchFormRef.current ?? { page: 1, pageSize: 100000000 }), listSessionId: listSession.current },
            );
            if (version === selectionVersionRef.current) setSelectedIds(ids);
          } catch (error) {
            if (
              version !== selectionVersionRef.current ||
              (error instanceof Error && error.name === "AbortError")
            )
              return;
            throw error;
          }
        } else {
          setSelectedIds(resourcesRef.current.map(resourceSelectionKey));
        }
      } else {
        setSelectedIds([]);
      }
    },
    [searchAllResourceKeys, invalidatePendingSelection, setSelectedIds],
  );

  const { createPortal } = useBakabaseContext();

  const initStartPageRef = useRef(1);
  const initializedSourcesRef = useRef<string>();
  const previousSourceIdentities = useRef<string>();
  const sourcesSignature = JSON.stringify(sourcesContext?.sources.map(sourceSearchRevision) ?? []);
  const sourceIdentities = JSON.stringify(sourcesContext?.sources.map(sourceSearchIdentity) ?? []);

  useEffect(() => {
    if (sourcesContext?.loading) return;
    if (resourceOptionsInitializedRef.current) {
      if (initializedSourcesRef.current !== sourcesSignature) {
        initializedSourcesRef.current = sourcesSignature;
        const sourcesChanged = previousSourceIdentities.current !== sourceIdentities;
        previousSourceIdentities.current = sourceIdentities;
        // An updated metadata sequence can be our own exposure report. Rewinding
        // a paged grid on each such poll makes browsing past its first page impossible.
        if (sourcesChanged || (searchFormRef.current?.page ?? 1) === 1) {
          void search({ ...searchFormRef.current, page: 1 }, "replace", false, false);
        }
      }

      return;
    }
    let cancelled = false;
    if (resourceOptions.initialized) {
      BApi.resource.getSavedSearch({ id: props.searchId }).then((r) => {
        if (cancelled) return;
        const sf = r.data!;

        resourceOptionsInitializedRef.current = true;
        initializedSourcesRef.current = sourcesSignature;
        previousSourceIdentities.current = sourceIdentities;
        setSearchForm(sf.search);
        search(sf.search, "replace", false, true, "restored");
      });
    }

    return () => {
      cancelled = true;
    };
  }, [resourceOptions.initialized, sourcesContext?.loading, sourcesSignature, sourceIdentities]);

  const selectionKey = primaryModifierKey();

  // Use refs for event handlers to avoid stale closures in event listeners
  const onKeyDownRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const onKeyUpRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const onClickRef = useRef<(e: globalThis.MouseEvent) => void>(() => {});
  const onWindowBlurRef = useRef<() => void>(() => {});

  onKeyDownRef.current = (e: KeyboardEvent) => {
    if (
      shouldIgnoreGlobalShortcut(e) ||
      (e.target as HTMLElement)?.closest?.("[data-resource-move-panel]")
    )
      return;
    // Ctrl+A / Cmd+A: Select all loaded resources
    if (matchesPrimaryShortcut(e, "a")) {
      e.preventDefault();
      setSelectedIds(resourcesRef.current.map(resourceSelectionKey));

      return;
    }
    if (e.key == selectionKey && !multiSelectionRef.current) {
      multiSelectionRef.current = true;
      containerRef.current?.setAttribute("data-selection-mode", "true");
    }
  };

  onKeyUpRef.current = (e: KeyboardEvent) => {
    if (e.key == selectionKey && multiSelectionRef.current) {
      multiSelectionRef.current = false;
      containerRef.current?.removeAttribute("data-selection-mode");
    }
  };

  onWindowBlurRef.current = () => {
    if (multiSelectionRef.current) {
      multiSelectionRef.current = false;
      containerRef.current?.removeAttribute("data-selection-mode");
    }
  };

  onClickRef.current = (e: globalThis.MouseEvent) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      e.stopPropagation();
      e.preventDefault();

      return;
    }
    // Read the click too: the modifier may already be held when focus enters this page.
    multiSelectionRef.current = isPrimaryModifierPressed(e);
    if (!multiSelectionRef.current && !e.shiftKey) {
      // Don't clear selection if clicking on menu items, modals, or other overlay elements
      const target = e.target as HTMLElement;

      if (
        target.closest(
          ".szh-menu, [role='dialog'], [role='menu'], .bakaui-modal, [data-resource-move-panel], [data-resource-filter-panel]",
        )
      ) {
        return;
      }

      if (selectedIdsRef.current.length != 0) {
        setSelectedIds([]);
        lastSelectedIndexRef.current = null;
      }
    }
  };

  // Stable event handler delegates that forward to the latest ref
  const stableKeyDown = useCallback((e: KeyboardEvent) => onKeyDownRef.current(e), []);
  const stableKeyUp = useCallback((e: KeyboardEvent) => onKeyUpRef.current(e), []);
  const stableClick = useCallback((e: globalThis.MouseEvent) => onClickRef.current(e), []);
  const stableBlur = useCallback(() => onWindowBlurRef.current(), []);

  useEffect(() => {
    return () => {
      window.removeEventListener("keydown", stableKeyDown);
      window.removeEventListener("keyup", stableKeyUp);
      window.removeEventListener("click", stableClick, true);
      window.removeEventListener("blur", stableBlur);
      document.removeEventListener("visibilitychange", stableBlur);
    };
  }, []);

  const prevActivated = usePrevious(props.activated);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    if (props.activated == prevActivated) {
      return;
    }

    if (props.activated) {
      window.addEventListener("keydown", stableKeyDown);
      window.addEventListener("keyup", stableKeyUp);
      window.addEventListener("click", stableClick, true);
      window.addEventListener("blur", stableBlur);
      document.addEventListener("visibilitychange", stableBlur);
    } else {
      window.removeEventListener("keydown", stableKeyDown);
      window.removeEventListener("keyup", stableKeyUp);
      window.removeEventListener("click", stableClick, true);
      window.removeEventListener("blur", stableBlur);
      document.removeEventListener("visibilitychange", stableBlur);
    }
  }, [props.activated]);

  useEffect(() => {
    if (uiOptionsStore.initialized) {
      const c = uiOptions?.resource?.colCount
        ? uiOptions.resource.colCount
        : BusinessConstants.DefaultResourceColumnCount;

      if (!uiOptions.resource || uiOptions.resource.colCount == 0) {
        BApi.options.patchUiOptions({
          resource: {
            ...(uiOptions.resource || {}),
            colCount: c,
          },
        });
      }
      if (columnCount == 0 || columnCount != c) {
        setColumnCount(c);
      }
    }
  }, [uiOptions]);

  useEffect(() => {
    searchFormRef.current = searchForm;
  }, [searchForm]);

  // Intentionally NOT mirroring `searching` into searchingRef here.
  // `searching` only tracks Phase 1 (it flips to false the instant Phase 1's
  // `setLoading(false)` fires, while Phase 2 — which fetches displayName,
  // properties, etc. — is still in flight). Mirroring it would prematurely
  // unlock concurrent searches: a new "append" started during Phase 2 would
  // increment the hook's internal searchIdRef, causing the older Phase 2 to
  // abort on its searchIdRef mismatch check. Those resources stay forever
  // without a displayName until something triggers a full re-search.
  // The manual `searchingRef.current = true / false` around progressiveSearch
  // in `search()` below already guards the full P1+P2 lifetime correctly.

  useEffect(() => {
    pageableRef.current = pageable;
  }, [pageable]);

  useEffect(() => {
    resourcesRef.current = resources;
  }, [resources]);

  // Bubble the live search form up so the page can derive an auto-generated
  // tab name from the current filter values. Stable identity so FilterPanel's
  // effect doesn't re-fire on every parent render.
  const onSearchFormChange = props.onSearchFormChange;
  const handleFilterPanelLiveChange = useCallback(
    (form: SearchForm) => {
      onSearchFormChange?.(props.searchId, form);
    },
    [onSearchFormChange, props.searchId],
  );

  useEffect(() => {
    onSearchFormChange?.(props.searchId, searchForm);
  }, [searchForm, props.searchId, onSearchFormChange]);

  // Keep selectedResourcesRef.current in sync with the current selection.
  // Computed in an effect so the work only happens when either resources or
  // selectedIds change, not on every render.
  useEffect(() => {
    if (selectedIds.length === 0) {
      selectedResourcesRef.current = [];

      return;
    }
    const set = new Set(selectedIds);

    selectedResourcesRef.current = resources.filter((r) => set.has(resourceSelectionKey(r)));
  }, [resources, selectedIds]);

  useEffect(() => {
    if (!props.activated) return;
    setMovePanelContext({
      tabId: props.searchId,
      tabName: props.searchName,
      resources: localResources(resources).map(({ id, path, displayName }) => ({
        id,
        path,
        displayName,
      })),
      selectedResources: snapshotMoveSelection(
        localSelection(selectedIds),
        localResources(resources),
      ),
    });
  }, [props.activated, props.searchId, props.searchName, resources, selectedIds]);

  useEffect(() => () => clearMovePanelContext(props.searchId), [props.searchId]);

  useEffect(() => {
    const onSubmitted = (event: Event) => {
      const detail = (event as CustomEvent<{ resourceIds: number[]; sourceTabId?: string }>).detail;

      if (!detail) return;
      setSelectedIds((current) =>
        current.filter(
          (key) =>
            typeof key !== "number" ||
            removeSubmittedSelection([key], props.searchId, detail).length > 0,
        ),
      );
    };

    window.addEventListener(RESOURCE_MOVE_SUBMITTED_EVENT, onSubmitted);

    return () => window.removeEventListener(RESOURCE_MOVE_SUBMITTED_EVENT, onSubmitted);
  }, [props.searchId]);

  // Measure after the deferred list is committed, which can be later than
  // Phase 2 finishing. Display options can change the natural card height too.
  useEffect(() => {
    resourcesComponentRef.current?.measure();
  }, [displayResources, uiOptions.resource]);

  // Update pageable when search response changes
  useEffect(() => {
    if (searchResponse) {
      setPageable((prev) => ({
        // Only update page on initial load (when prev is undefined) or when it's a replace search
        page: prev?.page ?? searchResponse.pageIndex,
        pageSize: searchResponse.pageSize,
        totalCount: searchResponse.totalCount,
      }));
    }
  }, [searchResponse]);

  // Auto-load more when content doesn't fill the viewport
  useEffect(() => {
    const pageSize = pageable?.pageSize;

    if (pageable && pageSize && props.activated && !searching && resources.length > 0) {
      const timer = setTimeout(() => {
        const gridElement = pageContainerRef.current?.querySelector(".ReactVirtualized__Grid");

        if (gridElement && gridElement.scrollHeight <= gridElement.clientHeight) {
          const totalPage = Math.ceil(pageable.totalCount / pageSize);
          // Calculate loaded pages from resources.length
          const loadedPages = Math.ceil(resources.length / pageSize);

          if (loadedPages < totalPage) {
            search({ page: loadedPages + 1 }, "append", false, false);
          }
        }
      }, 300);

      return () => clearTimeout(timer);
    }
  }, [pageable, props.activated, searching, resources.length]);

  // Sync ref during render phase to ensure renderCell gets the latest value
  if (selectedIdsRef.current !== selectedIds) {
    selectedIdsRef.current = selectedIds;
    // renderCell asks "is this one selected?" for every visible cell on every render,
    // and rectangle selection makes multi-thousand-id selections routine, so the answer
    // has to be O(1) rather than a scan of the whole list.
    selectedIdSetRef.current = new Set(selectedIds);
  }

  displayResourcesRef.current = displayResources;

  const pageContainerRef = useRef<any>();

  // rAF-throttle the expensive part of onScroll (DOM querySelectorAll +
  // center-resource calculation + setPageable + persistence API call). Raw
  // scroll events fire many times per frame; coalescing to once per frame
  // keeps the main thread responsive without losing the trailing event.
  const scrollRafIdRef = useRef<number>(0);
  const lastScrollEventRef = useRef<{
    clientHeight: number;
    clientWidth: number;
    scrollHeight: number;
    scrollLeft: number;
    scrollTop: number;
    scrollWidth: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (scrollRafIdRef.current !== 0) {
        cancelAnimationFrame(scrollRafIdRef.current);
        scrollRafIdRef.current = 0;
      }
    };
  }, []);

  const search = useCallback(
    async (
      partialForm: Partial<SearchForm>,
      renderMode: "append" | "replace" | "prepend",
      replaceSearchCriteria: boolean = false,
      save: boolean = true,
      analyticsKind: "manual" | "restored" | "refresh" = "refresh",
    ) => {
      console.trace();

      // Prevent concurrent searches
      if (searchingRef.current && renderMode !== "replace") {
        return;
      }
      if (renderMode === "replace") {
        invalidatePendingSelection();
        const fields = ["group", "keyword", "deviceIds", "owner", "tags"] as const;
        if (replaceSearchCriteria || fields.some(key => key in partialForm && !isEqual(partialForm[key], searchFormRef.current?.[key]))) {
          updateSelectedIds([]);
        }
      }

      const attempt = ++searchAttemptRef.current;
      searchingRef.current = true;

      const baseForm = replaceSearchCriteria ? {} : searchFormRef.current;

      const newForm = {
        ...baseForm,
        ...partialForm,
        pageSize: getPageSize(columnCount),
      } as SearchForm;

      setSearchForm(newForm);

      if (resourcesRef.current.length == 0 || renderMode == "replace") {
        initStartPageRef.current = newForm.page ?? 1;
      }

      if (renderMode == "replace") {
        lastSelectedIndexRef.current = null;
        // Reset pageable so page will be set from searchResponse on next load
        setPageable(undefined);
      }

      // Use the progressive search hook for two-phase loading
      // Pageable will be automatically updated via the searchResponse effect
      const startedAt = performance.now();
      try {
        // A submitted search restarts "never seen". Paging and automatic replica
        // refreshes continue the same result set while the user browses it.
        if (!filtersSeenInList(newForm.group)) listSession.current = undefined;
        else if (!listSession.current || analyticsKind !== "refresh") listSession.current = uuidv4();
        const request = listSession.current ? { ...newForm, listSessionId: listSession.current } : newForm;
        return await progressiveSearch(request, {
          saveSearch: save,
          searchId: props.searchId,
          mode: renderMode,
          onResult: (totalCount, outcome) => {
            if (attempt !== searchAttemptRef.current) return;
            trackAnalyticsEvent("resource_query_presented", {
              search_kind: analyticsKind,
              load_mode: renderMode,
              has_keyword: !!newForm.keyword?.trim(),
              has_filters: hasActiveFilters(newForm.group),
              result_count: totalCount,
              duration_ms: performance.now() - startedAt,
              outcome,
            });
          },
        });
      } finally {
        // Always reset searching flag after search completes
        if (attempt === searchAttemptRef.current) searchingRef.current = false;
      }
    },
    [progressiveSearch, props.searchId],
  );

  searchActionRef.current = search;

  const onSelect = useCallback((id: ResourceSelectionKey, shiftKey: boolean = false) => {
    const currentIndex = resourcesRef.current.findIndex((r) => resourceSelectionKey(r) === id);

    // Shift+Click range selection
    if (shiftKey && lastSelectedIndexRef.current !== null && currentIndex !== -1) {
      const start = Math.min(lastSelectedIndexRef.current, currentIndex);
      const end = Math.max(lastSelectedIndexRef.current, currentIndex);
      const rangeIds = resourcesRef.current.slice(start, end + 1).map(resourceSelectionKey);

      // Merge with existing selection
      const newSelectedIds = [...new Set([...selectedIdsRef.current, ...rangeIds])];

      setSelectedIds(newSelectedIds);

      // Update last selected index to current position for subsequent shift selections
      lastSelectedIndexRef.current = currentIndex;
    } else {
      // Normal toggle selection
      const selected = selectedIdsRef.current.includes(id);

      if (selected) {
        setSelectedIds(selectedIdsRef.current.filter((x) => x != id));
      } else {
        setSelectedIds([...selectedIdsRef.current, id]);
      }

      // Update last selected index for future range selection
      if (currentIndex !== -1) {
        lastSelectedIndexRef.current = currentIndex;
      }
    }
  }, []);

  const onSelectedResourcesChanged = useCallback(
    (ids: number[]) => {
      reloadResources(ids);
    },
    [reloadResources],
  );

  const onRectSelectionStart = useCallback(() => {
    rectSelectionBaseRef.current = selectedIdsRef.current;
  }, []);

  // `indices` are positions in the grid, which renders displayResources.
  const onRectSelectionChange = useCallback((indices: number[], mode: RectSelectionMode) => {
    const list = displayResourcesRef.current;
    const boxedIds: ResourceSelectionKey[] = [];

    for (const index of indices) {
      const resource = list[index];

      if (resource) {
        boxedIds.push(resourceSelectionKey(resource));
      }
    }

    const base = rectSelectionBaseRef.current;

    if (mode === "append") {
      setSelectedIds([...new Set([...base, ...boxedIds])]);
    } else if (mode === "subtract") {
      const boxed = new Set(boxedIds);

      setSelectedIds(base.filter((id) => !boxed.has(id)));
    } else {
      setSelectedIds(boxedIds);
    }

    // Keeps a following Shift+Click extending from where the rectangle stopped.
    lastSelectedIndexRef.current = indices.length > 0 ? indices[indices.length - 1] : null;
  }, []);

  const onRectSelectionEnd = useCallback(({ cancelled }: RectSelectionEnd) => {
    if (cancelled) {
      setSelectedIds(rectSelectionBaseRef.current);
    }
  }, []);

  // The window-level click handler above was registered before the grid's own, so it
  // runs first and would clear the selection before the grid could stop the event.
  const onRectSelectionSuppressClick = useCallback(() => {
    suppressNextClickRef.current = true;
    // The click lands in the same task as the mouseup, so anything still pending here
    // is a click that never came — don't let it eat an unrelated one later.
    setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 0);
  }, []);

  const shouldStartRectSelection = useCallback((event: MouseEvent) => {
    const card = (event.target as HTMLElement)?.closest<HTMLElement>("[data-resource-move-card]");
    const state = useResourceMovePanelStore.getState();

    return !shouldStartResourceMove(
      state.panelEnabled && !!state.sourceContext && !state.sourceContextInvalidated,
      !!card && selectedIdSetRef.current.has(Number(card.dataset.resourceMoveCard)),
      event,
      selectedIdsRef.current.some((key) => typeof key !== "number") ||
        getSelectionMoveBlockReasons(
          localSelection(selectedIdsRef.current),
          localResources(resourcesRef.current),
        ).length > 0,
    );
  }, []);

  const startResourceDrag = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      const cardId = Number(event.currentTarget.dataset.resourceMoveCard);
      const selected = selectedIdSetRef.current.has(cardId);
      const state = useResourceMovePanelStore.getState();
      const taskState = useBTasksStore.getState();
      const snapshot = snapshotMoveSelection(
        localSelection(selectedIdsRef.current),
        localResources(resourcesRef.current),
      );

      if (
        !state.sourceContext ||
        state.sourceContextInvalidated ||
        !shouldStartResourceMove(
          state.panelEnabled,
          selected,
          event,
          selectedIdsRef.current.some((key) => typeof key !== "number") ||
            getSelectionMoveBlockReasons(
              localSelection(selectedIdsRef.current),
              localResources(resourcesRef.current),
            ).length > 0,
        ) ||
        snapshot.some(
          (resource) =>
            selectPanelResourceReservation(resource.id, resource.path)(state) ||
            selectResourceMovingTask(resource.id)(taskState),
        )
      ) {
        event.preventDefault();

        return;
      }
      event.stopPropagation();
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(
        RESOURCE_MOVE_MIME,
        JSON.stringify(
          bindMovePayload({
            resources: snapshot,
            sourceTabId: props.searchId,
            sourceTabName: props.searchName,
            requestId: crypto.randomUUID(),
          }),
        ),
      );
      const preview = document.createElement("div");

      preview.textContent = t<string>("resourceMove.panel.dragCount", {
        count: snapshot.length,
        defaultValue: "Move {{count}} resources",
      });
      preview.className =
        "fixed top-0 left-0 rounded-lg px-4 py-2 bg-primary text-primary-foreground shadow-lg";
      document.body.append(preview);
      event.dataTransfer.setDragImage?.(preview, 24, 20);
      setTimeout(() => preview.remove(), 0);
      setMovePanelDragging(true);
    },
    [props.searchId, props.searchName, t],
  );

  const endResourceDrag = useCallback(() => {
    setMovePanelDragging(false);
    onRectSelectionSuppressClick();
  }, [onRectSelectionSuppressClick]);

  // Reload resources when the backend announces they changed (e.g. cache rebuilt by a
  // single or batch refresh). Only the ids currently shown in this tab are reloaded;
  // forceRefresh makes cover and playable UI re-resolve even when their paths are
  // unchanged (regenerated thumbnail, rediscovered playable files).
  useEffect(() => {
    const unsubscribe = resourceChangedChannel.subscribe((ids) => {
      const currentIds = new Set(
        localResources(resourcesRef.current).map((resource) => resource.id),
      );
      const relevant = ids.filter((id) => currentIds.has(id));

      if (relevant.length > 0) {
        reloadResources(relevant, { forceRefresh: true });
      }
    });

    return unsubscribe;
  }, [reloadResources]);

  // Prune deleted resources from the grid immediately (and drop them from the
  // current selection) so the card disappears without waiting for a re-search.
  const onResourcesDeleted = useCallback(
    (ids: ResourceSelectionKey[]) => {
      if (ids.length === 0) {
        return;
      }
      removeResources(ids);
      const idSet = new Set(ids);

      setSelectedIds((prev) => prev.filter((id) => !idSet.has(id)));
    },
    [removeResources],
  );

  // Reconcile all affected ids, including a cancelled batch that already moved some
  // resources. The index is asynchronous, so bounded follow-up reads converge after
  // both record updates and terminal BTask updates instead of assuming one delay suffices.
  const processedMoveTaskIdsRef = useRef(new Set<string>());
  const pendingMoveIdsRef = useRef(new Set<number>());
  const pruneTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  const reconcileMovedResources = useCallback(
    (ids: number[]) => {
      ids.forEach((id) => pendingMoveIdsRef.current.add(id));
      if (pruneTimersRef.current.size > 0) return;

      for (const delay of [200, 1500, 4000]) {
        const timer = setTimeout(async () => {
          pruneTimersRef.current.delete(timer);
          const shownIds = resourcesRef.current
            .filter((resource) => !resource.owner || resource.owner.isLocal)
            .map((resource) => resource.id)
            .filter((id) => pendingMoveIdsRef.current.has(id));
          const form = searchFormRef.current;

          if (!shownIds.length) {
            if (!pruneTimersRef.current.size) pendingMoveIdsRef.current.clear();

            return;
          }
          try {
            const rsp = await BApi.resource.searchAllResourceIds(
              { ...(form ?? { page: 1, pageSize: 100000000 }), listSessionId: listSession.current },
            );

            // A tab search changed while the query was in flight; never prune its new results
            // using the previous search's matches.
            if (rsp.code || !rsp.data || form !== searchFormRef.current) return;
            const stillMatched = new Set(rsp.data);
            const currentIds = new Set(
              localResources(resourcesRef.current).map((resource) => resource.id),
            );
            const toRemove = shownIds.filter((id) => currentIds.has(id) && !stillMatched.has(id));
            const toReload = shownIds.filter((id) => currentIds.has(id) && stillMatched.has(id));

            if (toRemove.length) onResourcesDeleted(toRemove);
            if (toReload.length) await reloadResources(toReload, { forceRefresh: true });
          } catch {
            // A later bounded read retries transient failures; the current selection stays intact.
          } finally {
            if (!pruneTimersRef.current.size) pendingMoveIdsRef.current.clear();
          }
        }, delay);

        pruneTimersRef.current.add(timer);
      }
    },
    [onResourcesDeleted, reloadResources],
  );

  useEffect(() => {
    const updated = (event: Event) => {
      const detail = (event as CustomEvent<{ resourceIds: number[] }>).detail;

      if (detail?.resourceIds) reconcileMovedResources(detail.resourceIds);
    };

    window.addEventListener(RESOURCE_MOVE_UPDATED_EVENT, updated);

    return () => {
      window.removeEventListener(RESOURCE_MOVE_UPDATED_EVENT, updated);
      pruneTimersRef.current.forEach(clearTimeout);
      pruneTimersRef.current.clear();
    };
  }, [reconcileMovedResources]);

  const finishedMoveTasksFingerprint = useBTasksStore((state) =>
    state.tasks
      .filter(
        (task) =>
          task.type === BTaskType.MoveResources &&
          [
            BTaskStatus.Completed,
            BTaskStatus.Error,
            BTaskStatus.Cancelled,
            BTaskStatus.WaitingForInput,
          ].includes(task.status),
      )
      .map((task) => `${task.id}:${task.status}`)
      .sort()
      .join("|"),
  );

  useEffect(() => {
    const finished = useBTasksStore
      .getState()
      .tasks.filter(
        (task) =>
          task.type === BTaskType.MoveResources &&
          [
            BTaskStatus.Completed,
            BTaskStatus.Error,
            BTaskStatus.Cancelled,
            BTaskStatus.WaitingForInput,
          ].includes(task.status),
      );
    const keys = new Set(finished.map((task) => `${task.id}:${task.status}`));

    for (const key of processedMoveTaskIdsRef.current) {
      if (!keys.has(key)) processedMoveTaskIdsRef.current.delete(key);
    }
    const changed = finished.filter(
      (task) => !processedMoveTaskIdsRef.current.has(`${task.id}:${task.status}`),
    );

    changed.forEach((task) => processedMoveTaskIdsRef.current.add(`${task.id}:${task.status}`));
    if (changed.length)
      reconcileMovedResources(changed.flatMap((task) => (task.resourceKeys ?? []).map(Number)));
  }, [finishedMoveTasksFingerprint, reconcileMovedResources]);

  type GridCellRenderArgs = {
    columnIndex: number;
    key: string;
    parent: any;
    rowIndex: number;
    style: React.CSSProperties;
    measure: () => void;
  };

  // No `onLoad={measure}` here on purpose: the cover grid sizes itself from
  // its width and overlays, so loading the background image does not change its height. The
  // height-affecting content (displayName / properties / mediaLibrary chips)
  // is measured after the deferred list commits and when display options change.
  // Per-image `onLoad` cascading
  // measure() calls would otherwise fire dozens of times per second during
  // scroll-triggered loads.
  const renderCell = useCallback(
    ({ columnIndex, rowIndex, style }: GridCellRenderArgs) => {
      const index = rowIndex * columnCount + columnIndex;

      if (index >= displayResources.length) {
        return null;
      }
      const resource = displayResources[index];
      const selectionKey = resourceSelectionKey(resource);
      const selected = selectedIdSetRef.current.has(selectionKey);
      const selectionGroups = selectionGroupsRef.current;
      const ownedSelection = selectionGroups.find((group) =>
        sameResourceOwner(group.owner, resource.owner),
      );
      const ownedKeys = (ids: number[]) =>
        ids.map((id) => resourceSelectionKey({ id, owner: resource.owner }));

      return (
        <div
          key={selectionKey}
          className={"relative p-0.5"}
          data-resource-move-card={typeof selectionKey === "number" ? selectionKey : undefined}
          data-resource-selection-key={String(selectionKey)}
          draggable={
            typeof selectionKey === "number" &&
            movePanelEnabled &&
            selected &&
            !allSelectedMovesKnownBlocked
          }
          style={{
            ...style,
          }}
          onDragEnd={endResourceDrag}
          onDragStart={startResourceDrag}
          onMouseDownCapture={(event) => {
            event.currentTarget.draggable =
              shouldStartResourceMove(
                typeof selectionKey === "number" && movePanelEnabled,
                selected,
                event,
                allSelectedMovesKnownBlocked,
              ) &&
              !(event.target as HTMLElement).closest(
                "button, a, input, textarea, select, .select-text, [data-moving-overlay]",
              );
          }}
        >
          <ResourceCard
            observeListCard={observeListCard}
            biggerCoverPlacement={index % columnCount < columnCount / 2 ? "right" : "left"}
            resource={resource}
            selected={selected}
            selectedResourceIds={ownedSelection?.ids ?? []}
            selectedResources={ownedSelection?.resources ?? []}
            selectedResourceGroups={selectionGroups}
            selectionModeRef={multiSelectionRef}
            sourceTabId={props.searchId}
            sourceTabName={props.searchName}
            onResourcesDeleted={(ids) => onResourcesDeleted(ownedKeys(ids))}
            onSelected={(id, shiftKey) =>
              onSelect(resourceSelectionKey({ id, owner: resource.owner }), shiftKey)
            }
            onSelectedResourcesChanged={(ids) => reloadResources(ownedKeys(ids))}
            onSelectedResourceGroupChanged={(owner, ids) =>
              reloadResources(ids.map((id) => resourceSelectionKey({ id, owner })))
            }
            onResourceGroupDeleted={(owner, ids) =>
              onResourcesDeleted(ids.map((id) => resourceSelectionKey({ id, owner })))
            }
          />
          {resource.owner && !resource.owner.isLocal && sourcesRef.current.length > 1 && (
            <DeviceDot
              isSource
              name={resource.owner.name}
              serverId={resource.owner.serverId}
              className="absolute right-2 top-2 z-10 h-2.5 w-2.5 rounded-full ring-2 ring-black/35"
            />
          )}
        </div>
      );
    },
    [
      displayResources,
      observeListCard,
      columnCount,
      onSelect,
      onSelectedResourcesChanged,
      onResourcesDeleted,
      movePanelEnabled,
      allSelectedMovesKnownBlocked,
      startResourceDrag,
      endResourceDrag,
      props.searchId,
      props.searchName,
    ],
  );

  useImperativeHandle(ref, () => ({
    getCurrentSearch: () => searchFormRef.current,
  }));

  if (!resourceOptionsInitializedRef.current) {
    return null;
  }

  const leftPanelContent = (
    <div className="h-full pr-2">
      <FilterPanel
        reloadResources={reloadResources}
        resourceCount={resources.length}
        searchForm={searchForm}
        selectedResourceIds={localSelection(selectedIds)}
        selectedResourceCount={selectedIds.length}
        totalFilteredResourceCount={pageable?.totalCount}
        onOpenRecentlyPlayed={props.onOpenRecentlyPlayed}
        onSearch={onSearch}
        onSearchFormLiveChange={handleFilterPanelLiveChange}
        onSelectAllChange={onSelectAllChange}
      />
    </div>
  );

  const rightPanelContent = (
    <div className="flex flex-col h-full overflow-hidden">
      {(sourcesContext?.error || !!sourceErrors?.length) && (
        <div
          className="flex shrink-0 items-center gap-2 rounded-lg bg-warning-50 px-3 py-2 text-xs text-warning-700"
          role="status"
        >
          <span className="min-w-0 flex-1">
            {[
              sourcesContext?.error?.message,
              ...(sourceErrors ?? []).map(
                ({ source, error }) =>
                  `${source.name}: ${
                    source.metadata && !canReadSourceMetadata(source)
                      ? t(
                          source.metadata.denied
                            ? "management.metadata.deniedHelp"
                            : "management.metadata.incompleteHelp",
                        )
                      : error.message
                  }`,
              ),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <Button
            size="sm"
            variant="light"
            onPress={() => {
              if (sourcesContext?.error) sourcesContext.refresh();
              else void search({}, "replace", false, false);
            }}
          >
            {t("management.retry")}
          </Button>
        </div>
      )}
      {columnCount > 0 && displayResources.length > 0 && (
        <>
          {pageable &&
            pageable.pageSize != undefined &&
            Math.ceil(pageable.totalCount / pageable.pageSize) > 1 && (
              <div className={"flex items-center justify-end py-2"}>
                <Pagination
                  showControls
                  boundaries={3}
                  page={pageable.page}
                  size={"sm"}
                  total={Math.ceil(pageable.totalCount / pageable.pageSize)}
                  onChange={(p) => {
                    search(
                      {
                        page: p,
                      },
                      "replace",
                    );
                  }}
                />
              </div>
            )}
          <Resources
            ref={(r) => {
              resourcesComponentRef.current = r;
            }}
            columnCount={columnCount}
            renderCell={renderCell}
            shouldStartRectSelection={shouldStartRectSelection}
            onRectSelectionChange={onRectSelectionChange}
            onRectSelectionEnd={onRectSelectionEnd}
            onRectSelectionStart={onRectSelectionStart}
            onRectSelectionSuppressClick={onRectSelectionSuppressClick}
            onScroll={(e) => {
              if (!props.activated) {
                return;
              }

              // Load-more check is cheap, run it unthrottled so we react
              // immediately when the user hits the bottom.
              if (e.scrollHeight < e.scrollTop + e.clientHeight + 200 && !searchingRef.current) {
                const totalPage = Math.ceil(
                  (pageable?.totalCount ?? 0) / (pageable?.pageSize ?? BasePageSize),
                );

                if (
                  searchFormRef.current?.page != undefined &&
                  searchFormRef.current.page < totalPage
                ) {
                  search(
                    {
                      page: searchFormRef.current.page + 1,
                    },
                    "append",
                    false,
                    false,
                  );
                }
              }

              // Heavy: DOM query + center-resource calc + setPageable +
              // persistence call. Coalesce to once per frame, always using
              // the most recent scroll event (rAF auto-trails: when scroll
              // stops, the last scheduled frame still runs).
              lastScrollEventRef.current = e;
              if (scrollRafIdRef.current === 0) {
                scrollRafIdRef.current = requestAnimationFrame(() => {
                  scrollRafIdRef.current = 0;
                  const ev = lastScrollEventRef.current;

                  if (!ev) return;

                  // data-id is the only attribute unique to ResourceCard root
                  // divs (we can't use role='resource' — not a valid ARIA value).
                  const items = pageContainerRef.current?.querySelectorAll("div[data-id]");

                  if (!items || items.length === 0) return;

                  const x = ev.clientWidth / 2;
                  const y = ev.scrollTop + ev.clientHeight / 2;

                  let closest = items[0];
                  let minDis = Number.MAX_VALUE;

                  for (const item of items) {
                    const parent = item.parentElement;

                    if (!parent) continue;
                    const ix = parent.offsetLeft + parent.clientWidth / 2;
                    const iy = parent.offsetTop + parent.clientHeight / 2;
                    const dis = (ix - x) ** 2 + (iy - y) ** 2;

                    if (dis < minDis) {
                      minDis = dis;
                      closest = item;
                    }
                  }
                  const centerResourceKey =
                    closest.parentElement?.getAttribute("data-resource-selection-key") ??
                    closest.getAttribute("data-id") ??
                    "0";
                  const pageOffset = Math.floor(
                    resourcesRef.current.findIndex(
                      (r) => String(resourceSelectionKey(r)) === centerResourceKey,
                    ) / (searchFormRef.current?.pageSize ?? BasePageSize),
                  );
                  const currentPage = pageOffset + initStartPageRef.current;

                  if (currentPage != pageableRef.current?.page) {
                    setPageable({
                      ...pageableRef.current!,
                      page: currentPage,
                    });
                    BApi.options.patchResourceOptions({
                      searchCriteria: searchFormRef.current,
                    });
                  }
                });
              }
            }}
            onScrollToTop={() => {}}
            cellCount={displayResources.length}
            // Matches the `p-0.5` wrapper renderCell puts around every card.
            cellInset={2}
          />
        </>
      )}
      <div
        className={"mt-10 flex items-center gap-2 justify-center left-0 w-full bottom-0"}
        style={{ position: resources.length == 0 ? "relative" : "absolute" }}
      >
        {searching ? (
          <Card>
            <CardBody className={"w-[120px]"}>
              <Spinner label={t<string>("resource.search.searching")} />
            </CardBody>
          </Card>
        ) : (
          resources.length == 0 &&
          (sourceErrors?.length || sourcesContext?.error ? (
            <p className="max-w-lg px-6 py-10 text-center text-sm text-default-500" role="status">
              {t("management.metadata.partialHelp")}
            </p>
          ) : (
            <Card className="w-full max-w-lg">
              <CardBody className="gap-3 p-6">
                <div className="flex items-center gap-3">
                  <FolderOpenOutlined className="text-2xl text-default-400" />
                  <h2 className="text-lg font-medium">{t("resource.empty.title")}</h2>
                </div>
                <p className="text-sm text-default-500">{t("resource.empty.checkCriteriaDesc")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="flat" onPress={() => search({page:1},"replace",true)}>{t("resource.empty.resetCriteria")}</Button>
                  <Button as={Link} href="#/path-mark-config" size="sm" variant="light">{t("menu.mediaLibrary.setup")}</Button>
                </div>
              </CardBody>
            </Card>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div
      ref={(r) => {
        containerRef.current = r;
        pageContainerRef.current = r?.parentElement;
      }}
      className="h-full max-h-full relative"
    >
      <ResizablePanelDivider
        collapsible
        className="h-full"
        collapsedStorageKey="resource-filter-panel-collapsed"
        defaultWidth={320}
        leftPanel={leftPanelContent}
        maxWidth={500}
        minWidth={250}
        rightPanel={rightPanelContent}
        storageKey="resource-filter-panel-width"
      />
    </div>
  );
});

ResourceTabContent.displayName = "ResourceTabContent";

export default React.memo(ResourceTabContent);
