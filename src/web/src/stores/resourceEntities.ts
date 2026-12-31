import type { Resource } from "@/core/models/Resource";
import type { ManagementSource } from "@/features/management/api";
import type { ResourceSelectionKey } from "@/features/management/resourceIdentity";
import type { ResourceChangeSignal } from "@/services/ResourceChangedChannel";

import { useEffect, useRef } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import BApi from "@/sdk/BApi";
import { resourceSelectionKey, sameResourceOwner } from "@/features/management/resourceIdentity";
import { createResourceApi } from "@/features/management/resourceApi";
import { ResourceAdditionalItem, ResourceDataType } from "@/sdk/constants";
import { resourceChangedChannel } from "@/services/ResourceChangedChannel";
import { structuralShare } from "@/utils/structuralShare";

export type UpsertResourceOptions = {
  /**
   * - `"partial"`: Phase 1 / lightweight read (e.g. `additionalItems: Cover`) — preserves
   *   already-loaded full detail fields when omitted by the incoming payload.
   * - `"full"`: Authoritative full read (Phase 2 / `getResourcesByKeys(All)` / DetailModal) —
   *   replaces fields while structurally sharing unchanged arrays/objects and preserving
   *   monotonic `seenInList` and newer local `likeCount` interactions.
   */
  mode?: "partial" | "full";
  /** Bump `mediaTokens` for affected keys so cover thumbnails & playable discovery re-resolve. */
  bustMedia?: boolean;
  /**
   * Snapshot of per-key `likeRevisions` taken before starting an async read. If a key's
   * `likeRevision` advanced while the read was in flight, keep the store's newer `likeCount`.
   */
  baselineLikeRevisions?: ReadonlyMap<ResourceSelectionKey, number>;
};

export interface ResourceEntitiesState {
  entities: Record<ResourceSelectionKey, Resource>;
  /** Monotonic per-entity write version, used by prop-backed views to detect newer store edits. */
  versions: Record<ResourceSelectionKey, number>;
  /** Monotonic per-entity media cache token. ONLY bumped when cover/playable caches change. */
  mediaTokens: Record<ResourceSelectionKey, number>;
  /** Monotonic per-entity likeCount revision to guard async reads against overwriting newer clicks. */
  likeRevisions: Record<ResourceSelectionKey, number>;

  upsertMany: (resources: readonly Resource[], options?: UpsertResourceOptions) => void;
  patchOne: (key: ResourceSelectionKey, patch: Partial<Resource>) => void;
  patchMany: (
    entries: ReadonlyArray<{ key: ResourceSelectionKey; patch: Partial<Resource> }>,
  ) => void;
  bumpMediaToken: (keys: readonly ResourceSelectionKey[]) => void;
  removeMany: (keys: readonly ResourceSelectionKey[]) => void;
  retainKeys: (keys: readonly ResourceSelectionKey[]) => void;
  releaseKeys: (keys: readonly ResourceSelectionKey[]) => void;
  reset: () => void;
}

const MAX_UNRETAINED_ENTITIES = 2000;

/**
 * Reference counts for keys currently displayed by mounted views (tabs, modals, drawers)
 * plus LRU touch timestamps for unretained eviction. Kept out of Zustand state so
 * mount/unmount bookkeeping never triggers subscriber notifications.
 */
const retainedCounts = new Map<ResourceSelectionKey, number>();
const touchTicks = new Map<ResourceSelectionKey, number>();
let nextTouchTick = 0;

function touchKey(key: ResourceSelectionKey) {
  touchTicks.set(key, ++nextTouchTick);
}

const PARTIAL_PRESERVED_FIELDS: ReadonlyArray<keyof Resource> = [
  "properties",
  "playableItems",
  "scopePreferences",
  "collections",
  "mediaLibraries",
  "mediaLibraryName",
  "mediaLibraryColor",
  "sourceLinks",
  "parent",
  "healthScore",
  "preferenceScore",
  "preferenceTier",
  "preferenceDismissed",
  "preferenceInnerDivergence",
  "hasChildren",
];

