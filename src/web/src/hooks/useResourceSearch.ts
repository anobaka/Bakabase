import type { SearchForm as ManagedSearchForm } from "@/pages/resource/models";
import type { Resource } from "@/core/models/Resource";
import type { components } from "@/sdk/BApi2";

import { useState, useCallback, useRef } from "react";

import BApi from "@/sdk/BApi";
import { useManagedResourceSearch } from "@/features/management/useManagedResourceSearch";
import { hasQualifiedMediaLibraryChoices } from "@/features/management/mediaLibraryFilter";
import {
  resourceSelectionKey,
  type ResourceSelectionKey,
} from "@/features/management/resourceIdentity";
import type { ManagementSource } from "@/features/management/api";
import { ResourceAdditionalItem } from "@/sdk/constants";
import {
  getResourceEntity,
  getResourceLikeRevision,
  useResourceEntitiesStore,
  useRetainResourceKeys,
} from "@/stores/resourceEntities";

type SearchForm = components["schemas"]["Bakabase.Service.Models.Input.ResourceSearchInputModel"];

function hasOwnedFilter(group?: SearchForm["group"]): boolean {
  return (
    !!group &&
    (!!group.filters?.some((filter) => filter.owner != null) ||
      !!group.groups?.some(hasOwnedFilter))
  );
}

function requiresManagedSearch(form: SearchForm) {
  return (
    !!form.owner ||
    form.deviceIds != null ||
    hasOwnedFilter(form.group) ||
    hasQualifiedMediaLibraryChoices(form.group)
  );
}

export type PageAppliedInfo = {
  mode: "replace" | "append" | "prepend";
  pageIndex: number;
  pageSize: number;
  totalCount: number;
  keys: ResourceSelectionKey[];
  addedCount: number;
};

export type SearchOptions = {
  /** UI searches report once when results arrive; background lookups leave this unset. */
  onResult?: (totalCount: number, outcome: "success" | "failed") => void;
  /** Fires in the same commit batch as Phase 1 keys so callers can sync page ranges atomically. */
  onPageApplied?: (info: PageAppliedInfo) => void;
  saveSearch?: boolean;
  searchId?: string;
  /** How to combine new resources with existing ones */
  mode?: "replace" | "append" | "prepend";
  /** Optional filter to apply to search results */
  filter?: (resources: Resource[]) => Resource[];
};

export type UseResourceSearchHookOptions = {
  /**
   * - `"full"` (default): keeps an in-hook `resources: Resource[]` state alongside the normalized
   *   entity store for simple callers (modals, drawers, tests).
   * - `"keys-only"`: keeps only `resourceKeys: ResourceSelectionKey[]` in React state and writes
   *   entity payloads exclusively to `useResourceEntitiesStore`, so Phase 2 enrichment, likes,
   *   seenInList, and per-card reloads never re-render the parent grid.
   */
  entitiesMode?: "full" | "keys-only";
};

type SearchResponse = {
  listSessionId?: string;
  pageIndex: number;
  pageSize: number;
  totalCount: number;
};

type UseResourceSearchResult = {
  sourceErrors?: { source: ManagementSource; error: Error }[];
  searchAllResourceKeys: (form: SearchForm) => Promise<ResourceSelectionKey[]>;
  cancelResourceSelection?: () => void;
  /** Current resources list (populated in `"full"` mode) */
  resources: Resource[];
  /** Ordered resource entity keys for the current search results */
  resourceKeys: ResourceSelectionKey[];
  /** Whether the initial (basic) search is in progress */
  loading: boolean;
  /** Whether the full details are being loaded in background */
  loadingDetails: boolean;
  /** Search response metadata (pageIndex, pageSize, totalCount) */
  response: SearchResponse | undefined;
  /** Execute a search with two-phase loading optimization */
  search: (form: SearchForm, options?: SearchOptions) => Promise<Resource[]>;
  /** Manually set resources (useful for external updates) */
  setResources: React.Dispatch<React.SetStateAction<Resource[]>>;
  /** Reload specific resources by their IDs. Pass `forceRefresh` after a backend cache
   * rebuild so cover/playable UI re-resolves from the fresh data instead of stale state. */
  reloadResources: (
    ids: ResourceSelectionKey[],
    options?: { forceRefresh?: boolean },
  ) => Promise<void>;
  /** Remove resources from the list by their IDs (e.g. after deletion) */
  removeResources: (ids: ResourceSelectionKey[]) => void;
};

