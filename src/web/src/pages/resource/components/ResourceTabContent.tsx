"use client";

import type { ResourcesRef } from "./Resources";
import type { RectSelectionEnd, RectSelectionMode } from "./Resources/useRectSelection";
import type { SearchForm } from "@/pages/resource/models";
import type { Resource } from "@/core/models/Resource";
import type { ResourceCardSelectionContext } from "@/components/Resource";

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
import { usePrevious } from "react-use";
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
} from "@/features/management/resourceIdentity";
import DeviceDot from "@/features/management/DeviceDot";
import { groupResourceSelection } from "@/features/management/resourceSelection";
import { useResourceSources } from "@/features/management/resourceSourcesContext";
import {
  canReadSourceMetadata,
  sourceSearchIdentity,
  sourceSearchRevision,
} from "@/features/management/metadata";
import { formatFederationError } from "@/core/federationErrors";
import ResizablePanelDivider from "@/components/ResizablePanelDivider";
import ResourceCard from "@/components/Resource";
import { getSelectionMoveBlockReasons } from "@/components/Resource/resourceMoveEligibility";
import { useResourceOptionsStore, useUiOptionsStore } from "@/stores/options";
import { useCanAdministerShownServer } from "@/stores/remoteAccess";
import {
  getResourceEntity,
  useResourceEntitySignalRSync,
} from "@/stores/resourceEntities";
import BusinessConstants from "@/components/BusinessConstants";
import { Button, Card, CardBody, Link, Pagination, Spinner } from "@/components/bakaui";
import { quickImportPath } from "@/pages/path-mark-config/quickImport/routes";
import { hasActiveSearchCriteria } from "@/pages/resource/utils/searchSummary";
import { useResourceSearch } from "@/hooks/useResourceSearch";
import PageLoading from "@/components/PageLoading";
import { PageLoadError } from "@/hooks/usePageLoad";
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
// The selection rectangle must exclude exactly the same gutter painted by each cell.
const GridCellInset = 6;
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
  !!group &&
  !group.disabled &&
  (!!group.filters?.some(
    (filter) =>
      !filter.disabled &&
      filter.propertyPool === PropertyPool.Internal &&
      filter.propertyId === InternalProperty.SeenInList,
  ) ||
    !!group.groups?.some(filtersSeenInList));

