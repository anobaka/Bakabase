import type * as ReactI18next from "react-i18next";
import type { Resource } from "@/core/models/Resource";

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { CoverLikeButton, CoverRatingAndAppearance } from "../CoverEngagement";

import { ResourceProperty } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";

const api = vi.hoisted(() => ({
  resource: { incrementResourceLikeCount: vi.fn(), putResourcePropertyValue: vi.fn() },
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
      <CoverRatingAndAppearance rating={2} reload={reload} resource={row} />
      <CoverLikeButton resource={row} onLikeCount={onLikeCount} />
    </>,
  );
  const likeButton = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  fireEvent.click(likeButton);
  fireEvent.click(likeButton);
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

it("shows the like count badge only when the resource has likes and keeps the button icon-only", () => {
  const resource = { id: 41 } as Resource;
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);
  const view = (likeCount?: number) => (
    <>
      <CoverRatingAndAppearance reload={reload} resource={{ ...resource, likeCount }} />
      <CoverLikeButton resource={{ ...resource, likeCount }} onLikeCount={onLikeCount} />
    </>
  );
  const { rerender } = render(view());
  const button = screen.getByRole("button", { name: "resource.coverEngagement.addLike" });

  expect(button).toHaveTextContent(/^$/);
  expect(screen.queryByRole("img", { name: "resource.detail.likes" })).toBeNull();
  rerender(view(1));
  expect(button).toHaveTextContent(/^$/);
  expect(screen.getByRole("img", { name: "resource.detail.likes" })).toHaveTextContent("1");
  rerender(view(0));
  expect(screen.queryByRole("img", { name: "resource.detail.likes" })).toBeNull();
});

it("hides the like button and like count badge independently from UI options", () => {
  const resource = { id: 41, likeCount: 2, seenInList: true } as Resource;
  const onLikeCount = vi.fn();
  const reload = vi.fn().mockResolvedValue(undefined);

  useUiOptionsStore.getState().update({ resource: { hideCoverLikeButton: true } as any });
  const { rerender } = render(
    <>
      <CoverRatingAndAppearance reload={reload} resource={resource} />
      <CoverLikeButton resource={resource} onLikeCount={onLikeCount} />
    </>,
  );

  expect(screen.queryByRole("button", { name: "resource.coverEngagement.addLike" })).toBeNull();
  expect(screen.getByRole("img", { name: "resource.detail.likes" })).toHaveTextContent("2");

  useUiOptionsStore.getState().update({ resource: { hideCoverLikeCount: true } as any });
  rerender(
    <>
      <CoverRatingAndAppearance reload={reload} resource={resource} />
      <CoverLikeButton resource={resource} onLikeCount={onLikeCount} />
    </>,
  );

  expect(screen.getByRole("button", { name: "resource.coverEngagement.addLike" })).toBeInTheDocument();
  expect(screen.queryByRole("img", { name: "resource.detail.likes" })).toBeNull();
});
