import type * as ManagementApi from "../api";
import type { ManagementSource, RequestInput, SummaryOperation } from "../api";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sourceKey } from "../api";
import { readOwnerSummaries, useManagedSummaries } from "../useManagedSummaries";

const mocks = vi.hoisted(() => ({
  sources: [] as ManagementSource[],
  refresh: vi.fn(),
  request:
    vi.fn<
      (
        owner: ManagementSource,
        operation: string,
        input: RequestInput,
        signal: AbortSignal,
      ) => Promise<unknown>
    >(),
}));

vi.mock("../useManagementSources", () => ({
  useManagementSources: () => ({ sources: mocks.sources, refresh: mocks.refresh, loading: false }),
}));
vi.mock("../api", async (original) => ({
  ...(await original<typeof ManagementApi>()),
  ownerClient:
    (owner: ManagementSource) => (operation: string, input: RequestInput, signal: AbortSignal) =>
      mocks.request(owner, operation, input, signal),
}));

const owner = (serverId = "nas", libraryEpoch = "epoch"): ManagementSource => ({
  serverId,
  libraryEpoch,
  name: serverId,
  available: true,
  isLocal: false,
  contractVersion: 1,
  metadata: {
    identity: { serverId, libraryEpoch },
    name: serverId,
    data: {
      activeGeneration: "generation",
      activeSequence: 1,
      resourceCount: 0,
      stagedResourceCount: 0,
    },
    sync: { isOffline: false, paused: false },
    denied: false,
  },
});
const settings = { startAt: "2026-01-02T00:00:00.1234567Z", reverse: true };

type Row = { id: number; name: string };
const rows = (total: number, prefix: string) =>
  Array.from({ length: total }, (_, i) => ({ id: i + 1, name: prefix + (i + 1) }));
const position = (input: RequestInput) => {
  const index = Number(input.query?.pageIndex?.[0]);
  const size = Number(input.query?.pageSize?.[0]);

  return { index, size, start: (index - 1) * size };
};
const page = (source: Row[], input: RequestInput, snapshot?: string) => {
  const { start, size } = position(input);

  return {
    code: 0,
    data: source.slice(start, start + size),
    totalCount: source.length,
    snapshot,
    settings,
  };
};
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
};
const memo = "collectionMemoSummaries";
const capability = "summaryEditCapability";
const allowed = { code: 0, data: { canEdit: true } };
const fail = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => {
  mocks.request.mockReset();
  mocks.refresh.mockClear();
  mocks.sources = [];
});
afterEach(cleanup);

describe("synced summary pages", () => {
  it("reads complete owner-scoped pages with one signal and preserves native IDs and timeline settings", async () => {
    const source = owner();
    const data = rows(135, "memo");
    const signal = new AbortController().signal;

    mocks.request.mockImplementation(async (_s, _op, input) => page(data, input, "snapshot"));
    const result = await readOwnerSummaries<Row>(source, memo, signal);

    expect(result.data).toEqual(data);
    expect(result.settings).toEqual(settings);
    expect(
      mocks.request.mock.calls.map(([s, op, input, abort]) => [
        s,
        op,
        position(input).index,
        abort,
      ]),
    ).toEqual([1, 2, 3].map((index) => [source, memo, index, signal]));
  });

  it("halves oversized pages and skips only the item that is too large on its own", async () => {
    const data = rows(3, "memo");

    mocks.request.mockImplementation(async (_s, _op, input) => {
      if (position(input).start === 0) throw fail("MetadataQueryTooLarge");

      return page(data, input, "snapshot");
    });
    const result = await readOwnerSummaries<Row>(owner(), memo, new AbortController().signal);

    expect(result.data).toEqual(data.slice(1));
    expect(result.errorKey).toBe("managedSummary.tooLarge");
    expect(
      mocks.request.mock.calls
        .map(([, , input]) => position(input))
        .filter((p) => !p.start)
        .map((p) => p.size),
    ).toEqual([64, 32, 16, 8, 4, 2, 1]);
    expect(result.settings).toEqual(settings);
  });

  it("discards already collected rows and restarts once when the replica snapshot changes", async () => {
    const oldRows = rows(65, "original");
    const newRows = rows(65, "replacement");
    let count = 0;

    mocks.request.mockImplementation(async (_s, _op, input) => {
      const first = ++count === 1;

      return page(first ? oldRows : newRows, input, first ? "old" : "new");
    });
    const result = await readOwnerSummaries<Row>(owner(), memo, new AbortController().signal);

    expect(result.data).toEqual(newRows);
    expect(mocks.request.mock.calls.map(([, , input]) => position(input).index)).toEqual([
      1, 2, 1, 2,
    ]);
  });

  it("returns to full pages after skipping an oversized item near the beginning", async () => {
    const data = rows(2048, "memo");

    mocks.request.mockImplementation(async (_s, _op, input) => {
      if (position(input).start === 0) throw fail("MetadataQueryTooLarge");

      return page(data, input, "snapshot");
    });
    const result = await readOwnerSummaries<Row>(owner(), memo, new AbortController().signal);

    expect(result.data).toEqual(data.slice(1));
    expect(mocks.request.mock.calls.length).toBeLessThan(50);
  });

  it("reports a continuously changing snapshot instead of returning mixed rows or retrying indefinitely", async () => {
    let revision = 0;
    const data = rows(65, "memo");

    mocks.request.mockImplementation(async (_s, _op, input) =>
      page(data, input, String(++revision)),
    );

    await expect(
      readOwnerSummaries<Row>(owner(), memo, new AbortController().signal),
    ).rejects.toThrow();
    expect(mocks.request).toHaveBeenCalledTimes(4);
  });
});

