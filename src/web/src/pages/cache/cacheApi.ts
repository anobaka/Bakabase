import type {
  BakabaseAbstractionsModelsViewCacheOverviewViewModel as RawCacheOverview,
  BakabaseAbstractionsModelsViewTemporaryCacheClearResultViewModel as TempClearResult,
} from "@/sdk/Api";
import type { ManagementSource } from "@/features/management/api";

import { ownerClient } from "@/features/management/api";
import { extractFederationErrorCode } from "@/core/federationErrors";
import BApi from "@/sdk/BApi";
import { ResourceCacheType } from "@/sdk/constants";

export type MediaLibraryCacheOverview = {
  mediaLibraryId: number;
  mediaLibraryName: string;
  resourceCacheCountMap: Record<string, number>;
  resourceCount: number;
};

export type UnassociatedCacheOverview = {
  resourceCacheCountMap: Record<string, number>;
  resourceCount: number;
};

export type AiCacheSummary = {
  enabled: boolean;
  totalCount: number;
  expiredCount: number;
};

export type StorageSummary = {
  coverBytes: number;
  coverFileCount: number;
  temporaryBytes: number;
  temporaryFileCount: number;
  enhancerBytes: number;
  browserBytes: number;
  federationBytes: number;
  totalAppDataBytes: number;
  scannedAt?: string;
  fromCache: boolean;
  partial: boolean;
};

export type NormalizedCacheOverview = {
  mediaLibraryCaches: MediaLibraryCacheOverview[];
  unassociatedCaches?: UnassociatedCacheOverview;
  totalResourceCount: number;
  coverCachedCount: number;
  playableCachedCount: number;
  disableCoverCache: boolean;
  disablePlayableFileCache: boolean;
  aiCache?: AiCacheSummary;
  storage?: StorageSummary;
};

export function cacheCountOf(map: Record<string, number> | undefined, type: ResourceCacheType): number {
  if (!map) return 0;

  return map[String(type)] ?? map[type as unknown as string] ?? 0;
}

export function normalizeCacheOverview(raw?: RawCacheOverview | null): NormalizedCacheOverview {
  const mediaLibraryCaches: MediaLibraryCacheOverview[] = (raw?.mediaLibraryCaches ?? []).map(
    (item) => ({
      mediaLibraryId: item.mediaLibraryId ?? 0,
      mediaLibraryName: item.mediaLibraryName ?? "",
      resourceCacheCountMap: (item.resourceCacheCountMap as Record<string, number>) ?? {},
      resourceCount: item.resourceCount ?? 0,
    }),
  );

  const unassociatedCaches: UnassociatedCacheOverview | undefined =
    raw?.unassociatedCaches && (raw.unassociatedCaches.resourceCount ?? 0) > 0
      ? {
          resourceCacheCountMap:
            (raw.unassociatedCaches.resourceCacheCountMap as Record<string, number>) ?? {},
          resourceCount: raw.unassociatedCaches.resourceCount ?? 0,
        }
      : undefined;

  const hasTotalMap =
    raw?.totalResourceCacheCountMap && Object.keys(raw.totalResourceCacheCountMap).length > 0;

  // Backward-compatible fallback for older paired servers that haven't shipped totalResourceCount yet.
  const fallbackTotal =
    mediaLibraryCaches.reduce((sum, item) => sum + item.resourceCount, 0) +
    (unassociatedCaches?.resourceCount ?? 0);
  const fallbackCovers =
    mediaLibraryCaches.reduce(
      (sum, item) => sum + cacheCountOf(item.resourceCacheCountMap, ResourceCacheType.Covers),
      0,
    ) + cacheCountOf(unassociatedCaches?.resourceCacheCountMap, ResourceCacheType.Covers);
  const fallbackPlayable =
    mediaLibraryCaches.reduce(
      (sum, item) =>
        sum + cacheCountOf(item.resourceCacheCountMap, ResourceCacheType.PlayableFiles),
      0,
    ) + cacheCountOf(unassociatedCaches?.resourceCacheCountMap, ResourceCacheType.PlayableFiles);

  const totalResourceCount =
    typeof raw?.totalResourceCount === "number" && (raw.totalResourceCount > 0 || fallbackTotal === 0)
      ? raw.totalResourceCount
      : fallbackTotal;

  const coverCachedCount = hasTotalMap
    ? cacheCountOf(raw?.totalResourceCacheCountMap as Record<string, number>, ResourceCacheType.Covers)
    : fallbackCovers;

  const playableCachedCount = hasTotalMap
    ? cacheCountOf(
        raw?.totalResourceCacheCountMap as Record<string, number>,
        ResourceCacheType.PlayableFiles,
      )
    : fallbackPlayable;

  return {
    mediaLibraryCaches,
    unassociatedCaches,
    totalResourceCount,
    coverCachedCount,
    playableCachedCount,
    disableCoverCache: Boolean(raw?.disableCoverCache),
    disablePlayableFileCache: Boolean(raw?.disablePlayableFileCache),
    aiCache: raw?.aiCache
      ? {
          enabled: Boolean(raw.aiCache.enabled),
          totalCount: raw.aiCache.totalCount ?? 0,
          expiredCount: raw.aiCache.expiredCount ?? 0,
        }
      : undefined,
    storage: raw?.storage
      ? {
          coverBytes: raw.storage.coverBytes ?? 0,
          coverFileCount: raw.storage.coverFileCount ?? 0,
          temporaryBytes: raw.storage.temporaryBytes ?? 0,
          temporaryFileCount: raw.storage.temporaryFileCount ?? 0,
          enhancerBytes: raw.storage.enhancerBytes ?? 0,
          browserBytes: raw.storage.browserBytes ?? 0,
          federationBytes: raw.storage.federationBytes ?? 0,
          totalAppDataBytes: raw.storage.totalAppDataBytes ?? 0,
          scannedAt: raw.storage.scannedAt,
          fromCache: Boolean(raw.storage.fromCache),
          partial: Boolean(raw.storage.partial),
        }
      : undefined,
  };
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let idx = 0;
  let value = bytes;

  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }

  return `${value.toFixed(value >= 100 || idx === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[idx]}`;
}

