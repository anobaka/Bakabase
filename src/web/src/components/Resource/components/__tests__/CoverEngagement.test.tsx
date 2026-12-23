import type * as ReactI18next from "react-i18next";
import type { Resource } from "@/core/models/Resource";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CoverLikeButton, CoverRatingAndAppearance } from "../CoverEngagement";
import { resetLikeConfettiState } from "../likeConfetti";

import { ResourceProperty } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";

const api = vi.hoisted(() => ({
  resource: {
    incrementResourceLikeCount: vi.fn(),
    decrementResourceLikeCount: vi.fn(),
    putResourcePropertyValue: vi.fn(),
  },
}));
const confettiMock = vi.hoisted(() => vi.fn());

vi.mock("canvas-confetti", () => ({
  default: confettiMock,
}));

vi.mock("@/features/management/resourceContext", () => ({
  useResourceApi: () => api,
  useResourceOwner: () => undefined,
}));
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof ReactI18next>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  resetLikeConfettiState();
  useUiOptionsStore.setState(useUiOptionsStore.getInitialState());
});

it("saves half-stars to the reserved rating and sends one increment for every press", async () => {
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const row = { id: 41, likeCount: 3, seenInList: true } as Resource;
  const like = api.resource.incrementResourceLikeCount;
  let finishFirst!: () => void;

  like
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = () => resolve({ code: 0, data: 4 });
        }),
    )
    .mockResolvedValueOnce({ code: 0, data: 5 });
  api.resource.putResourcePropertyValue.mockResolvedValue({ code: 0 });

  render(
    <>
      <CoverRatingAndAppearance
        rating={2}
        reload={reload}
        resource={row}
        onLikeCount={onLikeCount}
      />
      <CoverLikeButton resource={row} onLikeCount={onLikeCount} />
    </>,
  );
  // When count > 0 and like count badge is visible, only one interactive thumbs-up button renders.
  const likeBadgeButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(likeBadgeButton).toHaveTextContent("3");

  fireEvent.click(likeBadgeButton);
  fireEvent.click(likeBadgeButton);
  await waitFor(() => expect(like).toHaveBeenCalledExactlyOnceWith(41));
  await act(async () => finishFirst());
  expect(like).toHaveBeenCalledTimes(2);
  expect(onLikeCount.mock.calls).toEqual([[4], [5]]);

  fireEvent.click(screen.getByRole("button", { name: "resource.detailLayout.section.rating" }));
  const stars = await screen.findAllByRole("radio");

  fireEvent.keyDown(stars[1], { key: "ArrowRight", keyCode: 39 });
  await waitFor(() =>
    expect(api.resource.putResourcePropertyValue).toHaveBeenCalledExactlyOnceWith(41, {
      isCustomProperty: false,
      isBizValue: false,
      propertyId: ResourceProperty.Rating,
      value: "2.5",
    }),
  );
  expect(reload).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("img", { name: "resource.seenInList.yes" })).toBeTruthy();
});

it("shows the like button when unliked, replaces it in place with the count badge when liked, and omits dash when unrated", () => {
  const resource = { id: 41 } as Resource;
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const view = (likeCount?: number, rating?: number) => (
    <>
      <CoverRatingAndAppearance
        rating={rating}
        reload={reload}
        resource={{ ...resource, likeCount }}
        onLikeCount={onLikeCount}
      />
      <CoverLikeButton resource={{ ...resource, likeCount }} onLikeCount={onLikeCount} />
    </>
  );
  const { rerender } = render(view());
  const ratingButton = screen.getByRole("button", { name: "resource.detailLayout.section.rating" });
  const button = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(ratingButton).toHaveTextContent(/^$/);
  expect(button).toHaveTextContent(/^$/);
  rerender(view(1, 3.5));
  expect(ratingButton).toHaveTextContent("3.5");
  const likeButtons = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(likeButtons).toHaveLength(1);
  expect(likeButtons[0]).toHaveTextContent("1");
  rerender(view(0, 0));
  expect(ratingButton).toHaveTextContent(/^$/);
  const zeroButtons = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(zeroButtons).toHaveLength(1);
  expect(zeroButtons[0]).toHaveTextContent(/^$/);
});

it("hides the like button and like count badge independently from UI options", () => {
  const resource = { id: 41, likeCount: 2, seenInList: true } as Resource;
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);

  useUiOptionsStore.getState().update({ resource: { hideCoverLikeButton: true } as any });
  const { rerender } = render(
    <>
      <CoverRatingAndAppearance reload={reload} resource={resource} onLikeCount={onLikeCount} />
      <CoverLikeButton resource={resource} onLikeCount={onLikeCount} />
    </>,
  );

  // When like button is hidden, count badge stays visible as read-only display.
  expect(screen.queryByRole("button", { name: "resource.coverEngagement.addLike" })).toBeNull();
  const displayBadge = screen.getByRole("img", { name: "resource.detail.likes" });

  expect(displayBadge).toHaveTextContent("2");

  useUiOptionsStore.getState().update({ resource: { hideCoverLikeCount: true } as any });
  rerender(
    <>
      <CoverRatingAndAppearance reload={reload} resource={resource} onLikeCount={onLikeCount} />
      <CoverLikeButton resource={resource} onLikeCount={onLikeCount} />
    </>,
  );

  const buttonOnly = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(buttonOnly).toHaveLength(1);
  expect(buttonOnly[0]).toHaveTextContent(/^$/);
});

