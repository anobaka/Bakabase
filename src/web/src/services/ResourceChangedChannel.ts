/**
 * Lightweight, transient pub/sub for backend resource change notifications pushed over
 * the UI SignalR hub (key "Resource").
 *
 * Notifications distinguish three semantic scopes:
 * - `patches`: lightweight interaction updates (likeCount, seenInList) applied in place
 *   with zero HTTP reload and zero cover/playable cache busting.
 * - `metadataIds`: metadata/property changes reloaded without busting media caches.
 * - `mediaCacheIds`: cover/playable cache rebuilds reloaded WITH media cache busting.
 *
 * Plain `number[]` inputs are accepted for legacy callers/tests and treated as metadataIds.
 */
export type ResourceChangePatch = {
  likeCount?: number;
  seenInList?: boolean;
};

export type ResourceChangeSignal = {
  metadataIds: number[];
  mediaCacheIds: number[];
  patches?: Record<number, ResourceChangePatch>;
};

export type ResourceChangeInput =
  | number[]
  | {
      metadataIds?: number[] | null;
      mediaCacheIds?: number[] | null;
      patches?: Record<string, { likeCount?: number | null; seenInList?: boolean | null }> | null;
    };

type LegacySubscriber = (ids: number[]) => void;
type DetailedSubscriber = (signal: ResourceChangeSignal) => void;

function normalizeSignal(input: ResourceChangeInput | null | undefined): ResourceChangeSignal | null {
  if (!input) return null;

  if (Array.isArray(input)) {
    const metadataIds = input.filter((id): id is number => typeof id === "number");

    return metadataIds.length > 0 ? { metadataIds, mediaCacheIds: [] } : null;
  }

  const metadataIds = Array.isArray(input.metadataIds)
    ? input.metadataIds.filter((id): id is number => typeof id === "number")
    : [];
  const mediaCacheIds = Array.isArray(input.mediaCacheIds)
    ? input.mediaCacheIds.filter((id): id is number => typeof id === "number")
    : [];

  let patches: Record<number, ResourceChangePatch> | undefined;

  if (input.patches && typeof input.patches === "object") {
    for (const [rawId, rawPatch] of Object.entries(input.patches)) {
      const id = Number(rawId);

      if (!Number.isFinite(id) || !rawPatch || typeof rawPatch !== "object") continue;
      const patch: ResourceChangePatch = {};

      if (typeof rawPatch.likeCount === "number") patch.likeCount = rawPatch.likeCount;
      if (typeof rawPatch.seenInList === "boolean") patch.seenInList = rawPatch.seenInList;
      if (patch.likeCount !== undefined || patch.seenInList !== undefined) {
        if (!patches) patches = {};
        patches[id] = patch;
      }
    }
  }

  if (metadataIds.length === 0 && mediaCacheIds.length === 0 && !patches) {
    return null;
  }

  return { metadataIds, mediaCacheIds, patches };
}

class ResourceChangedChannel {
  private legacySubscribers = new Set<LegacySubscriber>();
  private detailedSubscribers = new Set<DetailedSubscriber>();

  /**
   * Subscribe to resource IDs whose data/metadata or media cache changed (excludes pure
   * interaction patches like likeCount / seenInList).
   */
  subscribe(callback: LegacySubscriber): () => void {
    this.legacySubscribers.add(callback);

    return () => {
      this.legacySubscribers.delete(callback);
    };
  }

  /** Subscribe to the full structured change signal (metadataIds, mediaCacheIds, patches). */
  subscribeDetailed(callback: DetailedSubscriber): () => void {
    this.detailedSubscribers.add(callback);

    return () => {
      this.detailedSubscribers.delete(callback);
    };
  }

  publish(input: ResourceChangeInput) {
    const signal = normalizeSignal(input);

    if (!signal) {
      return;
    }

    this.detailedSubscribers.forEach((cb) => cb(signal));

    const reloadIds =
      signal.mediaCacheIds.length === 0
        ? signal.metadataIds
        : signal.metadataIds.length === 0
          ? signal.mediaCacheIds
          : [...new Set([...signal.metadataIds, ...signal.mediaCacheIds])];

    if (reloadIds.length > 0) {
      this.legacySubscribers.forEach((cb) => cb(reloadIds));
    }
  }
}

export const resourceChangedChannel = new ResourceChangedChannel();

export default resourceChangedChannel;