/**
 * Hook for searching resources with two-phase loading optimization backed by the
 * normalized resource entity store.
 *
 * Phase 1: Quick search with Cover data for fast initial display -> writes partial entities + ordered keys.
 * Phase 2: Background fetch of full details (additionalItems=All) -> merges full entities in store without
 * changing ordered keys in `"keys-only"` mode.
 */
export const useResourceSearch = (
  hookOptions?: UseResourceSearchHookOptions,
): UseResourceSearchResult => {
  const keysOnly = hookOptions?.entitiesMode === "keys-only";
  const managed = useManagedResourceSearch(hookOptions);
  const [queryUsesManaged, setQueryUsesManaged] = useState(false);
  const [resources, setResourcesState] = useState<Resource[]>([]);
  const [resourceKeys, setResourceKeys] = useState<ResourceSelectionKey[]>([]);
  const resourceKeysRef = useRef(resourceKeys);
  resourceKeysRef.current = resourceKeys;
  const [loading, setLoading] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [response, setResponse] = useState<SearchResponse>();

  useRetainResourceKeys(resourceKeys);

  // Use ref to track the latest search to avoid race conditions
  const searchIdRef = useRef(0);

  const setResources: React.Dispatch<React.SetStateAction<Resource[]>> = useCallback((action) => {
    setResourcesState((prev) => {
      const next = typeof action === "function" ? action(prev) : action;

      if (next.length > 0) {
        useResourceEntitiesStore.getState().upsertMany(next, { mode: "full" });
      }
      setResourceKeys(next.map(resourceSelectionKey));

      return next;
    });
  }, []);

  const localSearch = useCallback(
    async (form: SearchForm, options?: SearchOptions): Promise<Resource[]> => {
      const currentSearchId = ++searchIdRef.current;
      const mode = options?.mode ?? "replace";
      const filter = options?.filter;

      setLoading(true);
      setLoadingDetails(false);
      let reported = false;
      // Keep old results during "replace" (stale-while-revalidate) — avoids tearing
      // down the virtualized grid on every search.

      try {
        // Step 1: Quick search with Cover for fast initial response
        const rsp = await BApi.resource.searchResources(form, {
          additionalItems: ResourceAdditionalItem.Cover,
          saveSearch: options?.saveSearch,
          searchId: options?.searchId,
        });

        // Check if this search is still the latest one
        if (currentSearchId !== searchIdRef.current) {
          return [];
        }

        reported = true;
        options?.onResult?.(rsp.totalCount ?? 0, rsp.code ? "failed" : "success");

        let basicResources = (rsp.data || []) as Resource[];

        // Apply filter if provided
        if (filter) {
          basicResources = filter(basicResources);
        }

        // Write Phase 1 partial entities into the normalized store and update ordered keys.
        useResourceEntitiesStore.getState().upsertMany(basicResources, { mode: "partial" });
        const basicKeys = basicResources.map(resourceSelectionKey);
        const existingKeys = mode === "replace" ? undefined : new Set(resourceKeysRef.current);
        const uniqueBasicKeys = existingKeys
          ? basicKeys.filter((key) => !existingKeys.has(key))
          : basicKeys;

        setResourceKeys((prev) => {
          switch (mode) {
            case "append": {
              const seen = new Set(prev);

              return [...prev, ...basicKeys.filter((key) => !seen.has(key))];
            }
            case "prepend": {
              const seen = new Set(prev);

              return [...basicKeys.filter((key) => !seen.has(key)), ...prev];
            }
            default:
              return basicKeys;
          }
        });

        if (!keysOnly) {
          setResourcesState((prev) => {
            switch (mode) {
              case "append": {
                const seen = new Set(prev.map(resourceSelectionKey));

                return [
                  ...prev,
                  ...basicResources.filter((item) => !seen.has(resourceSelectionKey(item))),
                ];
              }
              case "prepend": {
                const seen = new Set(prev.map(resourceSelectionKey));

                return [
                  ...basicResources.filter((item) => !seen.has(resourceSelectionKey(item))),
                  ...prev,
                ];
              }
              default:
                return basicResources;
            }
          });
        }

        const appliedPageIndex = rsp.pageIndex ?? form.page ?? 1;
        const appliedPageSize = rsp.pageSize ?? form.pageSize ?? 50;
        const appliedTotalCount = rsp.totalCount ?? 0;

        options?.onPageApplied?.({
          mode,
          pageIndex: appliedPageIndex,
          pageSize: appliedPageSize,
          totalCount: appliedTotalCount,
          keys: uniqueBasicKeys,
          addedCount: uniqueBasicKeys.length,
        });

        setResponse({
          listSessionId: form.listSessionId ?? undefined,
          pageIndex: appliedPageIndex,
          pageSize: appliedPageSize,
          totalCount: appliedTotalCount,
        });
        setLoading(false);

        // Step 2: Fetch full details in background
        if (basicResources.length > 0) {
          setLoadingDetails(true);

          const ids = basicResources.map((r) => r.id);
          const baselineLikeRevisions = new Map<ResourceSelectionKey, number>(
            ids.map((id) => [id, getResourceLikeRevision(id)]),
          );
          const fullRsp = await BApi.resource.getResourcesByKeys({
            ids,
            additionalItems: ResourceAdditionalItem.All,
          });

          // Check again if this search is still the latest one
          if (currentSearchId !== searchIdRef.current) {
            return [];
          }

          if (!fullRsp.code) {
            let fullResources = (fullRsp.data || []) as Resource[];

            // Apply filter to full resources as well
            if (filter) {
              fullResources = filter(fullResources);
            }

            // Merge full details into the normalized store; in keys-only mode this updates
            // only subscribed card slices without re-rendering ResourceTabContent or Grid.
            useResourceEntitiesStore.getState().upsertMany(fullResources, {
              mode: "full",
              baselineLikeRevisions,
            });

            if (filter) {
              const allowed = new Set(fullResources.map(resourceSelectionKey));
              const basicSet = new Set(basicKeys);

              setResourceKeys((prev) =>
                prev.filter((key) => !basicSet.has(key) || allowed.has(key)),
              );
            }

            if (!keysOnly) {
              const fullIds = new Set(fullResources.map((r) => r.id));

              setResourcesState((prev) =>
                prev.map((r) => (fullIds.has(r.id) ? (getResourceEntity(r.id) ?? r) : r)),
              );
            }
            setLoadingDetails(false);

            return fullResources;
          }

          setLoadingDetails(false);
        }

        return basicResources;
      } catch (error) {
        if (currentSearchId === searchIdRef.current) {
          if (!reported) options?.onResult?.(0, "failed");
          setLoading(false);
          setLoadingDetails(false);
        }
        throw error;
      }
    },
    [keysOnly],
  );

  const reloadResources = useCallback(
    async (keys: ResourceSelectionKey[], options?: { forceRefresh?: boolean }) => {
      const ids = keys.filter((key): key is number => typeof key === "number");
      if (ids.length === 0) {
        return;
      }
      const baselineLikeRevisions = new Map<ResourceSelectionKey, number>(
        ids.map((id) => [id, getResourceLikeRevision(id)]),
      );
      const rsp = await BApi.resource.getResourcesByKeys({
        ids,
        additionalItems: ResourceAdditionalItem.All,
      });

      if (!rsp.code && rsp.data) {
        const updatedResources = rsp.data as Resource[];

        useResourceEntitiesStore.getState().upsertMany(updatedResources, {
          mode: "full",
          bustMedia: options?.forceRefresh,
          baselineLikeRevisions,
        });

        if (!keysOnly) {
          const reloadToken = options?.forceRefresh ? Date.now() : undefined;
          const updatedMap = new Map(
            updatedResources.map((r) => {
              const merged = getResourceEntity(r.id) ?? r;

              return [r.id, reloadToken !== undefined ? { ...merged, reloadToken } : merged];
            }),
          );

          setResourcesState((prev) => prev.map((r) => updatedMap.get(r.id) ?? r));
        }
      }
    },
    [keysOnly],
  );

  // Drop resources from the list immediately after they are deleted. reloadResources
  // can't do this: getResourcesByKeys returns nothing for deleted ids, and its
  // fallback would keep the stale row in the list.
  const removeResources = useCallback(
    (ids: ResourceSelectionKey[]) => {
      if (ids.length === 0) {
        return;
      }
      const idSet = new Set(ids);

      setResourceKeys((prev) => {
        const next = prev.filter((key) => !idSet.has(key));

        return next.length === prev.length ? prev : next;
      });
      if (!keysOnly) {
        setResourcesState((prev) => prev.filter((r) => !idSet.has(r.id)));
      }
      useResourceEntitiesStore.getState().removeMany(ids);
    },
    [keysOnly],
  );

  const localSearchAllResourceKeys = useCallback(async (form: SearchForm) => {
    const response = await BApi.resource.searchAllResourceIds(form);
    if (response.code) throw new Error(response.message || String(response.code));
    return response.data ?? [];
  }, []);

  const managedSearch = useCallback(
    (form: SearchForm, options?: SearchOptions) =>
      managed.search(
        {
          ...form,
          page: form.page ?? 1,
          pageSize: form.pageSize ?? 50,
        } as ManagedSearchForm,
        options,
      ),
    [managed.search],
  );
  const managedSearchAll = useCallback(
    (form: SearchForm) =>
      managed.searchAllResourceKeys({
        ...form,
        page: form.page ?? 1,
        pageSize: form.pageSize ?? 50,
      } as ManagedSearchForm),
    [managed.searchAllResourceKeys],
  );
  const search = useCallback(
    (form: SearchForm, options?: SearchOptions) => {
      const scoped = managed.enabled || requiresManagedSearch(form);
      setQueryUsesManaged(scoped);
      return scoped ? managedSearch(form, options) : localSearch(form, options);
    },
    [managed.enabled, managedSearch, localSearch],
  );
  const searchAllResourceKeys = useCallback(
    (form: SearchForm) =>
      managed.enabled || requiresManagedSearch(form)
        ? managedSearchAll(form)
        : localSearchAllResourceKeys(form),
    [managed.enabled, managedSearchAll, localSearchAllResourceKeys],
  );
  if (managed.enabled || queryUsesManaged) return { ...managed, search, searchAllResourceKeys };

  return {
    resources,
    resourceKeys,
    loading,
    loadingDetails,
    response,
    search,
    setResources,
    reloadResources,
    removeResources,
    searchAllResourceKeys,
  };
};

