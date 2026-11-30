import type { ManagementSource, SummaryOperation } from "./api";

import { useCallback, useEffect, useRef, useState } from "react";

import { ownerClient, sourceKey } from "./api";
import { canReadSourceMetadata } from "./metadata";
import { useManagementSources } from "./useManagementSources";

import { parseServerTime } from "@/core/serverTime";

interface SummarySettings {
  startAt?: string;
  reverse: boolean;
}

interface LoadedSummary<T> {
  data: T[];
  settings?: SummarySettings;
  errorKey?: string;
}

function summaryErrorKey(error: unknown) {
  const code = (error as { code?: string } | null)?.code;

  if (code === "MetadataQueryTooLarge") return "managedSummary.tooLarge";
  if (code === "MetadataSummaryUnsupported") return "managedSummary.updateRequired";

  return "managedSummary.loadFailed";
}

class SnapshotChanged extends Error {}

interface SummaryResponseMetadata {
  settings?: SummarySettings;
  snapshot?: string;
}

/** Read one complete owner's projected summaries. An oversized memo must not hide later rows. */
export async function readOwnerSummaries<T extends { id?: number }>(
  owner: ManagementSource,
  operation: SummaryOperation,
  signal: AbortSignal,
): Promise<LoadedSummary<T>> {
  try {
    return await readSnapshot<T>(owner, operation, signal);
  } catch (error) {
    if (!(error instanceof SnapshotChanged)) throw error;

    return readSnapshot<T>(owner, operation, signal);
  }
}

async function readSnapshot<T extends { id?: number }>(
  owner: ManagementSource,
  operation: SummaryOperation,
  signal: AbortSignal,
): Promise<LoadedSummary<T>> {
  let snapshot: string | undefined;
  const request = ownerClient(owner);
  const page = async (index: number, size: number) => {
    const response = await request<T[]>(
      operation,
      { query: { pageIndex: [String(index)], pageSize: [String(size)] } },
      signal,
    );
    const count = response.totalCount;

    if (
      !Array.isArray(response.data) ||
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 0
    )
      throw new Error("Invalid summary page");

    const meta = response as SummaryResponseMetadata;

    if (snapshot !== undefined && meta.snapshot !== snapshot) throw new SnapshotChanged();
    snapshot = meta.snapshot;

    return { data: response.data, count, settings: meta.settings };
  };
  const items = new Map<number, T>();
  let settings: SummarySettings | undefined;
  let errorKey: string | undefined;
  let total: number | undefined;
  let offset = 0;
  let size = 64;

  do {
    signal.throwIfAborted();
    try {
      const result = await page(offset / size + 1, size);

      total = result.count;
      settings = result.settings;
      for (const item of result.data) {
        if (item.id == null) throw new Error("Missing summary identity");
        items.set(item.id, item);
      }
      if (result.data.length < size && offset + result.data.length < total)
        throw new Error("Incomplete summary page");
      offset += size;
      // Grow back from an oversized row without skipping a partial page.
      if (size < 64 && offset % (size * 2) === 0) size *= 2;
    } catch (error) {
      if (summaryErrorKey(error) !== "managedSummary.tooLarge") throw error;
      if (size > 1) {
        size /= 2;
        continue;
      }
      // An out-of-range page has no row payload and returns the owner's real count.
      // This bounds the scan even when the first individual memo exceeds the byte budget.
      total ??= (await page(2147483647, 1)).count;
      errorKey = "managedSummary.tooLarge";
      offset++;
    }
  } while (total === undefined || offset < total);

  return { data: Array.from(items.values()), settings, errorKey };
}

function isOnline(owner: ManagementSource) {
  return (
    owner.available &&
    !owner.metadata?.denied &&
    !owner.metadata?.sync.isOffline &&
    !owner.metadata?.sync.paused &&
    !owner.metadata?.sync.refreshPending
  );
}