function mergeResource(
  prev: Resource | undefined,
  incoming: Resource,
  mode: "partial" | "full",
  preserveLikeCount: boolean,
): Resource {
  // Strip transient client reloadToken from entity body; media invalidation lives in mediaTokens.
  const { reloadToken: _ignoredReloadToken, ...cleanIncoming } = incoming;

  if (!prev) {
    return cleanIncoming as Resource;
  }

  const candidate: Record<string, any> = { ...cleanIncoming };

  if (mode === "partial") {
    for (const field of PARTIAL_PRESERVED_FIELDS) {
      if (candidate[field] === undefined && prev[field] !== undefined) {
        candidate[field] = prev[field];
      }
    }
    if (!candidate.displayName && prev.displayName) {
      candidate.displayName = prev.displayName;
    }
  }

  if (candidate.owner === undefined && prev.owner !== undefined) {
    candidate.owner = prev.owner;
  }

  // `seenInList` is monotonic within a session; an in-flight read must never flip it back to false.
  if (prev.seenInList) {
    candidate.seenInList = true;
  }

  if (preserveLikeCount && prev.likeCount !== undefined) {
    candidate.likeCount = prev.likeCount;
  }

  return structuralShare(prev, candidate as Resource);
}

function evictOverflowIfNeeded(
  entities: Record<ResourceSelectionKey, Resource>,
  versions: Record<ResourceSelectionKey, number>,
  mediaTokens: Record<ResourceSelectionKey, number>,
  likeRevisions: Record<ResourceSelectionKey, number>,
) {
  const keys = Object.keys(entities);

  if (keys.length <= MAX_UNRETAINED_ENTITIES) return;

  const evictable: Array<{ key: ResourceSelectionKey; tick: number }> = [];

  for (const rawKey of keys) {
    const key: ResourceSelectionKey = /^\d+$/.test(rawKey) ? Number(rawKey) : rawKey;

    if ((retainedCounts.get(key) ?? 0) === 0) {
      evictable.push({ key, tick: touchTicks.get(key) ?? 0 });
    }
  }

  const excess = keys.length - MAX_UNRETAINED_ENTITIES;

  if (evictable.length === 0 || excess <= 0) return;

  evictable.sort((a, b) => a.tick - b.tick);
  const toDrop = Math.min(excess, evictable.length);

  for (let i = 0; i < toDrop; i++) {
    const key = evictable[i].key;

    delete entities[key];
    delete versions[key];
    delete mediaTokens[key];
    delete likeRevisions[key];
    touchTicks.delete(key);
  }
}

