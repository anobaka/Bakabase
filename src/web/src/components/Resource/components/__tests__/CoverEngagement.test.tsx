import type * as ReactI18next from "react-i18next";
import type { Resource } from "@/core/models/Resource";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CoverLikeButton, CoverRatingAndAppearance } from "../CoverEngagement";
import { resetLikeConfettiState } from "../likeConfetti";

import { ResourceProperty } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";

const api = vi.hoisted(() => ({
  resource: { incrementResourceLikeCount: vi.fn(), putResourcePropertyValue: vi.fn() },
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
  const likeButtons = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });
  const likeBadgeButton = likeButtons.find((el) => el.textContent === "3")!;
  const likeCoverButton = likeButtons.find((el) => el.textContent === "")!;

  fireEvent.click(likeCoverButton);
  fireEvent.click(likeCoverButton);
  await waitFor(() => expect(like).toHaveBeenCalledExactlyOnceWith(41));
  await act(async () => finishFirst());
  expect(like).toHaveBeenCalledTimes(2);
  expect(onLikeCount.mock.calls).toEqual([[4], [5]]);

  like.mockResolvedValueOnce({ code: 0, data: 6 });
  fireEvent.click(likeBadgeButton);
  await waitFor(() => expect(onLikeCount).toHaveBeenLastCalledWith(6));
  expect(like).toHaveBeenCalledTimes(3);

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

it("shows the like count badge only when the resource has likes, omits dash when unrated, and keeps the cover button icon-only", () => {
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

  expect(likeButtons).toHaveLength(2);
  expect(likeButtons[0]).toHaveTextContent("1");
  expect(likeButtons[1]).toHaveTextContent(/^$/);
  rerender(view(0, 0));
  expect(ratingButton).toHaveTextContent(/^$/);
  expect(screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" })).toHaveLength(
    1,
  );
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

  const badgeOnly = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(badgeOnly).toHaveLength(1);
  expect(badgeOnly[0]).toHaveTextContent("2");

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

it("fires canvas-confetti from the clicked button origin for both cover like triggers", async () => {
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const row = { id: 41, likeCount: 3, seenInList: true } as Resource;

  api.resource.incrementResourceLikeCount.mockResolvedValue({ code: 0, data: 4 });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1000 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });

  render(
    <>
      <CoverRatingAndAppearance reload={reload} resource={row} onLikeCount={onLikeCount} />
      <CoverLikeButton resource={row} onLikeCount={onLikeCount} />
    </>,
  );

  const likeButtons = screen.getAllByRole("button", { name: "resource.coverEngagement.addLike" });
  const likeBadgeButton = likeButtons.find((el) => el.textContent === "3")!;
  const likeCoverButton = likeButtons.find((el) => el.textContent === "")!;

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

  fireEvent.click(likeCoverButton);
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
