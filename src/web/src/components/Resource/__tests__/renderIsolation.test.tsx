import type * as ReactI18next from "react-i18next";
import type { Resource as ResourceModel } from "@/core/models/Resource";
import type { ResourceCardSelectionContext } from "..";

import { createRef } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import Resource from "..";

import { PropertyPool, PropertyType, ResourceProperty, StandardValueType } from "@/sdk/constants";
import { resourceDiscoveryChannel } from "@/services/ResourceDiscoveryChannel";
import { useResourceOptionsStore, useUiOptionsStore } from "@/stores/options";
import {
  applyLocalResourceChangeSignal,
  useResourceEntitiesStore,
} from "@/stores/resourceEntities";

const mocks = vi.hoisted(() => ({
  incrementLike: vi.fn(),
  decrementLike: vi.fn(),
  getResourcesByKeys: vi.fn(),
  coverRenders: new Map<number, number>(),
  coverMediaTokens: new Map<number, number>(),
  playRenders: new Map<number, number>(),
  opsRenders: new Map<number, number>(),
  propValueRenders: new Map<string, number>(),
}));

vi.mock("canvas-confetti", () => ({ default: vi.fn() }));
vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactI18next>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    resource: {
      incrementResourceLikeCount: mocks.incrementLike,
      decrementResourceLikeCount: mocks.decrementLike,
      getResourcesByKeys: mocks.getResourcesByKeys,
    },
    options: new Proxy({}, { get: () => vi.fn() }),
  },
}));
vi.mock("@/features/management/resourceContext", () => ({
  ResourceOwnerProvider: ({ children }: any) => children,
  useResourceApi: () => ({
    resource: {
      incrementResourceLikeCount: mocks.incrementLike,
      decrementResourceLikeCount: mocks.decrementLike,
      getResourcesByKeys: mocks.getResourcesByKeys,
    },
  }),
  useResourceOwner: () => undefined,
}));
vi.mock("@/features/management/useOwnerResourceDisplayOptions", () => ({
  useOwnerResourceDisplayOptions: () => ({}),
}));
vi.mock("@/features/management/useResourceCoverProperties", () => ({
  useResourceCoverProperties: () => ({}),
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));
vi.mock("@/stores/bTasks", () => ({
  useBTasksStore: (select: any) => select({ tasks: [] }),
  selectResourceMovingTask: () => () => undefined,
}));
vi.mock("@/components/ResourceMovePanel/messages", () => ({
  useMoveReasonText: () => (reason: string) => reason,
}));
vi.mock("@/components/Resource/components/ResourceCover", async () => {
  const { forwardRef } = await import("react");

  return {
    default: forwardRef(({ resource, mediaToken }: any, _ref) => {
      mocks.coverRenders.set(resource.id, (mocks.coverRenders.get(resource.id) ?? 0) + 1);
      mocks.coverMediaTokens.set(resource.id, mediaToken ?? 0);

      return <div data-testid={`cover-${resource.id}`} data-token={mediaToken ?? 0} />;
    }),
  };
});
vi.mock("@/components/Resource/components/PlayControl", async () => {
  const { forwardRef } = await import("react");

  return {
    default: forwardRef(({ resource, mediaToken }: any, _ref) => {
      mocks.playRenders.set(resource.id, (mocks.playRenders.get(resource.id) ?? 0) + 1);

      return <div data-testid={`play-${resource.id}`} data-token={mediaToken ?? 0} />;
    }),
  };
});
vi.mock("@/components/Resource/components/PlayControl/PlaybackButtons", () => ({
  ResourceCardPlaybackButton: () => null,
}));
vi.mock("@/components/Resource/components/Operations", () => ({
  default: ({ resource }: any) => {
    mocks.opsRenders.set(resource.id, (mocks.opsRenders.get(resource.id) ?? 0) + 1);

    return <div data-testid={`ops-${resource.id}`} />;
  },
}));
vi.mock("@/components/Resource/components/CoverPropertyValue", () => ({
  default: ({ value }: any) => {
    const key = String(value);

    mocks.propValueRenders.set(key, (mocks.propValueRenders.get(key) ?? 0) + 1);

    return <span>{key}</span>;
  },
}));
vi.mock("@/components/Resource/components/ContextMenu", () => ({
  default: ({ children }: any) => <div>{children}</div>,
}));
vi.mock("@/components/Resource/components/DetailModal", () => ({ default: () => null }));
vi.mock("@/components/Resource/components/HealthScoreDiagnosisModal", () => ({
  default: () => null,
}));
vi.mock("@/components/Resource/components/AcquisitionModal", () => ({ default: () => null }));
vi.mock("@/components/HealthScoreBadge", () => ({ default: () => null }));
vi.mock("@/components/Resource/components/ResourceSourceIcon", () => ({ default: () => null }));
vi.mock("@/components/BTask", () => ({ BTaskStopButton: () => null }));
vi.mock("@/components/bakaui", () => ({
  Button: ({ children, onPress, onContextMenu, "aria-label": ariaLabel, title }: any) => (
    <button aria-label={ariaLabel} title={title} onClick={onPress} onContextMenu={onContextMenu}>
      {children}
    </button>
  ),
  Chip: ({ children }: any) => <span>{children}</span>,
  Link: ({ children }: any) => <span>{children}</span>,
  Popover: ({ trigger }: any) => <>{trigger}</>,
  Rating: () => null,
  Spinner: () => null,
  Tooltip: ({ children }: any) => children,
}));

const makeResource = (id: number, overrides: Partial<ResourceModel> = {}): ResourceModel =>
  ({
    id,
    mediaLibraryId: 1,
    path: `/library/${id}`,
    displayName: `Work ${id}`,
    hasLocalPath: true,
    hasChildren: false,
    isFile: true,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    fileCreatedAt: "2026-01-01",
    fileModifiedAt: "2026-01-01",
    pinned: false,
    status: 0,
    tags: [],
    likeCount: 3,
    seenInList: false,
    covers: [`/covers/${id}.jpg`],
    properties: {
      [PropertyPool.Custom]: {
        10: {
          order: 0,
          type: PropertyType.SingleLineText,
          dbValueType: StandardValueType.String,
          bizValueType: StandardValueType.String,
          values: [{ scope: 0, value: `Prop-${id}`, bizValue: `Prop-${id}` }],
        },
      },
    },
    ...overrides,
  }) as ResourceModel;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.coverRenders.clear();
  mocks.coverMediaTokens.clear();
  mocks.playRenders.clear();
  mocks.opsRenders.clear();
  mocks.propValueRenders.clear();
  useResourceEntitiesStore.getState().reset();
  useUiOptionsStore.setState(useUiOptionsStore.getInitialState());
  useResourceOptionsStore.setState(useResourceOptionsStore.getInitialState());
  useUiOptionsStore.getState().update({
    resource: {
      colCount: 4,
      displayProperties: [{ pool: PropertyPool.Custom, id: 10 }],
    } as any,
  });
  useResourceOptionsStore.getState().update({
    propertyValueScopePriority: [0],
  });
});