export const useResourceEntitiesStore = create<ResourceEntitiesState>((set) => ({
  entities: {},
  versions: {},
  mediaTokens: {},
  likeRevisions: {},

  upsertMany: (resources, options) => {
    if (!resources.length) return;
    const mode = options?.mode ?? "full";
    const bustMedia = !!options?.bustMedia;
    const baselineLikeRevisions = options?.baselineLikeRevisions;

    set((state) => {
      let entitiesChanged = false;
      let mediaChanged = false;
      let nextEntities: Record<ResourceSelectionKey, Resource> | undefined;
      let nextVersions: Record<ResourceSelectionKey, number> | undefined;
      let nextMediaTokens: Record<ResourceSelectionKey, number> | undefined;

      for (const incoming of resources) {
        const key = resourceSelectionKey(incoming);

        touchKey(key);
        const prev = (nextEntities ?? state.entities)[key];
        const baselineLikeRev = baselineLikeRevisions?.get(key);
        const currentLikeRev = state.likeRevisions[key] ?? 0;
        const preserveLikeCount =
          baselineLikeRev !== undefined && currentLikeRev !== baselineLikeRev;

        const merged = mergeResource(prev, incoming, mode, preserveLikeCount);

        if (merged !== prev) {
          if (!nextEntities) nextEntities = { ...state.entities };
          if (!nextVersions) nextVersions = { ...state.versions };
          nextEntities[key] = merged;
          nextVersions[key] = (nextVersions[key] ?? 0) + 1;
          entitiesChanged = true;
        }

        if (bustMedia || incoming.reloadToken !== undefined) {
          if (!nextMediaTokens) nextMediaTokens = { ...state.mediaTokens };
          nextMediaTokens[key] = (nextMediaTokens[key] ?? 0) + 1;
          mediaChanged = true;
        }
      }

      if (!entitiesChanged && !mediaChanged) {
        return state;
      }

      const finalEntities = nextEntities ?? state.entities;
      const finalVersions = nextVersions ?? state.versions;
      const finalMediaTokens = nextMediaTokens ?? state.mediaTokens;
      const finalLikeRevisions = { ...state.likeRevisions };

      if (nextEntities) {
        evictOverflowIfNeeded(finalEntities, finalVersions, finalMediaTokens, finalLikeRevisions);
      }

      return {
        entities: finalEntities,
        versions: finalVersions,
        mediaTokens: finalMediaTokens,
        likeRevisions: nextEntities ? finalLikeRevisions : state.likeRevisions,
      };
    });
  },

  patchOne: (key, patch) => {
    useResourceEntitiesStore.getState().patchMany([{ key, patch }]);
  },

  patchMany: (entries) => {
    if (!entries.length) return;

    set((state) => {
      let changed = false;
      let nextEntities: Record<ResourceSelectionKey, Resource> | undefined;
      let nextVersions: Record<ResourceSelectionKey, number> | undefined;
      let nextLikeRevisions: Record<ResourceSelectionKey, number> | undefined;

      for (const { key, patch } of entries) {
        const prev = (nextEntities ?? state.entities)[key];

        if (!prev) continue;
        touchKey(key);

        const candidate = { ...prev, ...patch };

        if (prev.seenInList) candidate.seenInList = true;

        const merged = structuralShare(prev, candidate);

        if (merged !== prev) {
          if (!nextEntities) nextEntities = { ...state.entities };
          if (!nextVersions) nextVersions = { ...state.versions };
          nextEntities[key] = merged;
          nextVersions[key] = (nextVersions[key] ?? 0) + 1;
          if (patch.likeCount !== undefined && patch.likeCount !== prev.likeCount) {
            if (!nextLikeRevisions) nextLikeRevisions = { ...state.likeRevisions };
            nextLikeRevisions[key] = (nextLikeRevisions[key] ?? 0) + 1;
          }
          changed = true;
        }
      }

      if (!changed) return state;

      return {
        entities: nextEntities ?? state.entities,
        versions: nextVersions ?? state.versions,
        likeRevisions: nextLikeRevisions ?? state.likeRevisions,
      };
    });
  },

  bumpMediaToken: (keys) => {
    if (!keys.length) return;
    set((state) => {
      const nextMediaTokens = { ...state.mediaTokens };

      for (const key of keys) {
        nextMediaTokens[key] = (nextMediaTokens[key] ?? 0) + 1;
      }

      return { mediaTokens: nextMediaTokens };
    });
  },

  removeMany: (keys) => {
    if (!keys.length) return;
    set((state) => {
      let changed = false;
      let nextEntities: Record<ResourceSelectionKey, Resource> | undefined;
      let nextVersions: Record<ResourceSelectionKey, number> | undefined;
      let nextMediaTokens: Record<ResourceSelectionKey, number> | undefined;
      let nextLikeRevisions: Record<ResourceSelectionKey, number> | undefined;

      for (const key of keys) {
        if (state.entities[key] !== undefined) {
          if (!nextEntities) nextEntities = { ...state.entities };
          delete nextEntities[key];
          changed = true;
        }
        if (state.versions[key] !== undefined) {
          if (!nextVersions) nextVersions = { ...state.versions };
          delete nextVersions[key];
        }
        if (state.mediaTokens[key] !== undefined) {
          if (!nextMediaTokens) nextMediaTokens = { ...state.mediaTokens };
          delete nextMediaTokens[key];
        }
        if (state.likeRevisions[key] !== undefined) {
          if (!nextLikeRevisions) nextLikeRevisions = { ...state.likeRevisions };
          delete nextLikeRevisions[key];
        }
        touchTicks.delete(key);
      }

      if (!changed) return state;

      return {
        entities: nextEntities ?? state.entities,
        versions: nextVersions ?? state.versions,
        mediaTokens: nextMediaTokens ?? state.mediaTokens,
        likeRevisions: nextLikeRevisions ?? state.likeRevisions,
      };
    });
  },

  retainKeys: (keys) => {
    for (const key of keys) {
      retainedCounts.set(key, (retainedCounts.get(key) ?? 0) + 1);
      touchKey(key);
    }
  },

  releaseKeys: (keys) => {
    for (const key of keys) {
      const count = (retainedCounts.get(key) ?? 0) - 1;

      if (count <= 0) retainedCounts.delete(key);
      else retainedCounts.set(key, count);
    }
  },

  reset: () => {
    retainedCounts.clear();
    touchTicks.clear();
    nextTouchTick = 0;
    set({ entities: {}, versions: {}, mediaTokens: {}, likeRevisions: {} });
  },
}));

