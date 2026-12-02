import type * as ReactI18next from "react-i18next";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  fireEvent.click(await screen.findByRole("button", { name: "resource.settings.card.removeProperty Travel" }));
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ resource: { ...resource, displayProperties: keys.slice(1) } }));
  expect(screen.queryByRole("button", { name: "resource.settings.card.removeProperty Travel" })).toBeNull();
});
