import type { components } from "@/sdk/BApi2";
import type { IdName } from "@/components/types";
import type { SearchForm as ResourceSearchForm } from "@/pages/resource/models";
import type { ResourceTabItem } from "@/pages/resource/components/ResourceTabBar/SortableResourceTab";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { arrayMove } from "@dnd-kit/sortable";

import { useResourceOptionsStore } from "@/stores/options";
import { usePendingSearchStore } from "@/stores/pendingSearch";
import { FilterDisplayMode } from "@/sdk/constants";
import BApi from "@/sdk/BApi.tsx";
import {
  ResourceSourcesProvider,
  useResourceSources,
} from "@/features/management/resourceSourcesContext";
import { useManagementSources } from "@/features/management/useManagementSources";
import ResourceTabContent from "@/pages/resource/components/ResourceTabContent";
import ResourceTabBar from "@/pages/resource/components/ResourceTabBar";
import RecentlyPlayedDrawer from "@/pages/resource/components/RecentlyPlayedDrawer";
import { buildAutoTabName } from "@/pages/resource/utils/buildAutoTabName";
import { ResourceMovePanelDock } from "@/components/ResourceMovePanel";
import { BakaUIProvider } from "@/components/bakaui-next/provider";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PageLoading from "@/components/PageLoading";
import { PageLoadError } from "@/hooks/usePageLoad";
import "./appearance.css";

type SearchForm = components["schemas"]["Bakabase.Service.Models.Input.ResourceSearchInputModel"];
type SavedSearchTab = IdName<string> & { color?: string | null };

const MaxMountedTabs = 10;
const EmptySearchForms: Record<string, ResourceSearchForm | undefined> = {};