export function getResourceEntity(key: ResourceSelectionKey): Resource | undefined {
  return useResourceEntitiesStore.getState().entities[key];
}

// Most property values are resolved reactively in the browser. Display names and covers
// are derived by the owner, so refresh just those fields for rows retained by open views.
const displayRefreshes = new Map<string, symbol>();

export async function refreshScopeDisplays(owner?: ManagementSource): Promise<void> {
  const identity =
    owner && !owner.isLocal ? JSON.stringify([owner.serverId, owner.libraryEpoch]) : "local";
  const token = Symbol();

  displayRefreshes.set(identity, token);
  try {
    const keys = [...retainedCounts.keys()].filter((key) => {
      const resource = getResourceEntity(key);

      return resource && sameResourceOwner(resource.owner, owner);
    });
    const api = createResourceApi(owner);

    for (let start = 0; start < keys.length; start += 100) {
      const batch = keys.slice(start, start + 100);
      const baseline = useResourceEntitiesStore.getState().versions;
      const ids = batch.flatMap((key) => {
        const resource = getResourceEntity(key);

        return resource && retainedCounts.has(key) ? [resource.id] : [];
      });

      if (!ids.length) continue;
      const response = await api.resource.getResourcesByKeys({
        ids,
        additionalItems: (ResourceAdditionalItem.DisplayName |
          ResourceAdditionalItem.Cover) as ResourceAdditionalItem,
      });

      if (displayRefreshes.get(identity) !== token || response.code) return;
      const store = useResourceEntitiesStore.getState();

      const patches: Array<{ key: ResourceSelectionKey; patch: Partial<Resource> }> = [];
      const bustKeys: ResourceSelectionKey[] = [];

      for (const { id, displayName, covers, dataStates } of response.data ?? []) {
        const key = resourceSelectionKey({ id, owner });

        if (!retainedCounts.has(key) || store.versions[key] !== baseline[key]) continue;
        const prev = store.entities[key];
        const nextDataStates = dataStates
          ? [
              ...(prev?.dataStates?.filter((s) => s.dataType !== ResourceDataType.Cover) ?? []),
              ...dataStates.filter((s) => s.dataType === ResourceDataType.Cover),
            ]
          : prev?.dataStates;

        patches.push({ key, patch: { displayName, covers, dataStates: nextDataStates } });

        const prevCoversKey = prev?.covers?.join("\0") ?? "";
        const nextCoversKey = covers?.join("\0") ?? "";
        const prevCoverStatesKey =
          prev?.dataStates
            ?.filter((s) => s.dataType === ResourceDataType.Cover)
            .map((s) => `${s.origin}:${s.status}`)
            .join(",") ?? "";
        const nextCoverStatesKey =
          nextDataStates
            ?.filter((s) => s.dataType === ResourceDataType.Cover)
            .map((s) => `${s.origin}:${s.status}`)
            .join(",") ?? "";

        if (prevCoversKey !== nextCoversKey || prevCoverStatesKey !== nextCoverStatesKey) {
          bustKeys.push(key);
        }
      }

      store.patchMany(patches);
      if (bustKeys.length > 0) store.bumpMediaToken(bustKeys);
    }
  } catch {
    // The rule is already saved. Keep existing rows if a background read fails.
  } finally {
    if (displayRefreshes.get(identity) === token) displayRefreshes.delete(identity);
  }
}

export function getResourceLikeRevision(key: ResourceSelectionKey): number {
  return useResourceEntitiesStore.getState().likeRevisions[key] ?? 0;
}

/**
 * Retain a view's resource keys in the entity store for the lifetime of the view
 * so LRU eviction never drops active rows.
 */
export function useRetainResourceKeys(keys: readonly ResourceSelectionKey[]) {
  const prevRef = useRef<readonly ResourceSelectionKey[]>([]);

  useEffect(() => {
    const store = useResourceEntitiesStore.getState();
    const prev = prevRef.current;

    store.retainKeys(keys);
    if (prev.length > 0) {
      store.releaseKeys(prev);
    }
    prevRef.current = keys;
  }, [keys]);

  useEffect(() => {
    return () => {
      if (prevRef.current.length > 0) {
        useResourceEntitiesStore.getState().releaseKeys(prevRef.current);
        prevRef.current = [];
      }
    };
  }, []);
}

