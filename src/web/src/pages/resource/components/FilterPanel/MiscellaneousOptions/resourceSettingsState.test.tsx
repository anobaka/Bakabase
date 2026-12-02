import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import BApi from "@/sdk/BApi";
import { useUiOptionsStore } from "@/stores/options";
import {
  ResourceSettingsProvider,
  useResourceSettings,
  useResourceSettingsStatus,
} from "./resourceSettingsState";

const options = {
  colCount: 6,
  displayResourceId: false,
  hideHealthScore: false,
} as ResourceOptions;
function openSettings() {
  return renderHook(() => ({ ...useResourceSettings(), status: useResourceSettingsStatus() }), {
    wrapper: ResourceSettingsProvider,
  });
}

afterEach(() => {
  cleanup();
  useUiOptionsStore.setState(useUiOptionsStore.getInitialState());
  vi.restoreAllMocks();
});

it("keeps rapid edits visible across reopening and sends complete resource settings in order", async () => {
  useUiOptionsStore.getState().update({ resource: options });
  let acknowledge!: () => void;
  const write = vi
    .spyOn(BApi.options, "patchUiOptions")
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          acknowledge = () => resolve({ code: 0 });
        }),
    )
    .mockResolvedValue({ code: 0 });
  const first = openSettings();
  let firstWrite!: Promise<void>;
  act(() => {
    firstWrite = first.result.current.patch({ colCount: 7 });
  });
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  first.unmount();

  const second = openSettings();
  expect(second.result.current.options?.colCount).toBe(7);
  let secondWrite!: Promise<void>;
  act(() => {
    secondWrite = second.result.current.patch({ displayResourceId: true });
  });
  expect(second.result.current.status).toBe("saving");
  expect(second.result.current.options?.displayResourceId).toBe(true);
  await act(async () => {
    acknowledge();
    await Promise.all([firstWrite, secondWrite]);
  });

  expect(write.mock.calls.map(([request]) => request.resource)).toEqual([
    { ...options, colCount: 7 },
    { ...options, colCount: 7, displayResourceId: true },
  ]);
  expect(second.result.current.status).toBe("saved");
});

it("loads missing options before the first write and rolls back a rejected edit without blocking the next one", async () => {
  const read = vi.spyOn(BApi.options, "getUiOptions").mockResolvedValue({
    code: 0,
    data: { ...useUiOptionsStore.getState().data, resource: options },
  });
  const write = vi
    .spyOn(BApi.options, "patchUiOptions")
    .mockResolvedValueOnce({ code: 0 })
    .mockResolvedValueOnce({ code: 400, message: "Rejected" })
    .mockResolvedValueOnce({ code: 0 });
  const { result } = openSettings();
  await act(async () => {
    await result.current.patch({ colCount: 4 });
  });
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => {
    await result.current.patch({ displayResourceId: true });
  });
  expect(result.current.options?.displayResourceId).toBe(false);
  expect(result.current.status).toBe("failed");
  await act(async () => {
    await result.current.patch({ hideHealthScore: true });
  });
  expect(write).toHaveBeenLastCalledWith({
    resource: { ...options, colCount: 4, hideHealthScore: true },
  });
  expect(result.current.status).toBe("saved");
});
