import { useCallback, useEffect, useRef, useState } from "react";
import type { Resource } from "@/core/models/Resource";
import type { SearchForm } from "@/pages/resource/models";
import { ResourceAdditionalItem } from "@/sdk/constants";
import { createResourceApi, subscribeResourceOwnerChanges } from "./resourceApi";
import BApi from "@/sdk/BApi";
import { useResourceOwner } from "./resourceContext";
import { useResourceSources } from "./resourceSourcesContext";
import { ManagedResourcePager } from "./resourceSearch";
import { resourceSelectionKey, type ResourceSelectionKey } from "./resourceIdentity";
import type { ManagementSource } from "./api";
import type { SearchOptions } from "@/hooks/useResourceSearch";
import { compileResourceQuery, resolveQuerySources } from "./resourceQuery";
import { sourceSearchRevision } from "./metadata";
import {
  getResourceEntity,
  getResourceLikeRevision,
  useResourceEntitiesStore,
  useRetainResourceKeys,
} from "@/stores/resourceEntities";

const metadata = (ResourceAdditionalItem.Cover |
  ResourceAdditionalItem.Properties |
  ResourceAdditionalItem.Alias |
  ResourceAdditionalItem.DisplayName |
  ResourceAdditionalItem.MediaLibraryName |
  ResourceAdditionalItem.HasChildren |
  ResourceAdditionalItem.CollectionName) as ResourceAdditionalItem;

export type ManagedResourceSearchHookOptions = {
  entitiesMode?: "full" | "keys-only";
};