describe("synced summary availability", () => {
  it("displays cached rows while probing edit support and keeps an older owner readable", async () => {
    const first = owner("first"),
      second = owner("legacy");
    const pending = deferred<typeof allowed>();

    mocks.sources = [first, second];
    mocks.request.mockImplementation(async (s, op, input) => {
      if (op !== capability) return page(rows(1, s.name), input);
      if (s === first) return pending.promise;
      throw fail("Unsupported");
    });
    const { result } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    expect(result.current.groups.map((g) => [g.owner.serverId, g.data, g.canEdit])).toEqual([
      [first.serverId, rows(1, first.name), false],
      [second.serverId, rows(1, second.name), false],
    ]);
    expect(result.current.loading).toBe(false);
    expect(result.current.errors.size).toBe(0);
    await act(async () => pending.resolve(allowed));
    await waitFor(() => expect(result.current.groups.map((g) => g.canEdit)).toEqual([true, false]));
  });

  it("does not leave additional devices' cached rows behind four slow permission probes", async () => {
    mocks.sources = Array.from({ length: 6 }, (_, i) => owner("owner-" + i));
    const pending = deferred<typeof allowed>();

    mocks.request.mockImplementation(async (s, op, input) =>
      op === capability ? pending.promise : page(rows(1, s.name), input),
    );
    const { result } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups).toHaveLength(6));
    expect(
      result.current.groups.every((g) => g.data[0]?.name === g.owner.name + "1" && !g.canEdit),
    ).toBe(true);
    await act(async () => pending.resolve(allowed));
    await waitFor(() => expect(result.current.groups.every((g) => g.canEdit)).toBe(true));
  });

  it("eventually grants an unchanged owner even when another owner's revision changes during the probe", async () => {
    const first = owner("first"),
      second = owner("second");

    mocks.sources = [first, second];
    const pending = deferred<typeof allowed>();

    mocks.request.mockImplementation(async (s, op, input) => {
      if (op === capability) return s.serverId === first.serverId ? pending.promise : allowed;

      return page(rows(1, s.name), input);
    });
    const { result, rerender } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups).toHaveLength(2));
    mocks.sources = [
      first,
      {
        ...second,
        metadata: { ...second.metadata!, data: { ...second.metadata!.data, activeSequence: 2 } },
      },
    ];
    rerender();
    await act(async () => pending.resolve(allowed));
    await waitFor(() =>
      expect(result.current.groups.find((g) => g.owner.serverId === first.serverId)?.canEdit).toBe(
        true,
      ),
    );
  });

  it("keeps a complete offline replica readable without invoking a live permission or mutation operation", async () => {
    const cached = owner("cached");

    mocks.sources = [
      {
        ...cached,
        available: false,
        metadata: { ...cached.metadata!, sync: { paused: false, isOffline: true } },
      },
    ];
    mocks.request.mockImplementation(async (s, op, input) => {
      if (op !== memo) throw new Error("offline owner request");

      return page(rows(1, s.name), input);
    });
    const { result } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups[0]?.data).toEqual(rows(1, "cached")));
    expect(result.current.groups[0].canEdit).toBe(false);
    expect(mocks.request.mock.calls.map(([, op]) => op)).toEqual([memo]);
  });

  it("rechecks edit support after a later successful sync without reloading the rows", async () => {
    const source = owner();
    const denied = deferred<{ data: { canEdit: boolean } }>();
    const probes = vi
      .fn()
      .mockRejectedValueOnce(fail("DeviceUnavailable"))
      .mockResolvedValueOnce(allowed)
      .mockReturnValueOnce(denied.promise);
    const tick = (time: string) => {
      mocks.sources = [
        {
          ...source,
          metadata: {
            ...source.metadata!,
            sync: { ...source.metadata!.sync, lastSyncedAtUtc: time },
          },
        },
      ];
    };

    tick("2026-01-02T00:00:01Z");
    mocks.request.mockImplementation(async (_s, op, input) =>
      op === capability ? probes() : page(rows(1, "cached"), input),
    );
    const { result, rerender } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(false));
    tick("2026-01-02T00:01:02Z");
    rerender();
    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(true));
    tick("2026-01-02T00:02:03Z");
    rerender();
    expect(result.current.groups[0]?.canEdit).toBe(true);
    await act(async () => denied.resolve({ data: { canEdit: false } }));
    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(false));
    expect(mocks.request.mock.calls.filter(([, op]) => op === memo)).toHaveLength(1);
  });

  it("immediately makes a paused source read-only and restores editing on resume", async () => {
    const source = owner();

    mocks.sources = [source];
    mocks.request.mockImplementation(async (_s, op, input) =>
      op === capability ? allowed : page(rows(1, "cached"), input),
    );
    const { result, rerender } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(true));
    mocks.sources = [
      {
        ...source,
        metadata: {
          ...source.metadata!,
          sync: { ...source.metadata!.sync, paused: true },
        },
      },
    ];
    rerender();
    expect(result.current.groups[0].canEdit).toBe(false);
    expect(result.current.groups[0].data).toEqual(rows(1, "cached"));
    mocks.sources = [source];
    rerender();
    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(true));
    expect(mocks.request.mock.calls.filter(([, op]) => op === capability)).toHaveLength(2);
  });

  it.each(["epoch replacement", "owner removal", "permission revoked"])(
    "drops late rows and permissions after %s",
    async (reason) => {
      const old = owner("nas", "old");
      const fresh = owner("nas", "new");

      mocks.sources = [old];
      const oldPage = deferred<unknown>(),
        oldPermission = deferred<unknown>();

      mocks.request.mockImplementation(async (s, op, input) => {
        if (s.libraryEpoch === "old")
          return op === capability ? oldPermission.promise : oldPage.promise;

        return op === capability ? allowed : page(rows(1, "new"), input);
      });
      const { result, rerender } = renderHook(() => useManagedSummaries<Row>(memo));

      await waitFor(() => expect(mocks.request).toHaveBeenCalledTimes(2));
      const oldSignal = mocks.request.mock.calls[0][3];

      mocks.sources =
        reason === "epoch replacement"
          ? [fresh]
          : reason === "owner removal"
            ? []
            : [{ ...old, metadata: { ...old.metadata!, denied: true } }];
      rerender();
      expect(oldSignal.aborted).toBe(true);
      expect(result.current.groups.every((g) => g.owner.libraryEpoch !== "old")).toBe(true);
      await act(async () => {
        oldPage.resolve({ code: 0, data: rows(1, "old"), totalCount: 1 });
        oldPermission.resolve(allowed);
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      if (reason === "epoch replacement") {
        expect(result.current.groups.map((g) => [sourceKey(g.owner), g.data, g.canEdit])).toEqual([
          [sourceKey(fresh), rows(1, "new"), true],
        ]);
      } else {
        expect(result.current.groups).toEqual([]);
      }
      expect(mocks.request.mock.calls.every(([, op]) => op === capability || op === memo)).toBe(
        true,
      );
    },
  );

  it("immediately hides previously displayed rows and edit grants when a device revokes access", async () => {
    const source = owner();

    mocks.sources = [source];
    mocks.request.mockImplementation(async (_source, operation, input) =>
      operation === capability ? allowed : page(rows(1, "private"), input),
    );
    const { result, rerender } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.groups[0]?.canEdit).toBe(true));
    expect(result.current.groups[0].data).toEqual(rows(1, "private"));
    mocks.request.mockClear();
    mocks.sources = [{ ...source, metadata: { ...source.metadata!, denied: true } }];
    rerender();
    expect(result.current.groups).toEqual([]);
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("keeps healthy data when another device has no summary capability", async () => {
    const healthy = owner("healthy"),
      legacy = owner("legacy");

    mocks.sources = [healthy, legacy];
    mocks.request.mockImplementation(async (s, op, input) => {
      if (op === capability) return { data: { canEdit: false } };
      if (s === legacy) throw fail("MetadataSummaryUnsupported");

      return page(rows(1, "ok"), input);
    });
    const { result } = renderHook(() => useManagedSummaries<Row>(memo));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.groups.find((g) => g.owner === healthy)?.data).toEqual(rows(1, "ok"));
    expect(result.current.errors.get(sourceKey(legacy))).toBe("managedSummary.updateRequired");
  });

  it("never displays the previous summary type while switching operations on the same owner", async () => {
    mocks.sources = [owner()];
    const delayed = deferred<unknown>();

    mocks.request.mockImplementation(async (_s, op, input) =>
      op === capability ? allowed : op === memo ? page(rows(1, "memo"), input) : delayed.promise,
    );
    const { result, rerender } = renderHook(
      ({ op }: { op: SummaryOperation }) => useManagedSummaries<Row>(op),
      { initialProps: { op: memo as SummaryOperation } },
    );

    await waitFor(() => expect(result.current.groups[0]?.data).toEqual(rows(1, "memo")));
    rerender({ op: "acquisitionTaskSummaries" });
    expect(result.current.groups).toEqual([]);
    await act(async () => delayed.resolve({ code: 0, data: rows(1, "task"), totalCount: 1 }));
    expect(result.current.groups[0]?.data).toEqual(rows(1, "task"));
  });
});