async function loadOwners<T>(items: T[], load: (item: T) => Promise<void>, signal: AbortSignal) {
  let next = 0;
  const worker = async () => {
    while (!signal.aborted && next < items.length) {
      const item = items[next++];

      await load(item);
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
}

function prune<T>(cache: Map<string, T>, keys: Set<string>) {
  return [...cache.keys()].some((key) => !keys.has(key))
    ? new Map([...cache].filter(([key]) => keys.has(key)))
    : cache;
}

export function useManagedSummaries<T extends { id?: number }>(operation: SummaryOperation) {
  const management = useManagementSources();
  const [reload, setReload] = useState(0);
  const [results, setResults] = useState(
    new Map<string, LoadedSummary<T> & { revision: string }>(),
  );
  const [permissions, setPermissions] = useState(
    new Map<string, { revision: string; probe: string; canEdit: boolean }>(),
  );
  const latest = useRef({ results, permissions });

  latest.current = { results, permissions };

  const owners = management.sources.filter(
    (owner) => !owner.isLocal && canReadSourceMetadata(owner),
  );
  const inputs = owners.map((owner) => {
    const key = sourceKey(owner);
    const data = owner.metadata?.data;
    const revision = JSON.stringify([
      operation,
      key,
      data?.activeGeneration,
      data?.activeSequence,
      data?.checkpoint?.catalogRevision,
      reload,
    ]);
    const permissionRevision = JSON.stringify([
      key,
      isOnline(owner),
      data?.activeGeneration,
      reload,
    ]);

    // A source can upgrade or change its grants without changing its catalog.
    // Recheck on a fresh sync heartbeat while keeping open editors stable during the probe.
    const lastSync = parseServerTime(owner.metadata?.sync.lastSyncedAtUtc);
    const probe = JSON.stringify([
      permissionRevision,
      lastSync && Math.floor(lastSync.getTime() / 60_000),
    ]);

    return { owner, key, revision, permissionRevision, probe };
  });
  const inputsRef = useRef(inputs);

  inputsRef.current = inputs;
  const dataKey = JSON.stringify(inputs.map((input) => input.revision));
  const permissionKey = JSON.stringify(inputs.map((input) => input.probe));
  const refresh = useCallback(() => {
    setReload((value) => value + 1);
    management.refresh();
  }, [management.refresh]);

  useEffect(() => {
    const controller = new AbortController();
    const current = inputsRef.current;
    const keys = new Set(current.map((entry) => entry.key));

    setResults((old) => prune(old, keys));
    const pending = current.filter(
      (entry) => latest.current.results.get(entry.key)?.revision !== entry.revision,
    );

    void loadOwners(
      pending,
      async ({ owner, key, revision }) => {
        let result: LoadedSummary<T>;

        try {
          result = await readOwnerSummaries<T>(owner, operation, controller.signal);
        } catch (error) {
          result = { data: [], errorKey: summaryErrorKey(error) };
        }
        if (!controller.signal.aborted)
          setResults((old) => new Map(old).set(key, { ...result, revision }));
      },
      controller.signal,
    );

    return () => controller.abort();
  }, [operation, dataKey]);

  // Reading the local replica must never wait for a live owner to answer a write capability probe.
  useEffect(() => {
    const controller = new AbortController();
    const current = inputsRef.current;
    const online = current.filter(({ owner }) => isOnline(owner));
    const keys = new Set(online.map((entry) => entry.key));

    setPermissions((old) => prune(old, keys));
    const pending = online.filter(
      (entry) => latest.current.permissions.get(entry.key)?.probe !== entry.probe,
    );

    void loadOwners(
      pending,
      async ({ owner, key, permissionRevision, probe }) => {
        const canEdit = await ownerClient(owner)<{ canEdit: boolean }>(
          "summaryEditCapability",
          {},
          controller.signal,
        )
          .then((response) => response.data?.canEdit === true)
          .catch(() => false);

        if (!controller.signal.aborted)
          setPermissions((old) =>
            new Map(old).set(key, { revision: permissionRevision, probe, canEdit }),
          );
      },
      controller.signal,
    );

    return () => controller.abort();
  }, [permissionKey]);

  const groups: Array<LoadedSummary<T> & { owner: ManagementSource; canEdit: boolean }> = [];
  const errors = new Map<string, string>();
  let loading = management.loading;

  for (const input of inputs) {
    const { owner, key, revision, permissionRevision } = input;
    const result = results.get(key);

    if (result?.revision !== revision) loading = true;
    if (!result || result.revision !== revision) continue;
    const permission = permissions.get(key);

    if (result.errorKey) errors.set(key, result.errorKey);
    groups.push({
      owner,
      data: result.data,
      settings: result.settings,
      canEdit: isOnline(owner) && permission?.revision === permissionRevision && permission.canEdit,
    });
  }

  return { groups, sources: management.sources, errors, error: management.error, loading, refresh };
}
