import type { MediaPlayerEntry } from "./types";

import { getEntryMediaType } from "./media";

import envConfig from "@/config/env";
import { MediaType } from "@/sdk/constants";

export interface CachedImageMeta {
  url: string;
  naturalWidth: number;
  naturalHeight: number;
}

interface CacheEntry {
  url: string;
  status: "loading" | "ready" | "error";
  img: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  promise?: Promise<CachedImageMeta>;
}

export const resolveEntryMediaUrl = (entry: MediaPlayerEntry): string => {
  const path = entry.playPath || entry.path;

  return entry.mediaUrl ?? `${envConfig.apiEndpoint}/file/play?fullname=${encodeURIComponent(path)}`;
};

export const resolveEntryThumbnailUrl = (
  entry: MediaPlayerEntry,
  size = 144,
): string | null => {
  if (entry.thumbnailUrl !== undefined) {
    return entry.thumbnailUrl;
  }
  if (getEntryMediaType(entry) !== MediaType.Image) {
    return null;
  }
  const path = entry.playPath || entry.path;

  return `${envConfig.apiEndpoint}/tool/thumbnail?path=${encodeURIComponent(path)}&w=${size}&h=${size}`;
};

/**
 * Per-viewer decoded image LRU cache & directional prefetcher.
 * Keeps adjacent images already fetched and decoded (`img.decode()`) so
 * Left/Right arrow navigation swaps frames in 0-16ms without flashing.
 */
export class ImageDecodeCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly maxEntries: number;
  private readonly maxConcurrentPrefetch: number;
  private prefetchQueue: string[] = [];
  private activePrefetches = 0;
  private disposed = false;

  constructor(maxEntries = 24, maxConcurrentPrefetch = 2) {
    this.maxEntries = maxEntries;
    this.maxConcurrentPrefetch = maxConcurrentPrefetch;
  }

  getReady(url: string): CachedImageMeta | null {
    const existing = this.entries.get(url);

    if (!existing || existing.status !== "ready") {
      return null;
    }
    this.touch(url, existing);

    return {
      url,
      naturalWidth: existing.naturalWidth,
      naturalHeight: existing.naturalHeight,
    };
  }

  markReady(url: string, img: HTMLImageElement): CachedImageMeta {
    const naturalWidth = img.naturalWidth || 0;
    const naturalHeight = img.naturalHeight || 0;
    const entry: CacheEntry = {
      url,
      status: "ready",
      img,
      naturalWidth,
      naturalHeight,
    };

    this.entries.set(url, entry);
    this.touch(url, entry);
    this.evictIfNeeded();

    return { url, naturalWidth, naturalHeight };
  }

  invalidate(url: string): void {
    const existing = this.entries.get(url);

    if (existing) {
      this.entries.delete(url);
    }
  }

  /**
   * Prefetches and pre-decodes images adjacent to `activeIndex` in directional
   * priority order. Replaces any unstarted queue so rapid key-repeats never
   * waste bandwidth on skipped pages.
   */
  prefetchAround(
    entries: MediaPlayerEntry[],
    activeIndex: number,
    direction: 1 | -1 = 1,
  ): void {
    if (this.disposed || entries.length <= 1) {
      return;
    }

    const offsets = direction >= 0 ? [1, 2, 3, -1, -2] : [-1, -2, -3, 1, 2];
    const nextQueue: string[] = [];

    for (const offset of offsets) {
      const idx = activeIndex + offset;

      if (idx < 0 || idx >= entries.length) continue;
      const item = entries[idx];

      if (!item || getEntryMediaType(item) !== MediaType.Image) continue;
      const url = resolveEntryMediaUrl(item);
      const existing = this.entries.get(url);

      if (existing && (existing.status === "ready" || existing.status === "loading")) {
        this.touch(url, existing);
        continue;
      }
      if (!nextQueue.includes(url)) {
        nextQueue.push(url);
      }
    }

    this.prefetchQueue = nextQueue;
    this.pumpPrefetchQueue();
  }

  clear(): void {
    this.disposed = true;
    this.prefetchQueue = [];
    this.entries.clear();
  }

  private pumpPrefetchQueue(): void {
    while (
      !this.disposed &&
      this.activePrefetches < this.maxConcurrentPrefetch &&
      this.prefetchQueue.length > 0
    ) {
      const url = this.prefetchQueue.shift()!;
      const existing = this.entries.get(url);

      if (existing && (existing.status === "ready" || existing.status === "loading")) {
        continue;
      }
      this.startPrefetch(url);
    }
  }

  private startPrefetch(url: string): void {
    if (typeof Image === "undefined") {
      return;
    }

    this.activePrefetches += 1;
    const img = new Image();

    img.decoding = "async";
    if ("fetchPriority" in img) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
    }

    const entry: CacheEntry = {
      url,
      status: "loading",
      img,
      naturalWidth: 0,
      naturalHeight: 0,
    };

    this.entries.set(url, entry);

    const finish = (ok: boolean) => {
      this.activePrefetches = Math.max(0, this.activePrefetches - 1);
      if (this.disposed) {
        return;
      }
      if (ok && this.entries.get(url) === entry) {
        entry.status = "ready";
        entry.naturalWidth = img.naturalWidth || 0;
        entry.naturalHeight = img.naturalHeight || 0;
        this.touch(url, entry);
        this.evictIfNeeded();
      } else if (!ok && this.entries.get(url) === entry) {
        this.entries.delete(url);
      }
      this.pumpPrefetchQueue();
    };

    img.onload = () => {
      if (typeof img.decode === "function") {
        void img
          .decode()
          .then(
            () => finish(true),
            () => finish(true),
          );
      } else {
        finish(true);
      }
    };
    img.onerror = () => finish(false);
    img.src = url;
  }

  private touch(url: string, entry: CacheEntry): void {
    this.entries.delete(url);
    this.entries.set(url, entry);
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;

      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }
}