export function useManagedResourceSearch(hookOptions?: ManagedResourceSearchHookOptions) {
  const keysOnly = hookOptions?.entitiesMode === "keys-only";
  const context = useResourceSources();
  const owner = useResourceOwner();
  const enabled = !!owner || !!context?.sources.some((source) => !source.isLocal);
  const [resources, setResourcesState] = useState<Resource[]>([]);
  const [resourceKeys, setResourceKeys] = useState<ResourceSelectionKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<{
    listSessionId?: string;
    pageIndex: number;
    pageSize: number;
    totalCount: number;
  }>();
  const [sourceErrors, setSourceErrors] = useState<{ source: ManagementSource; error: Error }[]>(
    [],
  );
  const current = useRef(resources);
  current.current = resources;
  const currentKeys = useRef(resourceKeys);
  currentKeys.current = resourceKeys;

  useRetainResourceKeys(resourceKeys);

  const setResources: React.Dispatch<React.SetStateAction<Resource[]>> = useCallback(
    (action) => {
      setResourcesState((previous) => {
        const next = typeof action === "function" ? action(previous) : action;

        if (next.length > 0) {
          useResourceEntitiesStore.getState().upsertMany(next, { mode: "full" });
        }
        setResourceKeys(next.map(resourceSelectionKey));

        return next;
      });
    },
    [],
  );

  const active = useRef<{
    signature: string;
    pager: ManagedResourcePager;
    controller: AbortController;
    page: number;
  }>();
  const selectionRequest = useRef<AbortController>();
  const cancelResourceSelection = useCallback(() => selectionRequest.current?.abort(), []);
  const revision = useRef(0);
  const refreshRevisions = useRef(new Map<ResourceSelectionKey, number>());
  const nextRefreshRevision = useRef(0);
  const saveQueue = useRef(Promise.resolve());
  useEffect(
    () => () => {
      revision.current++;
      active.current?.controller.abort();
    },
    [],
  );

  const createPager = useCallback(
    (
      sources: ManagementSource[],
      form: SearchForm,
      controller: AbortController,
      additionalItems = metadata,
    ) =>
      new ManagedResourcePager(
        sources,
        form,
        async (source, page, signal) => {
          const compiled = compileResourceQuery(page, source);
          if (!compiled) return { data: [], totalCount: 0 };
          const result = await createResourceApi(source).resource.searchResources(
            compiled,
            { additionalItems, saveSearch: false },
            { signal },
          );
          if (result.code) throw new Error(result.message || String(result.code));
          return { data: (result.data ?? []) as Resource[], totalCount: result.totalCount ?? 0 };
        },
        controller.signal,
      ),
    [],
  );

  const search = useCallback(
    async (form: SearchForm, options?: SearchOptions) => {
      if ((options?.mode ?? "replace") === "replace") cancelResourceSelection();
      form = owner ? { ...form, owner } : form;
      const sources = resolveQuerySources(form, context?.sources ?? [], owner);
      const signature = JSON.stringify([
        sources.map(sourceSearchRevision),
        { ...form, page: undefined },
      ]);
      const mode = options?.mode ?? "replace";
      if (
        !active.current ||
        signature !== active.current.signature ||
        (mode === "replace" && active.current.page === form.page)
      ) {
        active.current?.controller.abort();
        const controller = new AbortController();
        active.current = {
          signature,
          controller,
          pager: createPager(sources, form, controller),
          page: form.page,
        };
      }
      active.current.page = form.page;
      const request = active.current;
      const attempt = ++revision.current;
      refreshRevisions.current.clear();
      setLoading(true);
      let reported = false;
      try {
        const result = await request.pager.page(form.page || 1);
        if (attempt !== revision.current || request.controller.signal.aborted) return [];
        reported = true;
        options?.onResult?.(result.totalCount, request.pager.failures.size ? "failed" : "success");
        const items = options?.filter ? options.filter(result.data) : result.data;

        useResourceEntitiesStore.getState().upsertMany(items, { mode: "full" });
        const itemKeys = items.map(resourceSelectionKey);
        const existingKeys = mode === "replace" ? undefined : new Set(currentKeys.current);
        const uniqueItemKeys = existingKeys
          ? itemKeys.filter((key) => !existingKeys.has(key))
          : itemKeys;

        setResourceKeys((previous) => {
          if (mode === "replace") return itemKeys;
          const seen = new Set(previous);
          const fresh = itemKeys.filter((key) => !seen.has(key));

          return mode === "append" ? [...previous, ...fresh] : [...fresh, ...previous];
        });
        if (!keysOnly) {
          setResourcesState((previous) => {
            if (mode === "replace") return items;
            const seen = new Set(previous.map(resourceSelectionKey));
            const fresh = items.filter((item) => !seen.has(resourceSelectionKey(item)));

            return mode === "append" ? [...previous, ...fresh] : [...fresh, ...previous];
          });
        }
        const appliedPageIndex = form.page || 1;

        options?.onPageApplied?.({
          mode,
          pageIndex: appliedPageIndex,
          pageSize: form.pageSize,
          totalCount: result.totalCount,
          keys: uniqueItemKeys,
          addedCount: uniqueItemKeys.length,
        });
        setResponse({
          listSessionId: form.listSessionId,
          pageIndex: appliedPageIndex,
          pageSize: form.pageSize,
          totalCount: result.totalCount,
        });
        setSourceErrors(
          sources.flatMap((source) => {
            const error = request.pager.failures.get(source.serverId);
            return error ? [{ source, error }] : [];
          }),
        );
        if (options?.saveSearch) {
          // Serialize tab saves so an earlier, slower request cannot replace the latest criteria.
          saveQueue.current = saveQueue.current
            .catch(() => {})
            .then(async () => {
              const saved = await BApi.resource.putSavedSearchCriteria(form, {
                id: options.searchId,
              });
              if (saved.code) throw new Error(saved.message || String(saved.code));
            });
          await saveQueue.current;
        }
        return items;
      } catch (error) {
        if (request.controller.signal.aborted || attempt !== revision.current) return [];
        if (!reported) options?.onResult?.(0, "failed");
        throw error;
      } finally {
        if (attempt === revision.current) setLoading(false);
      }
    },
    [context?.sources, owner, createPager, cancelResourceSelection, keysOnly],
  );

  useEffect(() => () => selectionRequest.current?.abort(), []);
  const searchAllResourceKeys = useCallback(
    async (form: SearchForm): Promise<ResourceSelectionKey[]> => {
      form = owner ? { ...form, owner } : form;
      selectionRequest.current?.abort();
      const controller = new AbortController();
      selectionRequest.current = controller;
      const sources = resolveQuerySources(form, context?.sources ?? [], owner);
      const pager = createPager(sources, { ...form, pageSize: 100 }, controller, 0);
      const keys = new Set<ResourceSelectionKey>();
      for (let page = 1; ; page++) {
        const result = await pager.page(page);
        if (pager.failures.size)
          throw new Error([...pager.failures.values()].map((error) => error.message).join("; "));
        result.data.forEach((resource) => keys.add(resourceSelectionKey(resource)));
        if (!result.data.length || page * 100 >= result.totalCount) break;
      }
      return [...keys];
    },
    [context?.sources, owner, createPager],
  );

  const reloadResources = useCallback(
    async (keys: ResourceSelectionKey[], options?: { forceRefresh?: boolean }) => {
      const selected = new Set(keys);
      const groups = new Map<string, { source: ManagementSource; ids: number[] }>();
      const displayed = keysOnly
        ? currentKeys.current
            .map(getResourceEntity)
            .filter((resource): resource is Resource => Boolean(resource))
        : current.current;

      for (const resource of displayed) {
        const matches =
          selected.has(resourceSelectionKey(resource)) ||
          (owner && selected.has(resource.id)) ||
          (!owner && resource.owner?.isLocal && selected.has(resource.id));
        if (!matches || !resource.owner) continue;
        const key = JSON.stringify([resource.owner.serverId, resource.owner.libraryEpoch]);
        if (!groups.has(key)) groups.set(key, { source: resource.owner, ids: [] });
        groups.get(key)!.ids.push(resource.id);
      }
      const queryRevision = revision.current;
      const refreshRevision = ++nextRefreshRevision.current;
      for (const { source, ids } of groups.values())
        for (const id of ids)
          refreshRevisions.current.set(
            resourceSelectionKey({ id, owner: source }),
            refreshRevision,
          );
      for (const { source, ids } of groups.values()) {
        for (let start = 0; start < ids.length; start += 100) {
          const chunkIds = ids.slice(start, start + 100);
          const baselineLikeRevisions = new Map<ResourceSelectionKey, number>(
            chunkIds.map((id) => {
              const key = resourceSelectionKey({ id, owner: source });

              return [key, getResourceLikeRevision(key)];
            }),
          );
          const result = await createResourceApi(source).resource.getResourcesByKeys({
            ids: chunkIds,
            additionalItems: metadata,
          });
          if (result.code) throw new Error(result.message || String(result.code));
          if (queryRevision !== revision.current) return;
          const checked = new Set(
            chunkIds
              .map((id) => resourceSelectionKey({ id, owner: source }))
              .filter((key) => refreshRevisions.current.get(key) === refreshRevision),
          );
          const updates = new Map<ResourceSelectionKey, Resource>();
          for (const resource of result.data ?? []) {
            const updated = {
              ...resource,
              owner: source,
              ...(options?.forceRefresh ? { reloadToken: Date.now() } : {}),
            } as Resource;
            const updatedKey = resourceSelectionKey(updated);

            if (checked.has(updatedKey)) updates.set(updatedKey, updated);
          }

          if (updates.size > 0) {
            useResourceEntitiesStore.getState().upsertMany([...updates.values()], {
              mode: "full",
              bustMedia: options?.forceRefresh,
              baselineLikeRevisions,
            });
          }

          const pruned: ResourceSelectionKey[] = [];

          for (const key of checked) {
            if (!updates.has(key)) pruned.push(key);
          }

          if (pruned.length > 0) {
            const prunedSet = new Set(pruned);

            setResourceKeys((previous) => {
              const next = previous.filter((key) => !prunedSet.has(key));

              return next.length === previous.length ? previous : next;
            });
            useResourceEntitiesStore.getState().removeMany(pruned);
          }

          if (!keysOnly) {
            setResourcesState((previous) =>
              previous
                .filter(
                  (resource) =>
                    !checked.has(resourceSelectionKey(resource)) ||
                    updates.has(resourceSelectionKey(resource)),
                )
                .map((resource) => updates.get(resourceSelectionKey(resource)) ?? resource),
            );
          }
        }
      }
    },
    [owner, keysOnly],
  );

  const removeResources = useCallback(
    (keys: ResourceSelectionKey[]) => {
      const selected = new Set(keys);
      const removedStoreKeys: ResourceSelectionKey[] = [];
      const matchesKey = (key: ResourceSelectionKey) => {
        if (selected.has(key)) return true;
        const entity = getResourceEntity(key);

        if (!entity) return false;

        return (
          (!!owner && selected.has(entity.id)) ||
          (!owner && !!entity.owner?.isLocal && selected.has(entity.id))
        );
      };

      setResourceKeys((previous) => {
        const next = previous.filter((key) => {
          const drop = matchesKey(key);

          if (drop) removedStoreKeys.push(key);

          return !drop;
        });

        return next.length === previous.length ? previous : next;
      });
      if (!keysOnly) {
        setResourcesState((previous) =>
          previous.filter(
            (resource) =>
              !selected.has(resourceSelectionKey(resource)) &&
              !(owner && selected.has(resource.id)) &&
              !(!owner && resource.owner?.isLocal && selected.has(resource.id)),
          ),
        );
      }
      if (removedStoreKeys.length > 0) {
        useResourceEntitiesStore.getState().removeMany(removedStoreKeys);
      }
    },
    [owner, keysOnly],
  );

  useEffect(() => {
    const unsubscribers = (owner ? [owner] : (context?.sources ?? []))
      .filter((source) => !source.isLocal)
      .map((source) =>
        subscribeResourceOwnerChanges(source, (ids, detail) => {
          // Interaction writes (likes) patch the normalized store directly without
          // aborting the pager or triggering a cover/playable reload.
          if (detail?.scope === "interaction") {
            if (detail.patch && ids?.length) {
              const patchEntries = ids.map((id) => ({
                key: resourceSelectionKey({ id, owner: source }),
                patch: detail.patch!,
              }));

              useResourceEntitiesStore.getState().patchMany(patchEntries);
              if (!keysOnly) {
                const patchMap = new Map(patchEntries.map((entry) => [entry.key, entry.patch]));

                setResourcesState((previous) =>
                  previous.map((resource) => {
                    const patch = patchMap.get(resourceSelectionKey(resource));

                    return patch ? { ...resource, ...patch } : resource;
                  }),
                );
              }
            }

            return;
          }

          active.current?.controller.abort();
          active.current = undefined;
          const displayed = keysOnly
            ? currentKeys.current
                .map(getResourceEntity)
                .filter((resource): resource is Resource => Boolean(resource))
            : current.current;
          const keys = displayed
            .filter(
              (resource) =>
                resource.owner?.serverId === source.serverId &&
                resource.owner.libraryEpoch === source.libraryEpoch &&
                (!ids?.length || ids.includes(resource.id)),
            )
            .map(resourceSelectionKey);
          if (keys.length) {
            void reloadResources(keys, {
              forceRefresh: detail?.scope === "mediaCache",
            }).catch(() => {});
          }
        }),
      );
    return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
  }, [context?.sources, owner, reloadResources, keysOnly]);

  return {
    enabled,
    resources,
    resourceKeys,
    setResources,
    loading,
    loadingDetails: false,
    response,
    search,
    reloadResources,
    removeResources,
    sourceErrors,
    searchAllResourceKeys,
    cancelResourceSelection,
  };
}
