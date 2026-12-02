import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import {
  DEFAULT_FILTER_OPTIONS_THRESHOLD,
  getFilterOptionsThreshold,
  useFilterOptionsThreshold,
} from "./useFilterOptionsThreshold";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

it("updates mounted selectors only when the browser stores a valid threshold", () => {
  const settings = renderHook(useFilterOptionsThreshold);
  const selector = renderHook(useFilterOptionsThreshold);
  const save = settings.result.current[1];

  act(() => {
    expect(save(8)).toBe(true);
  });
  expect(selector.result.current[0]).toBe(8);
  expect(getFilterOptionsThreshold()).toBe(8);
  act(() => {
    expect(save(0)).toBe(false);
  });
  expect(selector.result.current[0]).toBe(8);

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage disabled");
  });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  act(() => {
    expect(save(DEFAULT_FILTER_OPTIONS_THRESHOLD)).toBe(false);
  });
  expect(settings.result.current[0]).toBe(8);
  expect(selector.result.current[0]).toBe(8);
});
