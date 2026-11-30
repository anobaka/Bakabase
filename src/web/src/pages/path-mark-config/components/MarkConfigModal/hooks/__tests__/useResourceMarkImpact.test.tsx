import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useResourceMarkImpact } from "../useResourceMarkImpact";

const { preview } = vi.hoisted(() => ({ preview: vi.fn() }));

vi.mock("@/sdk/BApi", () => ({ default: { pathMark: { previewResourceMarkChange: preview } } }));

describe("resource rule edit impact", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    preview.mockReset();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("only permits selecting records from the latest draft and ignores stale async responses", async () => {
    let finishFirst!: (value: unknown) => void;

    preview
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
      )
      .mockResolvedValueOnce({
        code: 0,
        data: { revision: "new", retired: [{ id: 9, path: "/library/film", protected: true }] },
      });
    const { result, rerender } = renderHook(({ config }) => useResourceMarkImpact(10, config), {
      initialProps: { config: "old" },
    });

    await act(() => vi.advanceTimersByTimeAsync(300));
    rerender({ config: "new" });
    expect(result.current.data).toBeUndefined();
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(result.current.data?.revision).toBe("new");
    await act(async () => {
      finishFirst({ code: 0, data: { revision: "old", retired: [] } });
    });
    expect(result.current.data?.revision).toBe("new");
    rerender({ config: "another draft" });
    expect(result.current.data).toBeUndefined();
  });
});
