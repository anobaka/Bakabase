import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePathMarkExample } from "../usePathMarkExample";
import { PathFilterFsType, PathMarkType, PathMatchMode } from "@/sdk/constants";

const { preview, save } = vi.hoisted(() => ({ preview: vi.fn(), save: vi.fn() }));
vi.mock("@/sdk/BApi", () => ({
  default: { pathMark: { previewPathMarkMatchedPaths: preview, addPathMark: save } },
}));
vi.mock("@/components/bakaui", () => ({ toast: { success: vi.fn() } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

describe("mark by example inspector", () => {
  it("keeps preview highlights and the saved rule on the chosen ancestor when responses arrive out of order", async () => {
    let resolveFirst!: (value: unknown) => void;
    preview
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce({
        code: 0,
        data: [{ path: "/Art/Series/Work" }, { path: "/Art/Other/Book" }],
      });
    save.mockResolvedValueOnce({ code: 0 });
    const onChanged = vi.fn();
    const { result } = renderHook(() => usePathMarkExample(onChanged));
    act(() => result.current.start("/Art/Series/Work", () => false));
    const firstSignal = preview.mock.calls[0][1].signal;
    act(() => result.current.choose(result.current.sample!.candidates[1]));
    expect(firstSignal.aborted).toBe(true);
    await waitFor(() => expect(result.current.preview?.count).toBe(2));
    await act(async () => resolveFirst({ code: 0, data: [{ path: "/stale" }] }));
    expect([...result.current.preview!.paths]).toEqual(["/Art/Series/Work", "/Art/Other/Book"]);
    await act(async () => result.current.save());
    const rule = save.mock.calls[0][0];
    expect(rule).toMatchObject({ path: "/Art", type: PathMarkType.Resource });
    expect(JSON.parse(rule.configJson)).toEqual({
      matchMode: PathMatchMode.Layer,
      layer: 2,
      fsTypeFilter: PathFilterFsType.Directory,
    });
    expect(result.current.sample).toBeUndefined();
    expect(onChanged).toHaveBeenCalledOnce();
  });
});