/**
 * Standalone progressive search function for cases where you manage state externally.
 * Useful for simple one-off searches without needing the full hook.
 */
export const progressiveSearch = async (
  searchParams: SearchForm,
  setState: React.Dispatch<React.SetStateAction<Resource[]>>,
  filter?: (resources: Resource[]) => Resource[],
): Promise<Resource[]> => {
  // Step 1: Quick search with Cover for fast initial response
  const quickRes = await BApi.resource.searchResources(searchParams, {
    additionalItems: ResourceAdditionalItem.Cover,
  });
  let basicResources = (quickRes.data ?? []) as Resource[];

  // Apply filter if provided
  if (filter) {
    basicResources = filter(basicResources);
  }

  useResourceEntitiesStore.getState().upsertMany(basicResources, { mode: "partial" });
  setState(basicResources);

  // Step 2: Fetch full details for the resources
  if (basicResources.length > 0) {
    const ids = basicResources.map((r) => r.id);
    const fullRes = await BApi.resource.getResourcesByKeys({
      ids,
      additionalItems: ResourceAdditionalItem.All,
    });
    let fullResources = (fullRes.data ?? []) as Resource[];

    // Apply filter again if provided
    if (filter) {
      fullResources = filter(fullResources);
    }

    useResourceEntitiesStore.getState().upsertMany(fullResources, { mode: "full" });
    setState(fullResources);

    return fullResources;
  }

  return basicResources;
};

export default useResourceSearch;
