import type { Resource } from "@/core/models/Resource";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataOrigin, DataStatus, ResourceDataType } from "@/sdk/constants";
import {
  applyLocalResourceChangeSignal,
  getResourceEntity,
  getResourceLikeRevision,
  refreshScopeDisplays,
  useResourceEntitiesStore,
} from "../resourceEntities";

const { getResourcesByKeys } = vi.hoisted(() => ({ getResourcesByKeys: vi.fn() }));

vi.mock("@/sdk/BApi", () => ({
  default: {
    resource: { getResourcesByKeys },
  },
}));

const makeResource = (id: number, overrides: Partial<Resource> = {}): Resource =>
  ({
    id,
    mediaLibraryId: 1,
    status: 0,
    hasLocalPath: true,
    hasChildren: false,
    isFile: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    fileCreatedAt: "2026-01-01",
    fileModifiedAt: "2026-01-01",
    pinned: false,
    tags: [],
    likeCount: 0,
    seenInList: false,
    covers: [`/covers/${id}.jpg`],
    ...overrides,
  }) as Resource;

beforeEach(() => {
  useResourceEntitiesStore.getState().reset();
  getResourcesByKeys.mockReset();
});

afterEach(() => {
  useResourceEntitiesStore.getState().reset();
});

describe("useResourceEntitiesStore", () => {
  it("refreshes derived fields only for retained cards on the edited owner", async () => {
    const store = useResourceEntitiesStore.getState();
    const remote = {
      serverId: "peer",
      libraryEpoch: "epoch",
      isLocal: false,
      name: "Peer",
      available: true,
      contractVersion: 1,
    };
    const foreignKey = JSON.stringify(["peer", "epoch", 1]);

    store.upsertMany([
      makeResource(1, { likeCount: 7 }),
      makeResource(2),
      makeResource(1, { owner: remote }),
    ]);
    store.retainKeys([1, foreignKey]);
    getResourcesByKeys.mockResolvedValue({
      code: 0,
      data: [makeResource(1, { displayName: "Updated", covers: ["new.jpg"] })],
    });
    await refreshScopeDisplays();
    expect(getResourcesByKeys).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ ids: [1] }),
    );
    expect(getResourceEntity(1)).toMatchObject({
      displayName: "Updated",
      covers: ["new.jpg"],
      likeCount: 7,
    });
    expect(getResourceEntity(foreignKey)?.displayName).toBeUndefined();
  });

  it("refreshScopeDisplays updates Cover dataStates while preserving PlayableItem states and bumps mediaToken", async () => {
    const store = useResourceEntitiesStore.getState();

    store.upsertMany([
      makeResource(1, {
        covers: ["/covers/bgm.jpg"],
        dataStates: [
          {
            resourceId: 1,
            origin: DataOrigin.Manual,
            dataType: ResourceDataType.Cover,
            status: DataStatus.Ready,
          },
          {
            resourceId: 1,
            origin: DataOrigin.ExternalIdentity,
            dataType: ResourceDataType.Cover,
            status: DataStatus.Ready,
          },
          {
            resourceId: 1,
            origin: DataOrigin.FileSystem,
            dataType: ResourceDataType.PlayableItem,
            status: DataStatus.Ready,
          },
        ],
      }),
    ]);
    store.retainKeys([1]);
    getResourcesByKeys.mockResolvedValue({
      code: 0,
      data: [
        makeResource(1, {
          covers: undefined,
          dataStates: [
            {
              resourceId: 1,
              origin: DataOrigin.Manual,
              dataType: ResourceDataType.Cover,
              status: DataStatus.Ready,
            },
          ],
        }),
      ],
    });

    await refreshScopeDisplays();

    expect(getResourceEntity(1)?.covers).toBeUndefined();
    expect(getResourceEntity(1)?.dataStates).toEqual([
      {
        resourceId: 1,
        origin: DataOrigin.FileSystem,
        dataType: ResourceDataType.PlayableItem,
        status: DataStatus.Ready,
      },
      {
        resourceId: 1,
        origin: DataOrigin.Manual,
        dataType: ResourceDataType.Cover,
        status: DataStatus.Ready,
      },
    ]);
    expect(useResourceEntitiesStore.getState().mediaTokens[1]).toBe(1);
  });

  it("preserves full fields on partial upserts and reuses unchanged array references", () => {
    const store = useResourceEntitiesStore.getState();

    store.upsertMany([
      makeResource(1, {
        displayName: "Full Title",
        properties: { 4: { 10: { order: 0, type: 1, dbValueType: 1, bizValueType: 1 } } } as any,
      }),
    ]);
    const before = getResourceEntity(1)!;

    // Phase 1 partial read omits properties & displayName; existing full data & covers ref survive.
    store.upsertMany([makeResource(1, { displayName: undefined, properties: undefined })], {
      mode: "partial",
    });
    const after = getResourceEntity(1)!;

    expect(after).toBe(before);
    expect(after.displayName).toBe("Full Title");
    expect(after.properties).toBe(before.properties);
    expect(after.covers).toBe(before.covers);
  });

  it("protects newer like clicks from stale in-flight Phase 2 reads and skips no-op patches", () => {
    const store = useResourceEntitiesStore.getState();

    store.upsertMany([makeResource(1, { likeCount: 2 })], { mode: "partial" });
    const baseline = new Map([[1, getResourceLikeRevision(1)]]);

    // User clicks like while Phase 2 is in flight.
    store.patchOne(1, { likeCount: 3 });

    // Stale Phase 2 returns old likeCount: 2.
    store.upsertMany([makeResource(1, { likeCount: 2, displayName: "Loaded" })], {
      mode: "full",
      baselineLikeRevisions: baseline,
    });
    expect(getResourceEntity(1)?.likeCount).toBe(3);
    expect(getResourceEntity(1)?.displayName).toBe("Loaded");

    // Identical SignalR echo produces ZERO store notifications.
    const listener = vi.fn();
    const unsub = useResourceEntitiesStore.subscribe(listener);

    try {
      store.patchOne(1, { likeCount: 3 });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      unsub();
    }
  });

  it("applies SignalR interaction patches without HTTP reload or mediaToken bump, and separates metadata vs mediaCache", async () => {
    const store = useResourceEntitiesStore.getState();

    store.upsertMany([makeResource(1, { likeCount: 1 }), makeResource(2), makeResource(3)]);

    // 1. Interaction patch: zero HTTP calls, zero mediaToken bump.
    await applyLocalResourceChangeSignal({
      metadataIds: [],
      mediaCacheIds: [],
      patches: { 1: { likeCount: 2, seenInList: true } },
    });
    expect(getResourcesByKeys).not.toHaveBeenCalled();
    expect(getResourceEntity(1)?.likeCount).toBe(2);
    expect(getResourceEntity(1)?.seenInList).toBe(true);
    expect(useResourceEntitiesStore.getState().mediaTokens[1] ?? 0).toBe(0);

    // 2. Metadata change: reloads resource 2 without bumping mediaToken and preserves covers ref.
    const prevCovers2 = getResourceEntity(2)!.covers;

    getResourcesByKeys.mockResolvedValueOnce({
      code: 0,
      data: [makeResource(2, { pinned: true })],
    });
    await applyLocalResourceChangeSignal({
      metadataIds: [2, 999], // 999 is not in store and should be ignored
      mediaCacheIds: [],
    });
    expect(getResourcesByKeys).toHaveBeenCalledExactlyOnceWith({
      ids: [2],
      additionalItems: expect.any(Number),
    });
    expect(getResourceEntity(2)?.pinned).toBe(true);
    expect(getResourceEntity(2)?.covers).toBe(prevCovers2);
    expect(useResourceEntitiesStore.getState().mediaTokens[2] ?? 0).toBe(0);

    // 3. MediaCache change: reloads resource 3 AND bumps mediaTokens[3].
    getResourcesByKeys.mockResolvedValueOnce({
      code: 0,
      data: [makeResource(3)],
    });
    await applyLocalResourceChangeSignal({
      metadataIds: [],
      mediaCacheIds: [3],
    });
    expect(useResourceEntitiesStore.getState().mediaTokens[3]).toBe(1);
  });

  it("evicts oldest unretained entities above the budget while keeping retained keys", () => {
    const store = useResourceEntitiesStore.getState();

    store.retainKeys([1]);
    const batch = Array.from({ length: 2050 }, (_, index) => makeResource(index + 1));

    store.upsertMany(batch);
    expect(getResourceEntity(1)).toBeDefined();
    expect(getResourceEntity(2)).toBeUndefined();
    expect(getResourceEntity(2050)).toBeDefined();
    store.releaseKeys([1]);
  });
});