const LocalResourcePage = () => {
  const { t } = useTranslation();
  const [savedSearches, setSavedSearches] = useState<SavedSearchTab[]>([]);
  const savedSearchesRef = useRef(savedSearches);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>("");
  const [activeSearchId, setActiveSearchId] = useState<string>();
  const [mountedTabIds, setMountedTabIds] = useState<string[]>([]);
  const [removingTabId, setRemovingTabId] = useState<string | null>(null);
  const [recentlyPlayedOpen, setRecentlyPlayedOpen] = useState(false);
  // Live search-form state per mounted tab, surfaced by ResourceTabContent so
  // the tab name can track filter edits in real time.
  const [liveSearchForms, setLiveSearchForms] = useState<
    Record<string, ResourceSearchForm | undefined>
  >({});
  // Load names and summaries for untouched tabs together, without mounting their resource grids.
  const [fetchedSearchState, setFetchedSearchState] = useState<{
    scope?: string;
    forms: Record<string, ResourceSearchForm | undefined>;
  }>({ forms: EmptySearchForms });
  const searchFormRequestRef = useRef<{
    scope: string;
    controller: AbortController;
    batchPending: boolean;
    requestedIds: Set<string>;
  }>();
  const reorderRevisionRef = useRef(0);
  const resourceOptionsInitialized = useResourceOptionsStore((s) => s.initialized);
  const storeSavedSearches = useResourceOptionsStore((s) => s.data.savedSearches);
  const sourcesContext = useResourceSources();
  const localSource = sourcesContext?.sources.find((source) => source.isLocal);
  const searchScope = JSON.stringify([
    BApi.baseUrl,
    localSource?.serverId,
    localSource?.libraryEpoch,
  ]);
  const fetchedSearchForms =
    fetchedSearchState.scope === searchScope ? fetchedSearchState.forms : EmptySearchForms;
  const currentSearchScopeRef = useRef(searchScope);
  const savedSearchIdsRef = useRef(new Set<string>());

  savedSearchesRef.current = savedSearches;
  currentSearchScopeRef.current = searchScope;
  savedSearchIdsRef.current = new Set(savedSearches.map((search) => search.id));
  const canLoadSearchForms =
    resourceOptionsInitialized && !sourcesContext?.loading && savedSearches.length > 0;
  const pendingSearch = usePendingSearchStore((s) => s.pendingSearch);
  const consumePendingSearch = usePendingSearchStore((s) => s.consumePendingSearch);
  const optionsInitialized = useRef(false);

  const handleSearchFormChange = useCallback(
    (searchId: string, form: ResourceSearchForm | undefined) => {
      setLiveSearchForms((prev) => {
        if (Object.prototype.hasOwnProperty.call(prev, searchId) && prev[searchId] === form)
          return prev;

        return { ...prev, [searchId]: form };
      });
    },
    [],
  );

  // A failed batch or a newly created tab can retry on hover, without duplicating the initial batch.
  const ensureSearchForm = useCallback((searchId: string) => {
    const request = searchFormRequestRef.current;

    if (!request || request.batchPending || request.requestedIds.has(searchId)) return;
    request.requestedIds.add(searchId);

    BApi.resource
      .getSavedSearch(
        { id: searchId },
        { signal: request.controller.signal, showErrorToast: false },
      )
      .then((r) => {
        if (
          request.controller.signal.aborted ||
          searchFormRequestRef.current !== request ||
          currentSearchScopeRef.current !== request.scope ||
          !savedSearchIdsRef.current.has(searchId)
        )
          return;
        const search = r.data?.search;

        if (search) {
          setFetchedSearchState((prev) => ({
            scope: request.scope,
            forms: { ...prev.forms, [searchId]: search },
          }));
        } else {
          request.requestedIds.delete(searchId);
        }
      })
      .catch(() => {
        request.requestedIds.delete(searchId);
      });
  }, []);

  const creatingTabRef = useRef(false);
  const [isCreatingTab, setIsCreatingTab] = useState(false);
  const [failedInitialSearch, setFailedInitialSearch] = useState<SearchForm>();

  const changeTab = useCallback((searchId: string) => {
    // LRU of mounted tabs: bounds memory while still caching recently used tabs.
    setMountedTabIds((prev) =>
      [searchId, ...prev.filter((id) => id !== searchId)].slice(0, MaxMountedTabs),
    );
    setActiveSearchId(searchId);
    // Save to localStorage for persistence across page refreshes
    localStorage.setItem("resource-active-tab-id", searchId);
  }, []);

  const handleOpenRecentlyPlayed = useCallback(() => setRecentlyPlayedOpen(true), []);

  const searchInNewTab = useCallback(
    async (f: SearchForm, insertAfterId?: string, initialColor?: string) => {
      if (creatingTabRef.current) return;
      creatingTabRef.current = true;
      setIsCreatingTab(true);

      try {
        const result = await BApi.resource
          .saveNewResourceSearch({
            search: f,
            displayMode: FilterDisplayMode.Simple,
            color: initialColor,
          })
          .catch(() => undefined);
        const newSearch = result?.data;

        if (!newSearch) {
          // The SDK reports the error. Without a tab yet, preserve the query for a retry.
          if (!savedSearchesRef.current.length) setFailedInitialSearch(f);

          return;
        }
        setFailedInitialSearch(undefined);

        const current = savedSearchesRef.current;
        const insertIdx = insertAfterId ? current.findIndex((s) => s.id === insertAfterId) : -1;
        const nextIdsToPersist =
          insertIdx >= 0
            ? [
                ...current.slice(0, insertIdx + 1).map((s) => s.id),
                newSearch.id,
                ...current.slice(insertIdx + 1).map((s) => s.id),
              ]
            : undefined;

        setSavedSearches((prev) => {
          if (insertAfterId) {
            const idx = prev.findIndex((s) => s.id === insertAfterId);

            if (idx >= 0) {
              return [...prev.slice(0, idx + 1), newSearch, ...prev.slice(idx + 1)];
            }
          }

          return [...prev, newSearch];
        });
        changeTab(newSearch.id);

        if (nextIdsToPersist) {
          void BApi.resource
            .putSavedSearchOrder(nextIdsToPersist, { showErrorToast: false })
            .catch(() => {});
        }
      } finally {
        creatingTabRef.current = false;
        setIsCreatingTab(false);
      }
    },
    [changeTab],
  );

  const createBlankTab = useCallback(() => {
    void searchInNewTab({ page: 1, pageSize: 50 });
  }, [searchInNewTab]);

  // Initialize saved tabs and apply incoming searches in one place. An incoming
  // search must win over the default tab, including when options arrive later.
  useEffect(() => {
    if (!resourceOptionsInitialized) return;
    let needsInitialTab = false;

    if (!optionsInitialized.current) {
      optionsInitialized.current = true;
      const saved = storeSavedSearches ?? [];

      setSavedSearches(saved);
      needsInitialTab = saved.length === 0;
      if (saved.length > 0) {
        const savedActiveTabId = localStorage.getItem("resource-active-tab-id");
        const savedTabExists = savedActiveTabId && saved.some((s) => s.id === savedActiveTabId);

        changeTab(savedTabExists ? savedActiveTabId : saved[0].id);
      }
    }

    // Leave a newly arrived search in the store while another tab is saving.
    // Completion changes isCreatingTab so it can be picked up without being lost.
    if (creatingTabRef.current) return;
    // Read and consume the live store value, not a closure from an earlier render.
    const incoming = consumePendingSearch();

    if (incoming || needsInitialTab) {
      void searchInNewTab(incoming ?? { page: 1, pageSize: 50 });
    }
  }, [
    resourceOptionsInitialized,
    storeSavedSearches,
    pendingSearch,
    isCreatingTab,
    consumePendingSearch,
    searchInNewTab,
    changeTab,
  ]);

  useEffect(() => {
    setFetchedSearchState({ scope: searchScope, forms: EmptySearchForms });
    if (!canLoadSearchForms) return;
    const request = {
      scope: searchScope,
      controller: new AbortController(),
      batchPending: true,
      requestedIds: new Set<string>(),
    };

    searchFormRequestRef.current = request;
    BApi.resource
      .getSavedSearches({ signal: request.controller.signal, showErrorToast: false })
      .then((response) => {
        if (
          request.controller.signal.aborted ||
          searchFormRequestRef.current !== request ||
          currentSearchScopeRef.current !== request.scope
        )
          return;
        const forms: Record<string, ResourceSearchForm> = {};

        for (const search of response.data ?? []) {
          if (!savedSearchIdsRef.current.has(search.id)) continue;
          forms[search.id] = search.search;
          request.requestedIds.add(search.id);
        }
        setFetchedSearchState({ scope: request.scope, forms });
      })
      .catch(() => {
        // Individual hover reads remain available after an initial loading failure.
      })
      .finally(() => {
        request.batchPending = false;
      });

    return () => {
      request.controller.abort();
      if (searchFormRequestRef.current === request) searchFormRequestRef.current = undefined;
    };
  }, [canLoadSearchForms, searchScope]);

  // The displayed name uses the user-set name when present, otherwise an
  // auto-generated combination of current filter values or the batch-loaded criteria.
  // A live cleared form must take precedence over older saved filters.
  // When neither has filters it falls back to a localized
  // "Search N" placeholder so the tab still reads as something.
  const getDisplayName = useCallback(
    (s: IdName<string>, index: number): string => {
      if (s.name) return s.name;
      const form = Object.prototype.hasOwnProperty.call(liveSearchForms, s.id)
        ? liveSearchForms[s.id]
        : fetchedSearchForms[s.id];
      const auto = buildAutoTabName(form);

      if (auto) return auto;

      return `${t<string>("common.action.search")} ${index + 1}`;
    },
    [liveSearchForms, fetchedSearchForms, t],
  );

  const beginRename = useCallback(
    (id: string) => {
      const list = savedSearchesRef.current;
      const index = list.findIndex((x) => x.id === id);

      if (index < 0) return;
      setEditingId(id);
      setEditingName(getDisplayName(list[index], index));
    },
    [getDisplayName],
  );

  const cancelRename = useCallback(() => {
    setEditingId(null);
  }, []);

  const saveTabName = useCallback(async (id: string, nextName: string) => {
    const normalized = nextName.trim();

    setSavedSearches((prev) => prev.map((x) => (x.id === id ? { ...x, name: normalized } : x)));
    await BApi.resource.putSavedSearchName(normalized, { id });
  }, []);

  const commitRename = useCallback(async () => {
    if (editingId == null) return;
    const id = editingId;

    setEditingId(null);
    await saveTabName(id, editingName);
  }, [editingId, editingName, saveTabName]);

  const resetAutoName = useCallback(
    async (id: string) => {
      if (editingId === id) {
        setEditingId(null);
      }
      await saveTabName(id, "");
    },
    [editingId, saveTabName],
  );

  const previewTabColor = useCallback((id: string, color: string | undefined) => {
    setSavedSearches((prev) =>
      prev.map((x) => (x.id === id ? { ...x, color: color ?? undefined } : x)),
    );
  }, []);

  const changeTabColor = useCallback(async (id: string, color: string | undefined) => {
    const previous = savedSearchesRef.current.find((x) => x.id === id)?.color;

    setSavedSearches((prev) =>
      prev.map((x) => (x.id === id ? { ...x, color: color ?? undefined } : x)),
    );

    try {
      const rsp = await BApi.resource.putSavedSearchColor(color ?? "", { id });

      if (rsp.code) {
        setSavedSearches((prev) => prev.map((x) => (x.id === id ? { ...x, color: previous } : x)));
      }
    } catch {
      setSavedSearches((prev) => prev.map((x) => (x.id === id ? { ...x, color: previous } : x)));
    }
  }, []);

  const duplicateTab = useCallback(
    async (id: string) => {
      const sourceColor = savedSearchesRef.current.find((x) => x.id === id)?.color ?? undefined;
      let sourceForm = Object.prototype.hasOwnProperty.call(liveSearchForms, id)
        ? liveSearchForms[id]
        : fetchedSearchForms[id];

      if (!sourceForm) {
        try {
          const rsp = await BApi.resource.getSavedSearch({ id }, { showErrorToast: false });

          sourceForm = rsp.data?.search;
        } catch {
          // Fall back to a fresh blank search if reading the source tab fails.
        }
      }

      await searchInNewTab({ ...(sourceForm ?? { pageSize: 50 }), page: 1 }, id, sourceColor);
    },
    [liveSearchForms, fetchedSearchForms, searchInNewTab],
  );

  const removeSaved = useCallback(
    async (id: string) => {
      if (removingTabId || savedSearchesRef.current.length <= 1) return;
      setRemovingTabId(id);

      try {
        await BApi.resource.deleteSavedSearch({ id });
        savedSearchIdsRef.current.delete(id);
        const current = savedSearchesRef.current;
        const idx = current.findIndex((x) => x.id === id);
        const prev = current[idx - 1];
        const next = current[idx + 1];

        setSavedSearches((prevSearches) => prevSearches.filter((s) => s.id !== id));
        setMountedTabIds((prevIds) => prevIds.filter((mid) => mid !== id));
        setLiveSearchForms((prevForms) => {
          if (!Object.prototype.hasOwnProperty.call(prevForms, id)) return prevForms;
          const nextForms = { ...prevForms };

          delete nextForms[id];

          return nextForms;
        });

        if (activeSearchId === id) {
          const newActiveTab = (prev ?? next)?.id;

          if (newActiveTab) {
            changeTab(newActiveTab);
          } else {
            localStorage.removeItem("resource-active-tab-id");
          }
        }
      } finally {
        setRemovingTabId(null);
      }
    },
    [removingTabId, activeSearchId, changeTab],
  );

  const removeManySaved = useCallback(
    async (idsToRemove: string[], fallbackActiveId: string) => {
      if (removingTabId || idsToRemove.length === 0) return;
      const removeSet = new Set(idsToRemove);
      const remaining = savedSearchesRef.current.filter((s) => !removeSet.has(s.id));

      if (remaining.length === 0) return;
      setRemovingTabId(idsToRemove[0]);

      try {
        await BApi.resource.deleteSavedSearches({ ids: idsToRemove });
        idsToRemove.forEach((id) => savedSearchIdsRef.current.delete(id));
        setSavedSearches((prev) => prev.filter((s) => !removeSet.has(s.id)));
        setMountedTabIds((prev) => prev.filter((mid) => !removeSet.has(mid)));
        setLiveSearchForms((prev) => {
          let changed = false;
          const next = { ...prev };

          for (const id of idsToRemove) {
            if (Object.prototype.hasOwnProperty.call(next, id)) {
              delete next[id];
              changed = true;
            }
          }

          return changed ? next : prev;
        });

        if (activeSearchId && removeSet.has(activeSearchId)) {
          const target = remaining.some((s) => s.id === fallbackActiveId)
            ? fallbackActiveId
            : remaining[0].id;

          changeTab(target);
        }
      } finally {
        setRemovingTabId(null);
      }
    },
    [removingTabId, activeSearchId, changeTab],
  );

  const closeOtherTabs = useCallback(
    (keepId: string) => {
      const ids = savedSearchesRef.current.filter((s) => s.id !== keepId).map((s) => s.id);

      void removeManySaved(ids, keepId);
    },
    [removeManySaved],
  );

  const closeTabsToRight = useCallback(
    (anchorId: string) => {
      const list = savedSearchesRef.current;
      const idx = list.findIndex((s) => s.id === anchorId);

      if (idx < 0 || idx >= list.length - 1) return;
      const ids = list.slice(idx + 1).map((s) => s.id);

      void removeManySaved(ids, anchorId);
    },
    [removeManySaved],
  );

  const reorderTabs = useCallback(async (fromId: string, toId: string) => {
    const previous = savedSearchesRef.current;
    const oldIndex = previous.findIndex((s) => s.id === fromId);
    const newIndex = previous.findIndex((s) => s.id === toId);

    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;

    const reordered = arrayMove(previous, oldIndex, newIndex);
    const revision = ++reorderRevisionRef.current;

    setSavedSearches(reordered);

    try {
      const rsp = await BApi.resource.putSavedSearchOrder(reordered.map((s) => s.id));

      if (rsp.code && revision === reorderRevisionRef.current) {
        setSavedSearches(previous);
      }
    } catch {
      if (revision === reorderRevisionRef.current) {
        setSavedSearches(previous);
      }
    }
  }, []);

  const revealTabSummary = useCallback(
    (id: string) => {
      if (!Object.prototype.hasOwnProperty.call(liveSearchForms, id)) {
        ensureSearchForm(id);
      }
    },
    [liveSearchForms, ensureSearchForm],
  );

  const tabItems = useMemo<ResourceTabItem[]>(
    () =>
      savedSearches.map((s, i) => {
        const hasLiveForm = Object.prototype.hasOwnProperty.call(liveSearchForms, s.id);
        const summaryForm = hasLiveForm ? liveSearchForms[s.id] : fetchedSearchForms[s.id];

        return {
          id: s.id,
          customName: s.name ?? "",
          displayName: getDisplayName(s, i),
          color: s.color ?? undefined,
          summaryForm,
        };
      }),
    [savedSearches, liveSearchForms, fetchedSearchForms, getDisplayName],
  );

  if (!resourceOptionsInitialized || !tabItems.length) {
    return failedInitialSearch && !isCreatingTab ? (
      <PageLoadError onRetry={() => void searchInNewTab(failedInitialSearch)} />
    ) : (
      <PageLoading />
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {tabItems.length > 0 && (
        <ResourceTabBar
          activeId={activeSearchId}
          editingId={editingId}
          editingName={editingName}
          isCreatingTab={isCreatingTab}
          removingTabId={removingTabId}
          tabs={tabItems}
          onBeginRename={beginRename}
          onCancelRename={cancelRename}
          onChangeTabColor={changeTabColor}
          onCloseOtherTabs={closeOtherTabs}
          onCloseTab={removeSaved}
          onCloseTabsToRight={closeTabsToRight}
          onCommitRename={commitRename}
          onCreateTab={createBlankTab}
          onDuplicateTab={duplicateTab}
          onEditingNameChange={setEditingName}
          onPreviewTabColor={previewTabColor}
          onReorderTabs={reorderTabs}
          onResetAutoName={resetAutoName}
          onRevealSummary={revealTabSummary}
          onSelectTab={changeTab}
        />
      )}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        <div className="flex flex-col flex-1 min-h-0 min-w-0">
          {savedSearches.map((s, index) => {
            const isActive = s.id === activeSearchId;

            return (
              <div key={s.id} className={`grow min-h-0 ${isActive ? "" : "hidden"}`}>
                {mountedTabIds.includes(s.id) && (
                  <ResourceTabContent
                    activated={isActive}
                    searchId={s.id}
                    searchInNewTab={searchInNewTab}
                    searchName={getDisplayName(s, index)}
                    onOpenRecentlyPlayed={handleOpenRecentlyPlayed}
                    onSearchFormChange={handleSearchFormChange}
                  />
                )}
              </div>
            );
          })}
        </div>
        <ResourceMovePanelDock />
      </div>
      <RecentlyPlayedDrawer
        isOpen={recentlyPlayedOpen}
        onClose={() => setRecentlyPlayedOpen(false)}
      />
    </div>
  );
};

/** The same resource page renders local and managed resources; only the data scope changes. */
const ResourcePage = () => {
  const management = useManagementSources();
  const { isDarkMode } = useBakabaseContext();
  const { i18n } = useTranslation();

  return (
    <ResourceSourcesProvider value={management}>
      <BakaUIProvider
        inheritHeroUI
        className="bk-resource-page"
        locale={i18n?.language?.startsWith("en") ? "en" : "cn"}
        theme={isDarkMode ? "dark" : "light"}
      >
        <LocalResourcePage />
      </BakaUIProvider>
    </ResourceSourcesProvider>
  );
};

export default ResourcePage;
