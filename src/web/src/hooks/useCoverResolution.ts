import type { Resource } from "@/core/models/Resource";

import { useEffect, useState, useRef, useMemo } from "react";

import { resourceDiscoveryChannel, type DiscoveryData } from "@/services/ResourceDiscoveryChannel";
import { DataOrigin, DataStatus, ResourceDataType } from "@/sdk/constants";
import { useResourceOwner } from "@/features/management/resourceContext";
import { ownerClient } from "@/features/management/api";

export type CoverResolutionState = {
  /** Best available covers (by provider priority) */
  covers: string[] | null;
  /** Overall status */
  status: "ready" | "loading" | "not-found";
};

export type CoverResolutionCallbacks = {
  onDiscoveryStart?: (resourceId: number, origin: DataOrigin) => void;
  onDiscoveryComplete?: (
    resourceId: number,
    origin: DataOrigin,
    data: DiscoveryData | null,
    error?: string,
  ) => void;
};

// Provider priority (lower = higher priority). Must match backend.
const COVER_PRIORITY: DataOrigin[] = [
  DataOrigin.Manual,
  DataOrigin.Steam,
  DataOrigin.DLsite,
  DataOrigin.ExHentai,
  DataOrigin.ExternalIdentity,
  DataOrigin.FileSystem,
];

export function useCoverResolution(
  resource: Resource,
  callbacks?: CoverResolutionCallbacks,
  refreshKey = 0,
): CoverResolutionState {
  const source = useResourceOwner();
  const remote = source && !source.isLocal ? source : undefined;
  const [remoteCovers, setRemoteCovers] = useState<CoverResolutionState>({
    covers: null,
    status: "loading",
  });

  useEffect(() => {
    if (!remote) return;
    let cancelled = false;

    setRemoteCovers({ covers: resource.covers ?? null, status: "loading" });
    void ownerClient(remote)<string[]>("resourceCovers", { id: resource.id })
      .then((result) => {
        if (!cancelled)
          setRemoteCovers({
            covers: result.data ?? null,
            status: result.data?.length ? "ready" : "not-found",
          });
      })
      .catch(() => {
        if (!cancelled) setRemoteCovers({ covers: null, status: "not-found" });
      });

    return () => {
      cancelled = true;
    };
  }, [remote, resource.id, resource.reloadToken, refreshKey]);
  // Get cover-related dataStates with content-stable memoization so re-fetched
  // resource objects with identical states never restart cover URL resolution.
  const rawCoverStates = useMemo(
    () => resource.dataStates?.filter((s) => s.dataType === ResourceDataType.Cover) ?? [],
    [resource.dataStates],
  );
  const coverStatesKey = rawCoverStates.map((s) => `${s.origin}:${s.status}`).join(",");
  const coverStates = useMemo(() => rawCoverStates, [coverStatesKey]);
  const backendCoversKey = resource.covers?.join("\0") ?? "";
  const stableBackendCovers = useMemo(() => resource.covers, [backendCoversKey]);

  // Backend-resolved covers (already priority-selected)
  const [sseCovers, setSseCovers] = useState<Map<DataOrigin, string[]>>(new Map());
  /**
   * Origins whose discovery has answered, whether or not it found anything.
   *
   * Finding nothing is an answer, and without recording it there was no way to tell
   * "still looking" from "looked, and there is no cover": `dataStates` is a prop and
   * stays NotStarted for the life of the resource object, so a cover-less resource sat
   * at `loading` forever — a spinner per card, animating for the rest of the session.
   */
  const [finishedOrigins, setFinishedOrigins] = useState<Set<DataOrigin>>(new Set());
  const subscribedRef = useRef(new Set<DataOrigin>());

  // Determine which origins need SSE discovery
  const originsToDiscover = useMemo(() => {
    if (coverStates.length === 0) return []; // No dataStates = no capability

    return coverStates.filter((s) => s.status === DataStatus.NotStarted).map((s) => s.origin);
  }, [coverStates]);

  // SSE subscription effect
  useEffect(() => {
    if (remote) return;
    let active = true;
    const unsubscribes: (() => void)[] = [];

    for (const origin of originsToDiscover) {
      if (subscribedRef.current.has(origin)) continue;
      subscribedRef.current.add(origin);

      callbacks?.onDiscoveryStart?.(resource.id, origin);

      resourceDiscoveryChannel
        .subscribe(resource.id, origin, ResourceDataType.Cover, (data, error) => {
          if (!active) return;
          callbacks?.onDiscoveryComplete?.(resource.id, origin, data, error);
          if (data?.coverPaths?.length) {
            setSseCovers((prev) => {
              const next = new Map(prev);

              next.set(origin, data.coverPaths!);

              return next;
            });
          }
          setFinishedOrigins((prev) => (prev.has(origin) ? prev : new Set(prev).add(origin)));
        })
        .then((unsub) => {
          if (active) unsubscribes.push(unsub);
          else unsub();
        });
    }

    return () => {
      active = false;
      unsubscribes.forEach((fn) => fn());
      subscribedRef.current = new Set();
    };
  }, [resource.id, originsToDiscover.join(","), remote, refreshKey]);

  // Reset SSE covers when resource changes
  useEffect(() => {
    setSseCovers(new Map());
    setFinishedOrigins(new Set());
    subscribedRef.current = new Set();
  }, [resource.id, refreshKey]);

  // Compute best covers: backend covers take precedence, then SSE results by priority
  const result = useMemo((): CoverResolutionState => {
    // No dataStates = no capability
    if (coverStates.length === 0) {
      return { covers: null, status: "not-found" };
    }

    // If backend already resolved covers, use them
    if (stableBackendCovers?.length) {
      return { covers: stableBackendCovers, status: "ready" };
    }

    // Check SSE-discovered covers by priority (ignore origins no longer applicable)
    const activeOrigins = new Set(coverStates.map((s) => s.origin));

    for (const origin of COVER_PRIORITY) {
      if (!activeOrigins.has(origin)) continue;
      const sseCover = sseCovers.get(origin);

      if (sseCover?.length) {
        return { covers: sseCover, status: "ready" };
      }
    }

    // Check if any are still not-started (SSE in progress)
    const hasNotStarted = coverStates.some(
      (s) => s.status === DataStatus.NotStarted && !finishedOrigins.has(s.origin),
    );

    if (hasNotStarted) {
      return { covers: null, status: "loading" };
    }

    // All ready/failed but no covers
    return { covers: null, status: "not-found" };
  }, [coverStates, stableBackendCovers, sseCovers, finishedOrigins]);

  return remote ? remoteCovers : result;
}