afterEach(() => {
  cleanup();
  useResourceEntitiesStore.getState().reset();
});

describe("Resource card render isolation with normalized entity store", () => {
  it("promotes a card on entry, never just because visible cards swap positions", () => {
    const promote = vi.spyOn(resourceDiscoveryChannel, "requestPriority");
    const cards = (ids: number[], hidden?: number) =>
      ids.map((id) => <Resource key={id} deferMedia={id === hidden} resourceKey={id} />);

    try {
      useResourceEntitiesStore.getState().upsertMany([makeResource(15), makeResource(820)]);
      const view = render(<>{cards([15, 820])}</>);

      expect(promote.mock.calls).toEqual([[15], [820]]);
      promote.mockClear();
      view.rerender(<>{cards([820, 15])}</>);
      view.rerender(<>{cards([820, 15], 15)}</>);
      expect(promote).not.toHaveBeenCalled();
      view.rerender(<>{cards([820, 15])}</>);
      expect(promote.mock.calls).toEqual([[15]]);
    } finally {
      promote.mockRestore();
    }
  });

  it("keeps late media changes out of overscan until the card becomes visible again", () => {
    const store = useResourceEntitiesStore.getState();

    store.upsertMany([makeResource(42)]);
    const view = render(<Resource deferMedia={false} resourceKey={42} />);

    view.rerender(<Resource deferMedia resourceKey={42} />);
    act(() => store.bumpMediaToken([42]));
    for (const key of ["cover-42", "play-42"]) {
      expect(screen.getByTestId(key)).toHaveAttribute("data-token", "0");
    }
    view.rerender(<Resource deferMedia={false} resourceKey={42} />);
    for (const key of ["cover-42", "play-42"]) {
      expect(screen.getByTestId(key)).toHaveAttribute("data-token", "1");
    }
  });

  it("only starts media on entering the viewport and keeps pending work during overscan", () => {
    const rows = Array.from({ length: 100 }, (_, index) => makeResource(index + 1));
    useResourceEntitiesStore.getState().upsertMany(rows);
    const cards = (visible: number) =>
      rows.map(({ id }) => <Resource key={id} deferMedia={id !== visible} resourceKey={id} />);

    const view = render(<>{cards(70)}</>);
    expect([...mocks.coverRenders.keys()]).toEqual([70]);
    expect([...mocks.playRenders.keys()]).toEqual([70]);
    const pendingCover = screen.getByTestId("cover-70");
    const pendingPlayback = screen.getByTestId("play-70");
    view.rerender(<>{cards(71)}</>);
    view.rerender(<>{cards(70)}</>);
    expect([...mocks.coverRenders.keys()]).toEqual([70, 71]);
    expect([...mocks.playRenders.keys()]).toEqual([70, 71]);
    expect(screen.getByTestId("cover-70")).toBe(pendingCover);
    expect(screen.getByTestId("play-70")).toBe(pendingPlayback);
  });

  it("isolates likes, seenInList, unrelated options, and selection toggles from covers, play controls, operations, and sibling cards", async () => {
    useResourceEntitiesStore.getState().upsertMany([makeResource(1), makeResource(2)]);
    mocks.incrementLike.mockResolvedValueOnce({ code: 0, data: 4 });

    const observeListCard = vi.fn(() => () => {});
    const onSelectKey = vi.fn();
    const selectionModeRef = { current: false };
    const selectionContextRef = createRef<ResourceCardSelectionContext>() as {
      current: ResourceCardSelectionContext;
    };
    selectionContextRef.current = {
      getSelectionGroups: () => [],
      onResourcesDeleted: vi.fn(),
      onSelectedResourcesChanged: vi.fn(),
      onSelectedResourceGroupChanged: vi.fn(),
      onResourceGroupDeleted: vi.fn(),
    };

    const view = render(
      <>
        <Resource
          observeListCard={observeListCard}
          resourceKey={1}
          selected={false}
          selectionContextRef={selectionContextRef}
          selectionModeRef={selectionModeRef}
          onSelectKey={onSelectKey}
        />
        <Resource
          observeListCard={observeListCard}
          resourceKey={2}
          selected={false}
          selectionContextRef={selectionContextRef}
          selectionModeRef={selectionModeRef}
          onSelectKey={onSelectKey}
        />
      </>,
    );

    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.coverRenders.get(2)).toBe(1);
    expect(mocks.playRenders.get(1)).toBe(1);
    expect(mocks.opsRenders.get(1)).toBe(1);
    expect(mocks.propValueRenders.get("Prop-1")).toBe(1);

    // 1. Click Like on card 1 -> ONLY engagement slice updates; cover/play/ops/props & card 2 stay at 1 render!
    const card1El = view.container.querySelector('[data-id="1"]')!;
    const card1LikeButtons = card1El.querySelectorAll(
      'button[aria-label="resource.coverEngagement.addLike"]',
    );

    fireEvent.click(card1LikeButtons[card1LikeButtons.length - 1]);
    await waitFor(() =>
      expect(useResourceEntitiesStore.getState().entities[1]?.likeCount).toBe(4),
    );
    expect(card1El.textContent).toContain("4");
    expect(card1El.querySelector(".resource-cover-actions .resource-cover-like")).toBeNull();
    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.playRenders.get(1)).toBe(1);
    expect(mocks.opsRenders.get(1)).toBe(1);
    expect(mocks.propValueRenders.get("Prop-1")).toBe(1);
    expect(mocks.coverRenders.get(2)).toBe(1);
    expect(mocks.playRenders.get(2)).toBe(1);
    expect(mocks.opsRenders.get(2)).toBe(1);

    // 1b. Right-click Like on card 1 -> decrements like count without opening context menu or re-rendering cover!
    mocks.decrementLike.mockResolvedValueOnce({ code: 0, data: 3 });
    const likeBtnAfterIncrement = card1El.querySelector(
      'button[aria-label="resource.coverEngagement.addLike"]',
    )!;

    fireEvent.contextMenu(likeBtnAfterIncrement);
    await waitFor(() =>
      expect(useResourceEntitiesStore.getState().entities[1]?.likeCount).toBe(3),
    );
    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.playRenders.get(1)).toBe(1);
    expect(mocks.opsRenders.get(1)).toBe(1);

    // 2. SignalR interaction patch echo -> zero HTTP refetch, zero re-renders!
    await act(async () => {
      await applyLocalResourceChangeSignal({
        metadataIds: [],
        mediaCacheIds: [],
        patches: { 1: { likeCount: 4 } },
      });
    });
    expect(mocks.getResourcesByKeys).not.toHaveBeenCalled();
    expect(mocks.coverRenders.get(1)).toBe(1);

    // 3. Marking card 1 seenInList -> zero re-renders on cover/play/ops/props and card 2!
    act(() => {
      useResourceEntitiesStore.getState().patchOne(1, { seenInList: true });
    });
    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.playRenders.get(1)).toBe(1);
    expect(mocks.opsRenders.get(1)).toBe(1);
    expect(mocks.propValueRenders.get("Prop-1")).toBe(1);
    expect(mocks.coverRenders.get(2)).toBe(1);

    // 4. Unrelated SignalR OptionsChanged payloads with structurally equal arrays -> zero re-renders!
    act(() => {
      useUiOptionsStore.getState().update({
        resource: {
          colCount: 6,
          displayProperties: [{ pool: PropertyPool.Custom, id: 10 }],
        } as any,
      });
      useResourceOptionsStore.getState().update({
        propertyValueScopePriority: [0],
        lastSearchV2: { page: 2 } as any,
      });
    });
    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.playRenders.get(1)).toBe(1);
    expect(mocks.opsRenders.get(1)).toBe(1);
    expect(mocks.propValueRenders.get("Prop-1")).toBe(1);
    expect(mocks.coverRenders.get(2)).toBe(1);

    // 5. Flip selection ONLY on card 1 -> card 2 stays untouched via React.memo!
    view.rerender(
      <>
        <Resource
          observeListCard={observeListCard}
          resourceKey={1}
          selected={true}
          selectionContextRef={selectionContextRef}
          selectionModeRef={selectionModeRef}
          onSelectKey={onSelectKey}
        />
        <Resource
          observeListCard={observeListCard}
          resourceKey={2}
          selected={false}
          selectionContextRef={selectionContextRef}
          selectionModeRef={selectionModeRef}
          onSelectKey={onSelectKey}
        />
      </>,
    );
    expect(mocks.coverRenders.get(1)).toBe(1);
    expect(mocks.coverRenders.get(2)).toBe(1);
    expect(mocks.playRenders.get(2)).toBe(1);

    // 6. MediaCache SignalR push for card 1 ONLY -> bumps mediaToken on card 1's cover, card 2 stays untouched!
    mocks.getResourcesByKeys.mockResolvedValueOnce({
      code: 0,
      data: [makeResource(1, { likeCount: 4 })],
    });
    await act(async () => {
      await applyLocalResourceChangeSignal({
        metadataIds: [],
        mediaCacheIds: [1],
      });
    });
    expect(mocks.coverMediaTokens.get(1)).toBe(1);
    expect(mocks.coverRenders.get(1)).toBe(2);
    expect(mocks.coverMediaTokens.get(2)).toBe(0);
    expect(mocks.coverRenders.get(2)).toBe(1);
  });

  it("still updates display property chips when LikeCount is explicitly configured as a cover display property", () => {
    useUiOptionsStore.getState().update({
      resource: {
        displayProperties: [{ pool: PropertyPool.Internal, id: ResourceProperty.LikeCount }],
      } as any,
    });
    useResourceEntitiesStore.getState().upsertMany([makeResource(1, { likeCount: 2 })]);

    render(<Resource resourceKey={1} />);
    expect(screen.getByText("2")).toBeInTheDocument();

    act(() => {
      useResourceEntitiesStore.getState().patchOne(1, { likeCount: 5 });
    });
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(mocks.coverRenders.get(1)).toBe(1);
  });
});