/**
 * Select a single slice of a resource entity.
 *
 * - In store-backed mode (`resourceKey` provided): subscribes directly to `entities[resourceKey]`.
 * - In prop-backed fallback mode (`resourceKey` omitted, `fallback` provided): prefers `fallback`
 *   until the store receives a write strictly newer than when `fallback` was passed, so standalone
 *   callers and unit tests always see fresh prop data AND live edits made in DetailModal / Operations.
 */
export function useResourceEntitySlice<T>(
  resourceKey: ResourceSelectionKey | undefined,
  fallback: Resource | undefined,
  selector: (resource: Resource | undefined) => T,
): T {
  const effectiveKey = resourceKey ?? (fallback ? resourceSelectionKey(fallback) : undefined);
  const lastFallbackRef = useRef<Resource | undefined>(undefined);
  const baseVersionRef = useRef<number>(0);

  if (resourceKey === undefined && lastFallbackRef.current !== fallback) {
    lastFallbackRef.current = fallback;
    baseVersionRef.current =
      effectiveKey !== undefined
        ? (useResourceEntitiesStore.getState().versions[effectiveKey] ?? 0)
        : 0;
  }

  return useResourceEntitiesStore((state) => {
    if (resourceKey !== undefined) {
      return selector(state.entities[resourceKey] ?? fallback);
    }
    if (effectiveKey !== undefined) {
      const storeVersion = state.versions[effectiveKey] ?? 0;

      if (storeVersion > baseVersionRef.current && state.entities[effectiveKey]) {
        return selector(state.entities[effectiveKey]);
      }
    }

    return selector(fallback);
  });
}

export function useResourceEntityShallowSlice<T extends Record<string, any>>(
  resourceKey: ResourceSelectionKey | undefined,
  fallback: Resource | undefined,
  selector: (resource: Resource | undefined) => T,
): T {
  const effectiveKey = resourceKey ?? (fallback ? resourceSelectionKey(fallback) : undefined);
  const lastFallbackRef = useRef<Resource | undefined>(undefined);
  const baseVersionRef = useRef<number>(0);

  if (resourceKey === undefined && lastFallbackRef.current !== fallback) {
    lastFallbackRef.current = fallback;
    baseVersionRef.current =
      effectiveKey !== undefined
        ? (useResourceEntitiesStore.getState().versions[effectiveKey] ?? 0)
        : 0;
  }

  return useResourceEntitiesStore(
    useShallow((state) => {
      if (resourceKey !== undefined) {
        return selector(state.entities[resourceKey] ?? fallback);
      }
      if (effectiveKey !== undefined) {
        const storeVersion = state.versions[effectiveKey] ?? 0;

        if (storeVersion > baseVersionRef.current && state.entities[effectiveKey]) {
          return selector(state.entities[effectiveKey]);
        }
      }

      return selector(fallback);
    }),
  );
}

/**
 * Synchronously resolve the latest resource snapshot (for event handlers like opening DetailModal
 * or right-clicking the context menu) without subscribing the caller to full-entity re-renders.
 */
export function resolveLatestResource(
  resourceKey: ResourceSelectionKey | undefined,
  fallback: Resource | undefined,
): Resource | undefined {
  const effectiveKey = resourceKey ?? (fallback ? resourceSelectionKey(fallback) : undefined);

  if (resourceKey !== undefined) {
    return useResourceEntitiesStore.getState().entities[resourceKey] ?? fallback;
  }
  if (effectiveKey !== undefined) {
    return useResourceEntitiesStore.getState().entities[effectiveKey] ?? fallback;
  }

  return fallback;
}

export function useResourceMediaToken(
  resourceKey: ResourceSelectionKey | undefined,
  fallback?: Resource,
): number {
  const effectiveKey = resourceKey ?? (fallback ? resourceSelectionKey(fallback) : undefined);

  return useResourceEntitiesStore((state) =>
    effectiveKey !== undefined ? (state.mediaTokens[effectiveKey] ?? 0) : 0,
  );
}

/**
 * Reload a single resource entity from its owner API and write it into the normalized store.
 */