it("decrements like count on right-click without firing confetti or bubbling to parent context menu", async () => {
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const parentContextMenu = vi.fn();
  const sharedQueueRef = { current: Promise.resolve() };
  const row = { id: 41, likeCount: 2, seenInList: true } as Resource;

  api.resource.decrementResourceLikeCount.mockResolvedValueOnce({ code: 0, data: 1 });
  api.resource.incrementResourceLikeCount.mockResolvedValueOnce({ code: 0, data: 2 });

  const { rerender } = render(
    <div onContextMenu={parentContextMenu}>
      <CoverRatingAndAppearance
        likeWritesRef={sharedQueueRef}
        reload={reload}
        resource={row}
        onLikeCount={onLikeCount}
      />
      <CoverLikeButton
        likeWritesRef={sharedQueueRef}
        resource={row}
        onLikeCount={onLikeCount}
      />
    </div>,
  );

  const badgeButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });

  fireEvent(badgeButton, event);
  expect(event.defaultPrevented).toBe(true);
  expect(parentContextMenu).not.toHaveBeenCalled();
  expect(confettiMock).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(api.resource.decrementResourceLikeCount).toHaveBeenCalledExactlyOnceWith(41),
  );
  expect(onLikeCount).toHaveBeenCalledExactlyOnceWith(1);

  // Also works on the icon-only hover button when count is 0.
  api.resource.decrementResourceLikeCount.mockResolvedValueOnce({ code: 0, data: 0 });
  rerender(
    <div onContextMenu={parentContextMenu}>
      <CoverRatingAndAppearance
        likeWritesRef={sharedQueueRef}
        reload={reload}
        resource={{ ...row, likeCount: 0 }}
        onLikeCount={onLikeCount}
      />
      <CoverLikeButton
        likeWritesRef={sharedQueueRef}
        resource={{ ...row, likeCount: 0 }}
        onLikeCount={onLikeCount}
      />
    </div>,
  );
  const hoverButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  fireEvent.contextMenu(hoverButton);
  expect(parentContextMenu).not.toHaveBeenCalled();
  await waitFor(() => expect(api.resource.decrementResourceLikeCount).toHaveBeenCalledTimes(2));
  expect(confettiMock).not.toHaveBeenCalled();
});

it("fires canvas-confetti from the clicked button origin for both cover like triggers", async () => {
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const row = { id: 41, likeCount: 3, seenInList: true } as Resource;

  api.resource.incrementResourceLikeCount.mockResolvedValue({ code: 0, data: 4 });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });

  const { rerender } = render(
    <>
      <CoverRatingAndAppearance
        reload={reload}
        resource={{ ...row, likeCount: 0 }}
        onLikeCount={onLikeCount}
      />
      <CoverLikeButton resource={{ ...row, likeCount: 0 }} onLikeCount={onLikeCount} />
    </>,
  );

  const likeCoverButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  vi.spyOn(likeCoverButton, "getBoundingClientRect").mockReturnValue({
    left: 480,
    top: 380,
    width: 40,
    height: 40,
    right: 520,
    bottom: 420,
    x: 480,
    y: 380,
    toJSON: () => ({}),
  });
  fireEvent.click(likeCoverButton);

  rerender(
    <>
      <CoverRatingAndAppearance reload={reload} resource={row} onLikeCount={onLikeCount} />
      <CoverLikeButton resource={row} onLikeCount={onLikeCount} />
    </>,
  );
  const likeBadgeButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  vi.spyOn(likeBadgeButton, "getBoundingClientRect").mockReturnValue({
    left: 200,
    top: 190,
    width: 30,
    height: 20,
    right: 230,
    bottom: 210,
    x: 200,
    y: 190,
    toJSON: () => ({}),
  });
  fireEvent.click(likeBadgeButton);

  expect(confettiMock).toHaveBeenCalledTimes(2);
  expect(confettiMock).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      disableForReducedMotion: true,
      flat: true,
      origin: { x: 0.5, y: 0.5 },
      shapes: expect.arrayContaining([
        expect.objectContaining({ type: "path", path: expect.stringContaining("M1 21h4V9H1v12z") }),
      ]),
    }),
  );
  expect(confettiMock).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      disableForReducedMotion: true,
      flat: true,
      origin: { x: 0.215, y: 0.25 },
    }),
  );
  expect(confettiMock.mock.calls[1]![0].particleCount).toBeGreaterThan(
    confettiMock.mock.calls[0]![0].particleCount,
  );
});
