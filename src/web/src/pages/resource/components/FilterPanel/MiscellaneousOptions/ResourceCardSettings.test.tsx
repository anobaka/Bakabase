import type * as ReactI18next from "react-i18next";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import ResourceCardSettings from "./ResourceCardSettings";
import BApi from "@/sdk/BApi";
import { PropertyPool, PropertyType, StandardValueType } from "@/sdk/constants";
import { useUiOptionsStore } from "@/stores/options";
import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({ useBakabaseContext: () => ({ createPortal: vi.fn() }) }));
vi.mock("@/components/PropertySelector", () => ({ default: () => null }));
vi.mock("react-i18next", async original => ({
  ...await original<typeof ReactI18next>(),
  useTranslation: () => ({
    t: (key: string, args?: { name?: string }) => args?.name ? `${key} ${args.name}` : key,
  }),
}));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({
    matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  useUiOptionsStore.setState(useUiOptionsStore.getInitialState());
});

it("removes only the specified pool and ID when several displayed properties share one or the other", async () => {
  const keys = [{ pool: PropertyPool.Custom, id: 1 }, { pool: PropertyPool.Custom, id: 2 }, { pool: PropertyPool.Internal, id: 1 }];
  vi.spyOn(BApi.property, "getPropertiesByPool").mockResolvedValue({ code: 0, data: keys.map((key, i) => ({
    ...key, name: ["Travel", "Year", "Path"][i]!, dbValueType: StandardValueType.String,
    bizValueType: StandardValueType.String, type: PropertyType.SingleLineText, typeName: "Text", poolName: "Pool", order: i,
  })) });
  const resource = { colCount: 9, displayProperties: keys, disableCoverCache: true } as ResourceOptions;
  useUiOptionsStore.getState().update({ resource });
  const save = vi.spyOn(BApi.options, "patchUiOptions").mockResolvedValue({ code: 0 });
  render(<MemoryRouter><ResourceCardSettings /></MemoryRouter>);
  const removeTravel = await screen.findByRole("button", { name: "resource.settings.card.removeProperty Travel" });
  const preview = within(screen.getByRole("article", { name: "resource.settings.card.sampleTitle" }));
  const actions = preview.getByTitle("resource.detailLayout.section.likeCount").parentElement;
  expect(actions).toContainElement(preview.getByTitle("Travel"));
  fireEvent.click(removeTravel);
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ resource: { ...resource, displayProperties: keys.slice(1) } }));
  expect(screen.queryByRole("button", { name: "resource.settings.card.removeProperty Travel" })).toBeNull();
});

it("saves each cover control independently and reflects the choice in the preview", async () => {
  const resource = { colCount: 5 } as ResourceOptions;
  useUiOptionsStore.getState().update({ resource });
  const save = vi.spyOn(BApi.options, "patchUiOptions").mockResolvedValue({ code: 0 });
  render(<MemoryRouter><ResourceCardSettings /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "resource.settings.card.markers" }));
  const card = within(screen.getByRole("article", { name: "resource.settings.card.sampleTitle" }));
  const rating = () => card.queryByTitle("resource.detailLayout.section.rating");
  const likes = () => card.queryByTitle("resource.detailLayout.section.likeCount");
  const appearance = () => card.queryByRole("img", { name: "resource.seenInList.yes" });
  const badgeRow = rating()!.parentElement!;
  expect(badgeRow).toContainElement(appearance());
  expect(badgeRow).toContainElement(card.getByTitle("healthScore.label.scoreTip"));
  expect(badgeRow).not.toContainElement(likes());
  expect(likes()).toHaveTextContent("3");
  expect(likes()!.parentElement!.querySelectorAll(".resource-cover-action-button")).toHaveLength(2);
  const expected = { ...resource };
  for (const [label, key, findBadge] of [
    ["resource.detailLayout.section.rating", "hideCoverRating", rating],
    ["resource.detailLayout.section.likeCount", "hideCoverLikes", likes],
    ["resource.detailLayout.section.seenInList", "hideCoverSeenInList", appearance],
  ] as const) {
    expect(findBadge()).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("switch", { name: label }));
    expected[key] = true;
    await waitFor(() => expect(save).toHaveBeenLastCalledWith({ resource: expected }));
    expect(findBadge()).toBeNull();
  }
});