export async function reloadResourceEntity(
  id: number,
  options?: {
    api?: typeof BApi;
    owner?: ManagementSource;
    bustMedia?: boolean;
    additionalItems?: ResourceAdditionalItem;
  },
): Promise<Resource | undefined> {
  const api = options?.api ?? createResourceApi(options?.owner, id);
  const key = resourceSelectionKey({ id, owner: options?.owner });
  const baseline = new Map<ResourceSelectionKey, number>([[key, getResourceLikeRevision(key)]]);
  const rsp = await api.resource.getResourcesByKeys({
    ids: [id],
    additionalItems: options?.additionalItems ?? ResourceAdditionalItem.All,
  });

  if (rsp.code) {
    throw new Error(rsp.message || String(rsp.code));
  }

  const fetched = rsp.data?.[0] as Resource | undefined;

  if (!fetched) return undefined;
  const enriched = options?.owner ? ({ ...fetched, owner: options.owner } as Resource) : fetched;

  useResourceEntitiesStore.getState().upsertMany([enriched], {
    mode: "full",
    bustMedia: options?.bustMedia,
    baselineLikeRevisions: baseline,
  });

  return getResourceEntity(key) ?? enriched;
}

/**
 * Apply a SignalR `ResourceChangeSignal` directly to the normalized entity store:
 * - `patches` update in place with ZERO HTTP round-trips.
 * - `metadataIds` refetch ONLY local resources currently in the store, WITHOUT busting media cache.
 * - `mediaCacheIds` refetch ONLY local resources currently in the store, WITH `bustMedia: true`.
 */
export async function applyLocalResourceChangeSignal(signal: ResourceChangeSignal): Promise<void> {
  const store = useResourceEntitiesStore.getState();

  if (signal.patches) {
    const patchEntries: Array<{ key: ResourceSelectionKey; patch: Partial<Resource> }> = [];

    for (const [rawId, patch] of Object.entries(signal.patches)) {
      const id = Number(rawId);

      if (store.entities[id]) {
        patchEntries.push({ key: id, patch });
      }
    }
    if (patchEntries.length > 0) {
      store.patchMany(patchEntries);
    }
  }

  const loadedMediaCacheIds = signal.mediaCacheIds.filter((id) => Boolean(store.entities[id]));
  const mediaCacheSet = new Set(loadedMediaCacheIds);
  const loadedMetadataIds = signal.metadataIds.filter(
    (id) => !mediaCacheSet.has(id) && Boolean(store.entities[id]),
  );

  const reloadBatch = async (ids: number[], bustMedia: boolean) => {
    if (ids.length === 0) return;
    const baseline = new Map<ResourceSelectionKey, number>(
      ids.map((id) => [id, getResourceLikeRevision(id)]),
    );

    try {
      const rsp = await BApi.resource.getResourcesByKeys({
        ids,
        additionalItems: ResourceAdditionalItem.All,
      });

      if (!rsp.code && rsp.data) {
        useResourceEntitiesStore.getState().upsertMany(rsp.data as Resource[], {
          mode: "full",
          bustMedia,
          baselineLikeRevisions: baseline,
        });
      }
    } catch {
      // Transient reload errors leave existing store entries intact.
    }
  };

  await Promise.all([
    reloadBatch(loadedMetadataIds, false),
    reloadBatch(loadedMediaCacheIds, true),
  ]);
}

let activeSyncConsumers = 0;
let stopDetailedSync: (() => void) | undefined;

/**
 * Ref-counted hook that attaches a single app-wide SignalR -> ResourceEntityStore sync
 * listener across all mounted resource tabs and detail modals, avoiding N duplicate
 * `getResourcesByKeys` requests when multiple tabs are mounted.
 */
export function useResourceEntitySignalRSync() {
  useEffect(() => {
    activeSyncConsumers += 1;
    if (activeSyncConsumers === 1) {
      stopDetailedSync = resourceChangedChannel.subscribeDetailed((signal) => {
        void applyLocalResourceChangeSignal(signal);
      });
    }

    return () => {
      activeSyncConsumers -= 1;
      if (activeSyncConsumers <= 0) {
        activeSyncConsumers = 0;
        stopDetailedSync?.();
        stopDetailedSync = undefined;
      }
    };
  }, []);
}