export function isUpdateRequiredError(error: unknown): boolean {
  return extractFederationErrorCode(error) === "ManagementUpdateRequired";
}

export async function fetchDeviceCacheOverview(
  source: ManagementSource | undefined,
  forceStorageRefresh = false,
  signal?: AbortSignal,
): Promise<NormalizedCacheOverview> {
  if (!source || source.isLocal) {
    const response = await BApi.cache.getCacheOverview(
      { forceStorageRefresh },
      { signal, showErrorToast: false },
    );

    if (response.code) throw new Error(response.message || String(response.code));

    return normalizeCacheOverview(response.data);
  }

  const { data } = await ownerClient(source)<RawCacheOverview>(
    "getCacheOverview",
    { query: { forceStorageRefresh: [String(forceStorageRefresh)] } },
    signal,
  );

  return normalizeCacheOverview(data);
}

export async function clearMediaLibraryCache(
  source: ManagementSource | undefined,
  mediaLibraryId: number,
  type: ResourceCacheType,
) {
  if (!source || source.isLocal) {
    const response = await BApi.cache.deleteResourceCacheByMediaLibraryIdAndCacheType(
      mediaLibraryId,
      type,
      { showErrorToast: false },
    );

    if (response.code) throw new Error(response.message || String(response.code));

    return;
  }

  await ownerClient(source)("deleteResourceCacheByMediaLibrary", {
    id: mediaLibraryId,
    query: { type: [String(type)] },
  });
}

export async function clearUnassociatedCache(
  source: ManagementSource | undefined,
  type: ResourceCacheType,
) {
  if (!source || source.isLocal) {
    const response = await BApi.cache.deleteUnassociatedResourceCacheByCacheType(type, {
      showErrorToast: false,
    });

    if (response.code) throw new Error(response.message || String(response.code));

    return;
  }

  await ownerClient(source)("deleteUnassociatedResourceCache", {
    query: { type: [String(type)] },
  });
}

export async function clearAllResourceCache(
  source: ManagementSource | undefined,
  type: ResourceCacheType,
) {
  if (!source || source.isLocal) {
    const response = await BApi.cache.deleteAllResourceCacheByCacheType(type, {
      showErrorToast: false,
    });

    if (response.code) throw new Error(response.message || String(response.code));

    return;
  }

  await ownerClient(source)("deleteAllResourceCache", {
    query: { type: [String(type)] },
  });
}

export async function rebuildDeviceCache(source: ManagementSource | undefined) {
  if (!source || source.isLocal) {
    const response = await BApi.cache.rebuildResourceCache({ showErrorToast: false });

    if (response.code) throw new Error(response.message || String(response.code));

    return;
  }

  await ownerClient(source)("rebuildResourceCache");
}

export async function clearDeviceTemporaryCache(
  source: ManagementSource | undefined,
): Promise<TempClearResult | undefined> {
  if (!source || source.isLocal) {
    const response = await BApi.cache.clearTemporaryCache({ showErrorToast: false });

    if (response.code) throw new Error(response.message || String(response.code));

    return response.data;
  }

  const { data } = await ownerClient(source)<TempClearResult>("clearTemporaryCache");

  return data;
}

export async function clearDeviceExpiredAiCache(source: ManagementSource | undefined) {
  if (!source || source.isLocal) {
    const response = await BApi.cache.clearExpiredAiCache({ showErrorToast: false });

    if (response.code) throw new Error(response.message || String(response.code));

    return;
  }

  await ownerClient(source)("clearExpiredAiCache");
}
