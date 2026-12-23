import type { ManagementSource } from "@/features/management/api";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { useEffect, useMemo, useRef, useState } from "react";

import { readRemoteMarks, remoteErrorKey } from "./remote";

import { sourceKey } from "@/features/management/api";

export type RemoteDeviceMarksState = {
  owner: ManagementSource;
  key: string;
  status: "loading" | "ready" | "error";
  marks: PathMark[];
  errorKey?: string;
};

function unavailableKey(owner: ManagementSource): string | undefined {
  if (owner.isLocal) return "management.error.sourceRemoved";
  if (owner.metadata?.denied) return "federation.error.ManagedSourceDenied";
  if (!owner.available || !owner.libraryEpoch) {
    return remoteErrorKey({ code: owner.errorCode }, "federation.error.ManagedSourceUnavailable");
  }

  return undefined;
}

/**
 * Keeps live remote path marks strictly isolated from local stores and filesystems.
 * Reloads only when an owner's identity/availability changes or an explicit refresh occurs,
 * never on background metadata ticks or device renames.
 */
export function useRemoteDeviceMarks(remoteSources: readonly ManagementSource[], revision: number) {
  const [entries, setEntries] = useState<
    Record<string, { status: "loading" | "ready" | "error"; marks: PathMark[]; errorKey?: string }>
  >({});

  // Signature intentionally excludes mutable display name and metadata sync ticks.
  const fetchDescriptors = useMemo(
    () =>
      remoteSources.map((source) => ({
        key: sourceKey(source),
        serverId: source.serverId,
        libraryEpoch: source.libraryEpoch,
        unavailable: unavailableKey(source),
      })),
    [remoteSources],
  );
  const signature = useMemo(
    () => JSON.stringify([revision, fetchDescriptors]),
    [revision, fetchDescriptors],
  );

  const sourcesByKeyRef = useRef<Map<string, ManagementSource>>(new Map());

  sourcesByKeyRef.current = new Map(remoteSources.map((source) => [sourceKey(source), source]));

  // Track which keys have already been fetched for the current revision + epoch + availability.
  const controllersRef = useRef<Map<string, { sig: string; controller: AbortController }>>(
    new Map(),
  );

  useEffect(() => {
    const activeKeys = new Set<string>();
    const activeEntries = controllersRef.current;

    for (const descriptor of fetchDescriptors) {
      activeKeys.add(descriptor.key);
      const owner = sourcesByKeyRef.current.get(descriptor.key);
      const itemSig = JSON.stringify([revision, descriptor.key, descriptor.unavailable ?? ""]);

      if (!owner || descriptor.unavailable) {
        const running = activeEntries.get(descriptor.key);

        if (running) {
          running.controller.abort();
          activeEntries.delete(descriptor.key);
        }
        setEntries((prev) => {
          const existing = prev[descriptor.key];
          const nextError = descriptor.unavailable ?? "management.error.sourceRemoved";

          if (existing?.status === "error" && existing.errorKey === nextError && existing.marks.length === 0)
            return prev;

          return {
            ...prev,
            [descriptor.key]: { status: "error", marks: [], errorKey: nextError },
          };
        });
        continue;
      }

      const existingRun = activeEntries.get(descriptor.key);

      if (existingRun && existingRun.sig === itemSig) continue;

      existingRun?.controller.abort();
      const controller = new AbortController();

      activeEntries.set(descriptor.key, { sig: itemSig, controller });
      setEntries((prev) => ({
        ...prev,
        [descriptor.key]: { status: "loading", marks: [] },
      }));

      void readRemoteMarks(owner, controller.signal).then(
        (marks) => {
          if (controller.signal.aborted) return;
          setEntries((prev) => ({
            ...prev,
            [descriptor.key]: { status: "ready", marks },
          }));
        },
        (cause) => {
          if (controller.signal.aborted) return;
          setEntries((prev) => ({
            ...prev,
            [descriptor.key]: {
              status: "error",
              marks: [],
              errorKey: remoteErrorKey(cause),
            },
          }));
        },
      );
    }

    // Abort and drop removed or replaced-epoch sources immediately.
    for (const [key, run] of activeEntries.entries()) {
      if (!activeKeys.has(key)) {
        run.controller.abort();
        activeEntries.delete(key);
      }
    }

    setEntries((prev) => {
      const stale = Object.keys(prev).filter((key) => !activeKeys.has(key));

      if (!stale.length) return prev;
      const next = { ...prev };

      for (const key of stale) delete next[key];

      return next;
    });
  }, [signature]);

  // Abort everything on unmount.
  useEffect(
    () => () => {
      for (const run of controllersRef.current.values()) run.controller.abort();
      controllersRef.current.clear();
    },
    [],
  );

  return useMemo<RemoteDeviceMarksState[]>(
    () =>
      remoteSources.map((owner) => {
        const key = sourceKey(owner);
        const state = entries[key];
        const unavailable = unavailableKey(owner);

        if (unavailable) {
          return { owner, key, status: "error", marks: [], errorKey: unavailable };
        }

        return {
          owner,
          key,
          status: state?.status ?? "loading",
          marks: state?.marks ?? [],
          errorKey: state?.errorKey,
        };
      }),
    [remoteSources, entries],
  );
}
