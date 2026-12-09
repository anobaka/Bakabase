import type { SearchForm as ManagedSearchForm } from "@/pages/resource/models";
import type { Resource } from "@/core/models/Resource";
import type { components } from "@/sdk/BApi2";

import { useState, useCallback, useRef } from "react";

import BApi from "@/sdk/BApi";
import { useManagedResourceSearch } from "@/features/management/useManagedResourceSearch";
import { hasQualifiedMediaLibraryChoices } from "@/features/management/mediaLibraryFilter";
import type { ResourceSelectionKey } from "@/features/management/resourceIdentity";
import type { ManagementSource } from "@/features/management/api";
import { ResourceAdditionalItem } from "@/sdk/constants";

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

export type SearchOptions = {
  /** UI searches report once when results arrive; background lookups leave this unset. */
  onResult?: (totalCount: number, outcome: "success" | "failed") => void;
  saveSearch?: boolean;
  searchId?: string;
  /** How to combine new resources with existing ones */
  mode?: "replace" | "append" | "prepend";
  /** Optional filter to apply to search results */
  filter?: (resources: Resource[]) => Resource[];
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
  /** Current resources list */
  resources: Resource[];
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
 * Hook for searching resources with two-phase loading optimization.
 *
 * Phase 1: Quick search with Cache data for fast initial display
 * Phase 2: Background fetch of full details (additionalItems=All) for complete data
 *
 * @example
 * const { resources, loading, loadingDetails, search, reloadResources } = useResourceSearch();
 *
 * // Basic usage
 * useEffect(() => {
 *   search({ page: 1, pageSize: 20, group: { ... } });
 * }, []);
 *
 * // Append mode for infinite scroll
 * const loadMore = () => {
 *   search({ page: currentPage + 1, pageSize: 20 }, { mode: 'append' });
 * };
 *
 * // With filter
 * search({ page: 1, pageSize: 20 }, {
 *   filter: (resources) => resources.filter(r => r.playedAt)
 * });
 */
export const useResourceSearch = (): UseResourceSearchResult => {
  const managed = useManagedResourceSearch();
  const [queryUsesManaged, setQueryUsesManaged] = useState(false);
  const [resources, setResources] = useState<Resource[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [response, setResponse] = useState<SearchResponse>();

  // Use ref to track the latest search to avoid race conditions
  const searchIdRef = useRef(0);
  // Keep a ref to resources for use in callbacks
  const resourcesRef = useRef(resources);

  resourcesRef.current = resources;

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
        // Step 1: Quick search with Cache for fast initial response
        // Cache allows ResourceCover and PlayableFiles to use cached data immediately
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

        console.log(
          "[useResourceSearch] Phase 1 (Cache) loaded",
          basicResources.length,
          "resources. Sample properties:",
          basicResources.slice(0, 3).map((r) => ({
            id: r.id,
            hasProperties: !!r.properties,
            propertyKeys: r.properties ? Object.keys(r.properties) : [],
            mediaLibraries: r.mediaLibraries,
            category: r.category?.name,
          })),
        );

        // Apply filter if provided
        if (filter) {
          basicResources = filter(basicResources);
        }

        // Update resources based on mode
        setResources((prev) => {
          switch (mode) {
            case "append":
              return [...prev, ...basicResources];
            case "prepend":
              return [...basicResources, ...prev];
            default:
              return basicResources;
          }
        });

        setResponse({
          listSessionId: form.listSessionId ?? undefined,
          pageIndex: rsp.pageIndex!,
          pageSize: rsp.pageSize!,
          totalCount: rsp.totalCount!,
        });
        setLoading(false);

        // Step 2: Fetch full details in background
        if (basicResources.length > 0) {
          setLoadingDetails(true);

          const ids = basicResources.map((r) => r.id);
          const likesBeforeRead = new Map(basicResources.map((r) => [r.id, r.likeCount]));
          const fullRsp = await BApi.resource.getResourcesByKeys({
            ids,
            additionalItems: ResourceAdditionalItem.All,
          });

          // Check again if this search is still the latest one
          if (currentSearchId !== searchIdRef.current) {
            console.log(
              "[useResourceSearch] Phase 2 aborted: searchId mismatch",
              currentSearchId,
              "!==",
              searchIdRef.current,
            );

            return [];
          }

          if (!fullRsp.code) {
            let fullResources = (fullRsp.data || []) as Resource[];

            console.log(
              "[useResourceSearch] Phase 2 (All) loaded",
              fullResources.length,
              "resources. Sample properties:",
              fullResources.slice(0, 3).map((r) => ({
                id: r.id,
                hasProperties: !!r.properties,
                propertyPools: r.properties
                  ? Object.keys(r.properties).map((pool) => ({
                      pool,
                      propIds: Object.keys(r.properties![pool as any] || {}),
                    }))
                  : [],
                mediaLibraries: r.mediaLibraries,
                category: r.category?.name,
              })),
            );

            // Apply filter to full resources as well
            if (filter) {
              fullResources = filter(fullResources);
            }

            // For append/prepend mode, we need to replace only the newly added resources
            const fullResourcesMap = new Map(fullResources.map((r) => [r.id, r]));

            setResources((prev) => {
              const next = prev.map((r) => {
                const fresh = fullResourcesMap.get(r.id);
                if (!fresh) return r;
                // A visible Phase 1 card may already have accepted a like or a
                // seen notification after this background read started.
                if (r.likeCount !== likesBeforeRead.get(r.id)) fresh.likeCount = r.likeCount;
                if (r.seenInList) fresh.seenInList = true;
                return fresh;
              });

              console.log(
                "[useResourceSearch] Phase 2 setResources: prev refs === next refs?",
                prev.map((r, i) => r === next[i]),
              );

              return next;
            });
            setLoadingDetails(false);

            return fullResources;
          }

          console.log(
            "[useResourceSearch] Phase 2 API error, code:",
            fullRsp.code,
            "message:",
            fullRsp.message,
          );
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
    [],
  );

  const reloadResources = useCallback(
    async (keys: ResourceSelectionKey[], options?: { forceRefresh?: boolean }) => {
      const ids = keys.filter((key): key is number => typeof key === "number");
      if (ids.length === 0) {
        return;
      }
      const rsp = await BApi.resource.getResourcesByKeys({
        ids,
        additionalItems: ResourceAdditionalItem.All,
      });

      if (!rsp.code && rsp.data) {
        const updatedResources = rsp.data as Resource[];
        // After a cache refresh paths can be unchanged while the underlying files were
        // regenerated/rediscovered. Stamp a token so cover URLs bust the browser cache
        // and playable-item resolution re-resolves instead of reusing stale state.
        const reloadToken = options?.forceRefresh ? Date.now() : undefined;
        const updatedMap = new Map(
          updatedResources.map((r) => [
            r.id,
            reloadToken !== undefined ? { ...r, reloadToken } : r,
          ]),
        );

        setResources((prev) => prev.map((r) => updatedMap.get(r.id) ?? r));
      }
    },
    [],
  );

  // Drop resources from the list immediately after they are deleted. reloadResources
  // can't do this: getResourcesByKeys returns nothing for deleted ids, and its
  // `updatedMap.get(r.id) ?? r` fallback would keep the stale row in the list.
  const removeResources = useCallback((ids: ResourceSelectionKey[]) => {
    if (ids.length === 0) {
      return;
    }
    const idSet = new Set(ids);

    setResources((prev) => prev.filter((r) => !idSet.has(r.id)));
  }, []);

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
 *
 * @example
 * const [resources, setResources] = useState<Resource[]>([]);
 * progressiveSearch(
 *   { page: 1, pageSize: 20 },
 *   setResources,
 *   (r) => r.filter(res => res.playedAt)
 * );
 */
export const progressiveSearch = async (
  searchParams: SearchForm,
  setState: React.Dispatch<React.SetStateAction<Resource[]>>,
  filter?: (resources: Resource[]) => Resource[],
): Promise<Resource[]> => {
  // Step 1: Quick search with Cache for fast initial response
  const quickRes = await BApi.resource.searchResources(searchParams, {
    additionalItems: ResourceAdditionalItem.Cover,
  });
  let basicResources = (quickRes.data ?? []) as Resource[];

  // Apply filter if provided
  if (filter) {
    basicResources = filter(basicResources);
  }

  // Set basic resources immediately for quick display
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

    setState(fullResources);

    return fullResources;
  }

  return basicResources;
};

export default useResourceSearch;