const ResourceTabContent = React.forwardRef<ResourceTabContentRef, Props>((props, ref) => {
  const { t } = useTranslation();

  // Single ref-counted SignalR -> ResourceEntityStore sync across all mounted tabs/modals.
  useResourceEntitySignalRSync();

  const [pageable, setPageable] = useState<IPageable>();
  const pageableRef = useRef(pageable);

  // Keys-only mode: this tab tracks ordered ResourceSelectionKeys and pagination while
  // entity data lives in the normalized ResourceEntitiesStore. Phase 2 enrichment, likes,
  // seenInList, ratings, and SignalR updates never re-render this tab or the virtualized Grid.
  const {
    resources: fallbackResources,
    resourceKeys: rawResourceKeys,
    loading: searching,
    response: searchResponse,
    search: progressiveSearch,
    reloadResources,
    removeResources,
    sourceErrors,
    searchAllResourceKeys,
    cancelResourceSelection,
  } = useResourceSearch({ entitiesMode: "keys-only" });

  // Graceful fallback for unit tests that mock `useResourceSearch` with `resources` only.
  const hasKeysMode = rawResourceKeys !== undefined;
  const fallbackMap = useMemo(
    () =>
      hasKeysMode
        ? undefined
        : new Map((fallbackResources ?? []).map((r) => [resourceSelectionKey(r), r])),
    [hasKeysMode, fallbackResources],
  );
  const resourceKeys = useMemo(
    () => rawResourceKeys ?? (fallbackResources ?? []).map(resourceSelectionKey),
    [rawResourceKeys, fallbackResources],
  );

  const resolveEntity = useCallback(
    (key: ResourceSelectionKey): Resource | undefined =>
      hasKeysMode ? getResourceEntity(key) : fallbackMap?.get(key),
    [hasKeysMode, fallbackMap],
  );
  const resolveEntityRef = useRef(resolveEntity);
  resolveEntityRef.current = resolveEntity;

  const resourceKeysRef = useRef(resourceKeys);
  resourceKeysRef.current = resourceKeys;

  const [loadedPageRange, setLoadedPageRange] = useState<{ start: number; end: number }>({
    start: 1,
    end: 1,
  });
  const loadedPageRangeRef = useRef(loadedPageRange);
  loadedPageRangeRef.current = loadedPageRange;
  const keyPageMapRef = useRef<Map<ResourceSelectionKey, number>>(new Map());
  const pendingReplacePageRef = useRef(false);
  const [scrollResetToken, setScrollResetToken] = useState(0);
  const [searchingMode, setSearchingMode] = useState<"replace" | "append" | "prepend" | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);

  // Deferred keys keep heavy grid transitions low-priority so filter edits stay responsive.
  // Defer the exposure session, start page, and scroll reset token with the rows so the
  // virtualized grid and page calculations stay atomically in sync across deferred renders.
  const displayed = useDeferredValue(
    useMemo(
      () => ({
        resourceKeys,
        listSessionId: searchResponse?.listSessionId,
        startPage: loadedPageRange.start,
        scrollResetToken,
      }),
      [resourceKeys, searchResponse?.listSessionId, loadedPageRange.start, scrollResetToken],
    ),
  );
  const displayResourceKeys = displayed.resourceKeys;
  const displayedStartPageRef = useRef(displayed.startPage);
  displayedStartPageRef.current = displayed.startPage;
  // Pass undefined for setResources so list impressions patch the normalized entity store
  // directly without re-rendering ResourceTabContent or the virtualized Grid.
  const observeListCard = useSeenInList(props.activated, undefined, displayed.listSessionId);
  // Rectangle selection resolves grid indices against whatever the grid is currently
  // rendering, which is the deferred list rather than `resourceKeys`.
  const displayResourceKeysRef = useRef(displayResourceKeys);
  displayResourceKeysRef.current = displayResourceKeys;

  // Narrow option selectors keep unrelated option writes from re-rendering tabs or cards.
  const uiOptionsInitialized = useUiOptionsStore((s) => s.initialized);
  const configuredColCount = useUiOptionsStore((s) => s.data?.resource?.colCount);
  const inlineDisplayName = useUiOptionsStore((s) => s.data?.resource?.inlineDisplayName);
  const hideResourceBorder = useUiOptionsStore((s) => s.data?.resource?.hideResourceBorder);
  const hideCaptionTags = useUiOptionsStore((s) => s.data?.resource?.hideCaptionTags);
  const displayProperties = useUiOptionsStore((s) => s.data?.resource?.displayProperties);
  const resourceOptionsInitialized = useResourceOptionsStore((s) => s.initialized);
  const resourceOptionsInitializedRef = useRef(false);

  const [columnCount, setColumnCount] = useState<number>(0);
  const [searchForm, setSearchForm] = useState<SearchForm>();
  const searchFormRef = useRef(searchForm);
  const canSaveSearch = useCanAdministerShownServer();
  const pageSaveQueue = useRef(Promise.resolve());
  const listSession = useRef<string>();
  const activatedRef = useRef(props.activated);
  activatedRef.current = props.activated;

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

  const localSelection = (keys: ResourceSelectionKey[]) =>
    keys.filter((key): key is number => typeof key === "number");
  const resolveLoadedResources = useCallback(
    (keys: ResourceSelectionKey[]): Resource[] =>
      keys.map((key) => resolveEntityRef.current(key)).filter((r): r is Resource => Boolean(r)),
    [],
  );
  const localResourcesFromKeys = useCallback(
    (keys: ResourceSelectionKey[]): Resource[] =>
      resolveLoadedResources(keys).filter((item) => !item.owner || item.owner.isLocal),
    [resolveLoadedResources],
  );

  const selectionGroups = useMemo(
    () =>
      groupResourceSelection(
        selectedIds,
        resolveLoadedResources(resourceKeys),
        sourcesContext?.sources,
      ),
    [selectedIds, resourceKeys, resolveLoadedResources, sourcesContext?.sources],
  );
  const selectionGroupsRef = useRef(selectionGroups);
  selectionGroupsRef.current = selectionGroups;

  const allSelectedMovesKnownBlocked = useMemo(
    () =>
      selectedIds.some((key) => typeof key !== "number") ||
      getSelectionMoveBlockReasons(
        localSelection(selectedIds),
        localResourcesFromKeys(resourceKeys),
      ).length > 0,
    [selectedIds, resourceKeys, localResourcesFromKeys],
  );
  const movePanelEnabled = useResourceMovePanelStore(
    (state) => state.panelEnabled && !!state.sourceContext && !state.sourceContextInvalidated,
  );
  const selectedIdsRef = useRef(selectedIds);
  const selectedIdSetRef = useRef<Set<ResourceSelectionKey>>(new Set());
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
  const setResourcesComponentRef = useCallback((r: ResourcesRef | null) => {
    resourcesComponentRef.current = r;
  }, []);

  // Settings can open from any card or the toolbar. Invalidate cached row heights
  // after the new layout is rendered, regardless of which entry opened the modal.
  const cardLayout = useMemo(
    () => JSON.stringify([inlineDisplayName, hideResourceBorder, hideCaptionTags, displayProperties]),
    [inlineDisplayName, hideResourceBorder, hideCaptionTags, displayProperties],
  );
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
            const ids = await searchAllResourceKeys({
              ...(searchFormRef.current ?? { page: 1, pageSize: 100000000 }),
              listSessionId: listSession.current,
            });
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
          setSelectedIds(resourceKeysRef.current);
        }
      } else {
        setSelectedIds([]);
      }
    },
    [searchAllResourceKeys, invalidatePendingSelection, setSelectedIds],
  );

  const initializedSourcesRef = useRef<string>();
  const [restoreFailed, setRestoreFailed] = useState(false);
  const previousSourceIdentities = useRef<string>();
  const sourcesSignature = JSON.stringify(sourcesContext?.sources.map(sourceSearchRevision) ?? []);
  const sourceIdentities = JSON.stringify(sourcesContext?.sources.map(sourceSearchIdentity) ?? []);

  useEffect(() => {
    if (sourcesContext?.loading || restoreFailed) return;
    if (resourceOptionsInitializedRef.current) {
      if (initializedSourcesRef.current !== sourcesSignature) {
        initializedSourcesRef.current = sourcesSignature;
        const sourcesChanged = previousSourceIdentities.current !== sourceIdentities;
        previousSourceIdentities.current = sourceIdentities;
        // An updated metadata sequence can be our own exposure report. Rewinding
        // a paged grid on each such poll makes browsing past its first page impossible,
        // including after page 2 has been appended while the viewport center is still on page 1.
        if (
          sourcesChanged ||
          ((pageableRef.current?.page ?? searchFormRef.current?.page ?? 1) === 1 &&
            loadedPageRangeRef.current.start === 1 &&
            loadedPageRangeRef.current.end === 1)
        ) {
          void search(
            { ...searchFormRef.current, page: 1 },
            "replace",
            false,
            false,
            "refresh",
            sourcesChanged,
          );
        }
      }

      return;
    }
    if (!resourceOptionsInitialized) return;
    const controller = new AbortController();

    void BApi.resource
      .getSavedSearch({ id: props.searchId }, { signal: controller.signal })
      .then((r) => {
        if (controller.signal.aborted) return;
        if (r.code || !r.data) throw r;
        resourceOptionsInitializedRef.current = true;
        initializedSourcesRef.current = sourcesSignature;
        previousSourceIdentities.current = sourceIdentities;
        setSearchForm(r.data.search);
        // Query errors are reported by onResult, independently of restoring this tab's criteria.
        void search(r.data.search, "replace", false, true, "restored").catch(() => {});
      })
      .catch(() => {
        if (!controller.signal.aborted) setRestoreFailed(true);
      });

    return () => controller.abort();
  }, [
    resourceOptionsInitialized,
    sourcesContext?.loading,
    sourcesSignature,
    sourceIdentities,
    restoreFailed,
  ]);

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
      setSelectedIds(resourceKeysRef.current);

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
    if (uiOptionsInitialized) {
      const c = configuredColCount
        ? configuredColCount
        : BusinessConstants.DefaultResourceColumnCount;

      if (!configuredColCount) {
        const currentUiResource = useUiOptionsStore.getState().data?.resource;

        BApi.options.patchUiOptions({
          resource: {
            ...(currentUiResource || {}),
            colCount: c,
          },
        });
      }
      if (columnCount == 0 || columnCount != c) {
        setColumnCount(c);
      }
    }
  }, [uiOptionsInitialized, configuredColCount, columnCount]);

  useEffect(() => {
    searchFormRef.current = searchForm;
  }, [searchForm]);

  useEffect(() => {
    pageableRef.current = pageable;
  }, [pageable]);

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

  useEffect(() => {
    if (!props.activated) return;
    const localItems = localResourcesFromKeys(resourceKeys);

    setMovePanelContext({
      tabId: props.searchId,
      tabName: props.searchName,
      resources: localItems.map(({ id, path, displayName }) => ({
        id,
        path,
        displayName,
      })),
      selectedResources: snapshotMoveSelection(localSelection(selectedIds), localItems),
    });
  }, [
    props.activated,
    props.searchId,
    props.searchName,
    resourceKeys,
    selectedIds,
    localResourcesFromKeys,
  ]);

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

  // Layout-affecting options already trigger rearrange() above, key resets measure inside
  // Resources, newly appended cells measure on mount, and dynamic content changes report via
  // per-cell onCardResize. Avoid re-measuring all mounted cells on every page append.

  // Update pageable when search response changes
  useEffect(() => {
    if (searchResponse) {
      const applyResponsePage = pendingReplacePageRef.current;

      pendingReplacePageRef.current = false;
      setPageable((prev) => ({
        // Only update page on initial load (when prev is undefined) or when it's a replace search
        page: applyResponsePage || !prev ? searchResponse.pageIndex : prev.page,
        pageSize: searchResponse.pageSize,
        totalCount: searchResponse.totalCount,
      }));
    }
  }, [searchResponse]);

  // Auto-load more when content doesn't fill the viewport
  useEffect(() => {
    const pageSize = pageable?.pageSize;

    if (pageable && pageSize && props.activated && !searching && resourceKeys.length > 0) {
      const timer = setTimeout(() => {
        const gridElement = pageContainerRef.current?.querySelector(".ReactVirtualized__Grid");

        if (gridElement && gridElement.scrollHeight <= gridElement.clientHeight) {
          const totalPage = Math.ceil(pageable.totalCount / pageSize);
          const nextPage = loadedPageRangeRef.current.end + 1;

          if (loadedPageRangeRef.current.end > 0 && nextPage <= totalPage) {
            void search({ page: nextPage }, "append", false, false);
          }
        }
      }, 300);

      return () => clearTimeout(timer);
    }
  }, [pageable, props.activated, searching, resourceKeys.length]);

  // Sync ref during render phase to ensure renderCell gets the latest value
  if (selectedIdsRef.current !== selectedIds) {
    selectedIdsRef.current = selectedIds;
    // renderCell asks "is this one selected?" for every visible cell on every render,
    // and rectangle selection makes multi-thousand-id selections routine, so the answer
    // has to be O(1) rather than a scan of the whole list.
    selectedIdSetRef.current = new Set(selectedIds);
  }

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

  const columnCountRef = useRef(columnCount);
  columnCountRef.current = columnCount;

  const search = useCallback(
    async (
      partialForm: Partial<SearchForm>,
      renderMode: "append" | "replace" | "prepend",
      replaceSearchCriteria: boolean = false,
      save: boolean = true,
      analyticsKind: "manual" | "restored" | "refresh" = "refresh",
      resetScrollToTop: boolean = renderMode === "replace",
    ) => {
      // Prevent concurrent searches
      if (searchingRef.current && renderMode !== "replace") {
        return;
      }
      if (renderMode === "replace") {
        invalidatePendingSelection();
        const fields = ["group", "keyword", "deviceIds", "owner", "tags"] as const;
        if (
          replaceSearchCriteria ||
          fields.some(
            (key) => key in partialForm && !isEqual(partialForm[key], searchFormRef.current?.[key]),
          )
        ) {
          updateSelectedIds([]);
        }
      }

      const attempt = ++searchAttemptRef.current;
      searchingRef.current = true;
      setSearchingMode(renderMode);

      const baseForm = replaceSearchCriteria ? {} : searchFormRef.current;
      const activePageSize =
        renderMode === "replace"
          ? getPageSize(columnCountRef.current)
          : (pageableRef.current?.pageSize ??
            searchFormRef.current?.pageSize ??
            getPageSize(columnCountRef.current));

      const newForm = {
        ...baseForm,
        ...partialForm,
        pageSize: activePageSize,
      } as SearchForm;

      if (renderMode === "replace") {
        searchFormRef.current = newForm;
        setSearchForm(newForm);
        lastSelectedIndexRef.current = null;
        pendingReplacePageRef.current = true;
        const targetPage = newForm.page ?? 1;
        const nextRange = { start: targetPage, end: targetPage };

        loadedPageRangeRef.current = nextRange;
        setLoadedPageRange(nextRange);
      }

      const startedAt = performance.now();
      try {
        // A submitted search restarts "never seen". Paging and automatic replica
        // refreshes continue the same result set while the user browses it.
        if (!filtersSeenInList(newForm.group)) listSession.current = undefined;
        else if (!listSession.current || analyticsKind !== "refresh") listSession.current = uuidv4();
        const request = listSession.current
          ? { ...newForm, listSessionId: listSession.current }
          : newForm;
        return await progressiveSearch(request, {
          saveSearch: save,
          searchId: props.searchId,
          mode: renderMode,
          onPageApplied: ({ mode, pageIndex, pageSize, totalCount, keys, addedCount }) => {
            if (attempt !== searchAttemptRef.current) return;
            if (mode === "replace") {
              pendingReplacePageRef.current = false;
              keyPageMapRef.current = new Map(keys.map((key) => [key, pageIndex]));
              const nextRange = { start: pageIndex, end: pageIndex };

              loadedPageRangeRef.current = nextRange;
              setLoadedPageRange(nextRange);
              setPageable({ page: pageIndex, pageSize, totalCount });
              if (resetScrollToTop) {
                setScrollResetToken((prev) => prev + 1);
              }
            } else if (mode === "append") {
              keys.forEach((key) => keyPageMapRef.current.set(key, pageIndex));
              const nextRange = {
                start: loadedPageRangeRef.current.start,
                end: Math.max(loadedPageRangeRef.current.end, pageIndex),
              };

              loadedPageRangeRef.current = nextRange;
              setLoadedPageRange(nextRange);
            } else if (mode === "prepend") {
              keys.forEach((key) => keyPageMapRef.current.set(key, pageIndex));
              if (addedCount > 0 && lastSelectedIndexRef.current !== null) {
                lastSelectedIndexRef.current += addedCount;
              }
              const nextRange = {
                start: Math.min(loadedPageRangeRef.current.start, pageIndex),
                end: loadedPageRangeRef.current.end,
              };

              loadedPageRangeRef.current = nextRange;
              setLoadedPageRange(nextRange);
            }
          },
          onResult: (totalCount, outcome) => {
            if (attempt !== searchAttemptRef.current) return;
            if (renderMode === "replace") setSearchFailed(outcome === "failed");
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
        if (attempt === searchAttemptRef.current) {
          searchingRef.current = false;
          setSearchingMode(null);
        }
      }
    },
    [progressiveSearch, props.searchId, invalidatePendingSelection],
  );

  searchActionRef.current = search;

  const onSelect = useCallback(
    (id: ResourceSelectionKey, shiftKey: boolean = false) => {
      const currentIndex = resourceKeysRef.current.indexOf(id);

      // Shift+Click range selection
      if (shiftKey && lastSelectedIndexRef.current !== null && currentIndex !== -1) {
        const start = Math.min(lastSelectedIndexRef.current, currentIndex);
        const end = Math.max(lastSelectedIndexRef.current, currentIndex);
        const rangeIds = resourceKeysRef.current.slice(start, end + 1);

        const newSelectedIds = [...new Set([...selectedIdsRef.current, ...rangeIds])];

        setSelectedIds(newSelectedIds);
        lastSelectedIndexRef.current = currentIndex;
      } else {
        const selected = selectedIdsRef.current.includes(id);

        if (selected) {
          setSelectedIds(selectedIdsRef.current.filter((x) => x != id));
        } else {
          setSelectedIds([...selectedIdsRef.current, id]);
        }

        if (currentIndex !== -1) {
          lastSelectedIndexRef.current = currentIndex;
        }
      }
    },
    [setSelectedIds],
  );

  const onRectSelectionStart = useCallback(() => {
    rectSelectionBaseRef.current = selectedIdsRef.current;
  }, []);

  // `indices` are positions in the grid, which renders displayResourceKeys.
  const onRectSelectionChange = useCallback(
    (indices: number[], mode: RectSelectionMode) => {
      const list = displayResourceKeysRef.current;
      const boxedIds: ResourceSelectionKey[] = [];

      for (const index of indices) {
        const key = list[index];

        if (key !== undefined) {
          boxedIds.push(key);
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
    },
    [setSelectedIds],
  );

  const onRectSelectionEnd = useCallback(
    ({ cancelled }: RectSelectionEnd) => {
      if (cancelled) {
        setSelectedIds(rectSelectionBaseRef.current);
      }
    },
    [setSelectedIds],
  );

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

  const shouldStartRectSelection = useCallback(
    (event: MouseEvent) => {
      const card = (event.target as HTMLElement)?.closest<HTMLElement>("[data-resource-move-card]");
      const state = useResourceMovePanelStore.getState();

      return !shouldStartResourceMove(
        state.panelEnabled && !!state.sourceContext && !state.sourceContextInvalidated,
        !!card && selectedIdSetRef.current.has(Number(card.dataset.resourceMoveCard)),
        event,
        selectedIdsRef.current.some((key) => typeof key !== "number") ||
          getSelectionMoveBlockReasons(
            localSelection(selectedIdsRef.current),
            localResourcesFromKeys(resourceKeysRef.current),
          ).length > 0,
      );
    },
    [localResourcesFromKeys],
  );

  const startResourceDrag = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      const cardId = Number(event.currentTarget.dataset.resourceMoveCard);
      const selected = selectedIdSetRef.current.has(cardId);
      const state = useResourceMovePanelStore.getState();
      const taskState = useBTasksStore.getState();
      const localItems = localResourcesFromKeys(resourceKeysRef.current);
      const snapshot = snapshotMoveSelection(localSelection(selectedIdsRef.current), localItems);

      if (
        !state.sourceContext ||
        state.sourceContextInvalidated ||
        !shouldStartResourceMove(
          state.panelEnabled,
          selected,
          event,
          selectedIdsRef.current.some((key) => typeof key !== "number") ||
            getSelectionMoveBlockReasons(localSelection(selectedIdsRef.current), localItems)
              .length > 0,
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
    [props.searchId, props.searchName, t, localResourcesFromKeys],
  );

  const endResourceDrag = useCallback(() => {
    setMovePanelDragging(false);
    onRectSelectionSuppressClick();
  }, [onRectSelectionSuppressClick]);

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
    [removeResources, setSelectedIds],
  );

  // Stable ref read lazily by ResourceCard's context menu & operations slot, eliminating
  // fresh selection arrays and per-card inline callbacks from renderCell props.
  const onResourcesDeletedRef = useRef(onResourcesDeleted);
  onResourcesDeletedRef.current = onResourcesDeleted;
  const reloadResourcesRef = useRef(reloadResources);
  reloadResourcesRef.current = reloadResources;

  const selectionContextRef = useRef<ResourceCardSelectionContext>({
    getSelectionGroups: () => selectionGroupsRef.current,
    onResourcesDeleted: (owner, ids) =>
      onResourcesDeletedRef.current(ids.map((id) => resourceSelectionKey({ id, owner }))),
    onSelectedResourcesChanged: (owner, ids) =>
      reloadResourcesRef.current(ids.map((id) => resourceSelectionKey({ id, owner }))),
    onSelectedResourceGroupChanged: (owner, ids) =>
      reloadResourcesRef.current(ids.map((id) => resourceSelectionKey({ id, owner }))),
    onResourceGroupDeleted: (owner, ids) =>
      onResourcesDeletedRef.current(ids.map((id) => resourceSelectionKey({ id, owner }))),
  });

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
          const shownIds = localSelection(resourceKeysRef.current).filter((id) =>
            pendingMoveIdsRef.current.has(id),
          );
          const form = searchFormRef.current;

          if (!shownIds.length) {
            if (!pruneTimersRef.current.size) pendingMoveIdsRef.current.clear();

            return;
          }
          try {
            const rsp = await BApi.resource.searchAllResourceIds({
              ...(form ?? { page: 1, pageSize: 100000000 }),
              listSessionId: listSession.current,
            });

            // A tab search changed while the query was in flight; never prune its new results
            // using the previous search's matches.
            if (rsp.code || !rsp.data || form !== searchFormRef.current) return;
            const stillMatched = new Set(rsp.data);
            const currentIds = new Set(localSelection(resourceKeysRef.current));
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

  const handleGridScroll = useCallback(
    (e: {
      clientHeight: number;
      clientWidth: number;
      scrollHeight: number;
      scrollLeft: number;
      scrollTop: number;
      scrollWidth: number;
    }) => {
      if (!activatedRef.current) {
        return;
      }

      // Load-more check is cheap, run it unthrottled so we react
      // immediately when the user hits the bottom.
      if (e.scrollHeight < e.scrollTop + e.clientHeight + 200 && !searchingRef.current) {
        const totalPage = Math.ceil(
          (pageableRef.current?.totalCount ?? 0) / (pageableRef.current?.pageSize ?? BasePageSize),
        );
        const nextPage = loadedPageRangeRef.current.end + 1;

        if (loadedPageRangeRef.current.end > 0 && nextPage <= totalPage) {
          void search(
            {
              page: nextPage,
            },
            "append",
            false,
            false,
          );
        }
      }

      // Heavy: DOM query + center-resource calc + setPageable + persistence call.
      // Coalesce to once per frame, always using the most recent scroll event.
      lastScrollEventRef.current = e;
      if (scrollRafIdRef.current === 0) {
        scrollRafIdRef.current = requestAnimationFrame(() => {
          scrollRafIdRef.current = 0;
          const ev = lastScrollEventRef.current;

          // A jump can leave the previous grid visible until the new rows commit.
          if (
            !ev ||
            !activatedRef.current ||
            pendingReplacePageRef.current ||
            displayResourceKeysRef.current !== resourceKeysRef.current
          )
            return;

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
          const matchedIndex = displayResourceKeysRef.current.findIndex(
            (key) => String(key) === centerResourceKey,
          );
          const matchedKey =
            matchedIndex >= 0 ? displayResourceKeysRef.current[matchedIndex] : undefined;
          const mappedPage =
            matchedKey !== undefined ? keyPageMapRef.current.get(matchedKey) : undefined;
          const pageSize =
            pageableRef.current?.pageSize ?? searchFormRef.current?.pageSize ?? BasePageSize;
          const currentPage =
            mappedPage ??
            (matchedIndex >= 0
              ? Math.floor(matchedIndex / pageSize) + displayedStartPageRef.current
              : (pageableRef.current?.page ?? displayedStartPageRef.current));

          if (pageableRef.current && currentPage != pageableRef.current.page) {
            setPageable({
              ...pageableRef.current,
              page: currentPage,
            });
            if (searchFormRef.current && canSaveSearch) {
              // Restore reads the saved tab. Persist only the visible page, never
              // a prefetched page or unsent filter edits.
              const form = { ...searchFormRef.current, page: currentPage };

              searchFormRef.current = form;
              pageSaveQueue.current = pageSaveQueue.current
                .then(async () => {
                  if (searchFormRef.current === form)
                    await BApi.resource.putSavedSearchCriteria(form, { id: props.searchId });
                })
                .catch(() => {});
            }
          }
        });
      }
    },
    [search, canSaveSearch, props.searchId],
  );

  const handleScrollToTop = useCallback(() => {
    if (!activatedRef.current || searchingRef.current) {
      return;
    }
    const startPage = loadedPageRangeRef.current.start;

    if (startPage <= 1) {
      return;
    }
    void search(
      {
        page: startPage - 1,
      },
      "prepend",
      false,
      false,
    );
  }, [search]);

  type GridCellRenderArgs = {
    columnIndex: number;
    isVisible: boolean;
    key: string;
    parent: any;
    rowIndex: number;
    style: React.CSSProperties;
    measure: () => void;
  };

  // Every prop passed to `<ResourceCard>` is primitive or referentially stable so
  // `React.memo(ResourceCard)` skips all unchanged cards when selection toggles.
  const renderCell = useCallback(
    ({ columnIndex, rowIndex, style, isVisible, measure }: GridCellRenderArgs) => {
      const index = rowIndex * columnCount + columnIndex;

      if (index >= displayResourceKeys.length) {
        return null;
      }
      const selectionKey = displayResourceKeys[index];
      const selected = selectedIdSetRef.current.has(selectionKey);
      const fallbackEntity = fallbackMap?.get(selectionKey);
      const owner = (hasKeysMode ? getResourceEntity(selectionKey) : fallbackEntity)?.owner;

      return (
        <div
          key={selectionKey}
          className="relative"
          data-resource-move-card={typeof selectionKey === "number" ? selectionKey : undefined}
          data-resource-selection-key={String(selectionKey)}
          draggable={
            typeof selectionKey === "number" &&
            movePanelEnabled &&
            selected &&
            !allSelectedMovesKnownBlocked
          }
          style={{ ...style, padding: GridCellInset }}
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
            biggerCoverPlacement={index % columnCount < columnCount / 2 ? "right" : "left"}
            className="resource-grid-card"
            deferMedia={!props.activated || !isVisible}
            observeListCard={observeListCard}
            resource={fallbackEntity}
            resourceKey={hasKeysMode ? selectionKey : undefined}
            selected={selected}
            selectionContextRef={selectionContextRef}
            selectionModeRef={multiSelectionRef}
            sourceTabId={props.searchId}
            sourceTabName={props.searchName}
            onCardResize={measure}
            onSelectKey={onSelect}
          />
          {owner && !owner.isLocal && sourcesRef.current.length > 1 && (
            <DeviceDot
              isSource
              className="absolute right-2 top-2 z-10 h-2.5 w-2.5 rounded-full ring-2 ring-black/35"
              name={owner.name}
              serverId={owner.serverId}
            />
          )}
        </div>
      );
    },
    [
      displayResourceKeys,
      hasKeysMode,
      fallbackMap,
      selectedIds,
      observeListCard,
      columnCount,
      onSelect,
      movePanelEnabled,
      allSelectedMovesKnownBlocked,
      startResourceDrag,
      endResourceDrag,
      props.activated,
      props.searchId,
      props.searchName,
    ],
  );

  useImperativeHandle(ref, () => ({
    getCurrentSearch: () => searchFormRef.current,
  }));

  if (!resourceOptionsInitializedRef.current) {
    return restoreFailed ? (
      <PageLoadError onRetry={() => setRestoreFailed(false)} />
    ) : (
      <PageLoading />
    );
  }

  const leftPanelContent = (
    <div className="resource-filter-host h-full">
      <FilterPanel
        reloadResources={reloadResources}
        resourceCount={resourceKeys.length}
        searchForm={searchForm}
        selectedResourceCount={selectedIds.length}
        selectedResourceIds={localSelection(selectedIds)}
        totalFilteredResourceCount={pageable?.totalCount}
        onOpenRecentlyPlayed={props.onOpenRecentlyPlayed}
        onSearch={onSearch}
        onSearchFormLiveChange={handleFilterPanelLiveChange}
        onSelectAllChange={onSelectAllChange}
      />
    </div>
  );

  const firstSearch = searching && !searchResponse && !resourceKeys.length;
  const failedSearch =
    !searching &&
    searchFailed &&
    !resourceKeys.length &&
    !sourceErrors?.length &&
    !sourcesContext?.error;
  const rightPanelContent = firstSearch ? (
    <PageLoading />
  ) : failedSearch ? (
    <PageLoadError onRetry={() => void search({}, "replace").catch(() => {})} />
  ) : (
    <div className="flex flex-col h-full overflow-hidden">
      {(sourcesContext?.error || !!sourceErrors?.length) && (
        <div
          className="flex shrink-0 items-center gap-2 rounded-lg bg-warning-50 px-3 py-2 text-xs text-warning-700"
          role="status"
        >
          <span className="min-w-0 flex-1">
            {[
              sourcesContext?.error
                ? formatFederationError(sourcesContext.error, "management.sourcesError", t)
                : undefined,
              ...(sourceErrors ?? []).map(
                ({ source, error }) =>
                  `${source.name}: ${
                    source.metadata && !canReadSourceMetadata(source)
                      ? t(
                          source.metadata.denied
                            ? "management.metadata.deniedHelp"
                            : "management.metadata.incompleteHelp",
                        )
                      : formatFederationError(error, "federation.error.network", t)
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
      {columnCount > 0 && displayResourceKeys.length > 0 && (
        <>
          {pageable &&
            pageable.pageSize != undefined &&
            Math.ceil(pageable.totalCount / pageable.pageSize) > 1 && (
              <div className={"flex items-center justify-end py-2"}>
                <Pagination
                  showControls
                  showQuickJumper
                  boundaries={3}
                  page={pageable.page}
                  size={"sm"}
                  total={Math.ceil(pageable.totalCount / pageable.pageSize)}
                  onChange={(p) => {
                    void search(
                      {
                        page: p,
                      },
                      "replace",
                    );
                  }}
                />
              </div>
            )}
          <div className="relative grow min-h-[0] flex flex-col">
            {searching && searchingMode === "prepend" && (
              <div
                className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-20"
                role="status"
              >
                <Card shadow="sm">
                  <CardBody className="flex-row items-center gap-2 py-1.5 px-3">
                    <Spinner size="sm" />
                    <span className="text-xs text-default-600 whitespace-nowrap">
                      {t("resource.search.loadingPreviousPage")}
                    </span>
                  </CardBody>
                </Card>
              </div>
            )}
            <Resources
              ref={setResourcesComponentRef}
              cellCount={displayResourceKeys.length}
              cellInset={GridCellInset}
              columnCount={columnCount}
              itemKeys={displayResourceKeys}
              renderCell={renderCell}
              scrollResetToken={displayed.scrollResetToken}
              shouldStartRectSelection={shouldStartRectSelection}
              onRectSelectionChange={onRectSelectionChange}
              onRectSelectionEnd={onRectSelectionEnd}
              onRectSelectionStart={onRectSelectionStart}
              onRectSelectionSuppressClick={onRectSelectionSuppressClick}
              onScroll={handleGridScroll}
              onScrollToTop={handleScrollToTop}
            />
          </div>
        </>
      )}
      <div
        className={"mt-10 flex items-center gap-2 justify-center left-0 w-full bottom-0"}
        style={{ position: resourceKeys.length == 0 ? "relative" : "absolute" }}
      >
        {searching && searchingMode !== "prepend" ? (
          <Card>
            <CardBody className={"w-[120px]"}>
              <Spinner label={t<string>("resource.search.searching")} />
            </CardBody>
          </Card>
        ) : (
          resourceKeys.length == 0 &&
          (sourceErrors?.length || sourcesContext?.error ? (
            <p className="max-w-lg px-6 py-10 text-center text-sm text-default-500" role="status">
              {t("management.metadata.partialHelp")}
            </p>
          ) : hasActiveSearchCriteria(searchForm) ? (
            <Card className="w-full max-w-lg">
              <CardBody className="gap-3 p-6">
                <div className="flex items-center gap-3">
                  <FolderOpenOutlined className="text-2xl text-default-400" />
                  <h2 className="text-lg font-medium">{t("resource.empty.title")}</h2>
                </div>
                <p className="text-sm text-default-500">{t("resource.empty.checkCriteriaDesc")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    color="primary"
                    size="sm"
                    onPress={() => search({ page: 1 }, "replace", true)}
                  >
                    {t("resource.empty.resetCriteria")}
                  </Button>
                  <Button as={Link} href={`#${quickImportPath()}`} size="sm" variant="flat">
                    {t("resource.empty.quickAddFolder")}
                  </Button>
                </div>
              </CardBody>
            </Card>
          ) : (
            <Card className="w-full max-w-lg">
              <CardBody className="gap-3 p-6">
                <div className="flex items-center gap-3">
                  <FolderOpenOutlined className="text-2xl text-primary" />
                  <h2 className="text-lg font-medium">{t("resource.empty.noResourcesYetTitle")}</h2>
                </div>
                <p className="text-sm text-default-500">{t("resource.empty.noResourcesYetDesc")}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button as={Link} color="primary" href={`#${quickImportPath()}`} size="sm">
                    {t("resource.empty.quickAddFolder")}
                  </Button>
                  <Button as={Link} href="#/path-mark-config" size="sm" variant="light">
                    {t("menu.mediaLibrary.setup")}
                  </Button>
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
        className="resource-panes h-full"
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
