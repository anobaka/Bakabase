import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import useCardPropertyFont from "./useCardPropertyFont";
import BApi from "@/sdk/BApi";
import { useUiStyleOptionsStore } from "@/stores/options";

const variable = "--resource-cover-property-font-size";

afterEach(() => {
  cleanup();
  useUiStyleOptionsStore.setState(useUiStyleOptionsStore.getInitialState());
  document.documentElement.style.removeProperty(variable);
  vi.restoreAllMocks();
});

it("previews a drag without saving and preserves other overrides when preferences are still loading", async () => {
  const overrides = { "--another-override": "8px", [variable]: "12px" };
  const read = vi.spyOn(BApi.options, "getUiStyleOptions").mockResolvedValue({ code: 0, data: { cssVariableOverwrites: overrides } });
  const write = vi.spyOn(BApi.options, "patchUiStyleOptions").mockResolvedValue({ code: 0 });

  const { result } = renderHook(useCardPropertyFont);
  act(() => result.current.change(16));
  expect(document.documentElement.style.getPropertyValue(variable)).toBe("16px");
  expect(write).not.toHaveBeenCalled();
  act(() => result.current.commit(16));
  await waitFor(() => expect(useUiStyleOptionsStore.getState().data.cssVariableOverwrites).toEqual({
    "--another-override": "8px", [variable]: "16px",
  }));
  expect(read).toHaveBeenCalledOnce();
  expect(write).toHaveBeenCalledExactlyOnceWith({ cssVariableOverwrites: { ...overrides, [variable]: "16px" } });
});

it("keeps a newer drag when an earlier save finishes and restores the saved size if the later write fails", async () => {
  useUiStyleOptionsStore.getState().update({ cssVariableOverwrites: { [variable]: "12px" } });
  let acknowledge!: () => void;
  const write = vi.spyOn(BApi.options, "patchUiStyleOptions")
    .mockImplementationOnce(() => new Promise(resolve => { acknowledge = () => resolve({ code: 0 }); }))
    .mockResolvedValueOnce({ code: 1, message: "Failed" });
  const { result } = renderHook(useCardPropertyFont);

  act(() => result.current.commit(14));
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1));
  act(() => result.current.change(17));
  await act(async () => acknowledge());
  expect(result.current.size).toBe(17);
  act(() => result.current.commit(17));
  await waitFor(() => expect(result.current.size).toBe(14));
  expect(document.documentElement.style.getPropertyValue(variable)).toBe("14px");
});
