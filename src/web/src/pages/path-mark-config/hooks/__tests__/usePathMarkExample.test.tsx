import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePathMarkExample } from "../usePathMarkExample";

import { PathMarkType } from "@/sdk/constants";

const { preview, save, warn } = vi.hoisted(() => ({
  preview: vi.fn(),
  save: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("@/sdk/BApi", () => ({
  default: { pathMark: { previewPathMarkExample: preview, applyPathMarkExample: save } },
}));
vi.mock("@/components/bakaui", () => ({
  toast: { success: vi.fn(), warning: warn, danger: vi.fn() },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const path = "/Art/Series/Work";
const matches = [path, "/Art/Other/Book"];
const previewData = (
  items: { path: string; existingSourceIds?: number[]; directExists?: boolean }[],
  layerRuleExists = false,
) => ({
  matches: items.map((item) => ({ existingSourceIds: [], directExists: false, ...item })),
  layerRuleExists,
  revision: "preview",
});
const exampleMark = {
  id: 42,
  path,
  type: PathMarkType.Resource,
  configJson: '{"MatchMode":2,"Regex":"^Book"}',
  priority: 31,
  expiresInSeconds: 700,
} as PathMark;

beforeEach(() => {
  vi.clearAllMocks();
  preview.mockResolvedValue({ code: 0, data: previewData(matches.map((path) => ({ path }))) });
  save.mockResolvedValue({
    code: 0,
    data: { createdCount: 1, skippedCount: 0, previewChanged: false },
  });
});
afterEach(cleanup);

describe("mark by example inspector", () => {
  it("keeps an explicit layer rule on the chosen ancestor when preview responses arrive out of order", async () => {
    let resolveFirst!: (value: unknown) => void;

    preview.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );
    const onChanged = vi.fn();
    const { result } = renderHook(() => usePathMarkExample(onChanged));

    act(() => result.current.start(path, () => false));
    const firstSignal = preview.mock.calls[0][1].signal;

    act(() => result.current.choose(result.current.sample!.candidates[1]));
    expect(firstSignal.aborted).toBe(true);
    await waitFor(() => expect(result.current.count).toBe(2));
    await act(async () => resolveFirst({ code: 0, data: [{ path: "/stale" }] }));
    expect([...result.current.preview!.paths.keys()]).toEqual(matches);
    act(() => result.current.setLayerRule(true));
    await act(async () => result.current.save());
    const rule = preview.mock.calls[1][0];

    expect(rule).toMatchObject({ rootPath: "/Art", samplePath: path });
    expect(save).toHaveBeenCalledWith(
      { matchedPaths: matches, revision: "preview", createLayerRule: true, sources: [] },
      { rootPath: "/Art", samplePath: path },
      expect.anything(),
    );
    expect(result.current.sample).toBeUndefined();
    expect(onChanged).toHaveBeenCalledOnce();
  });

  it("targets every match once, not just the five preview rows", async () => {
    const paths = [path, ...Array.from({ length: 36 }, (_, i) => path + i)];

    preview.mockResolvedValueOnce({
      code: 0,
      data: previewData([...paths, path + "/"].map((path) => ({ path }))),
    });
    const { result } = renderHook(() => usePathMarkExample(vi.fn()));

    act(() => result.current.start(path, () => false));
    await waitFor(() => expect(result.current.count).toBe(paths.length));
    await act(async () => {
      await Promise.all([result.current.save(), result.current.save()]);
    });
    expect(save).toHaveBeenCalledExactlyOnceWith(
      { matchedPaths: paths, revision: "preview", createLayerRule: false, sources: [] },
      { rootPath: "/Art/Series", samplePath: path },
      expect.anything(),
    );
  });

  it("copies selected saved marks, skipping the sample and rejecting an empty selection", async () => {
    const { result } = renderHook(() => usePathMarkExample(vi.fn()));

    act(() =>
      result.current.start(path, (p) => p === "/Art", [exampleMark, { ...exampleMark, id: 43 }]),
    );
    await waitFor(() => expect(result.current.count).toBe(1));
    expect(result.current.copying).toBe(true);
    act(() => result.current.setSelected([]));
    await act(async () => result.current.save());
    expect(save).not.toHaveBeenCalled();
    act(() => result.current.setSelected([42]));
    await act(async () => result.current.save());
    expect(save).toHaveBeenCalledExactlyOnceWith(
      {
        matchedPaths: matches,
        revision: "preview",
        createLayerRule: false,
        sources: [
          {
            id: 42,
            type: PathMarkType.Resource,
            configJson: exampleMark.configJson,
            priority: 31,
            expiresInSeconds: 700,
          },
        ],
      },
      { rootPath: "/Art", samplePath: path },
      expect.anything(),
    );
  });

  it("distinguishes existing copies and previews a layer rule on its actual parent only", async () => {
    preview.mockResolvedValueOnce({
      code: 0,
      data: previewData([
        { path },
        { path: matches[1], existingSourceIds: [42] },
        { path: "/Art/New" },
      ]),
    });
    const { result } = renderHook(() => usePathMarkExample(vi.fn()));

    act(() => result.current.start(path, () => false, [exampleMark]));
    await waitFor(() => expect(result.current.count).toBe(1));
    expect(result.current.plans.has(path)).toBe(false);
    expect(result.current.plans.get(matches[1])).toEqual([{ source: exampleMark, existing: true }]);
    expect(result.current.plans.get("/Art/New")).toEqual([
      { source: exampleMark, existing: false },
    ]);
    act(() => result.current.setLayerRule(true));
    expect([...result.current.plans]).toEqual([["/Art/Series", [{ existing: false }]]]);
  });

  it("disables creation when all direct targets and the layer rule are duplicates", async () => {
    preview.mockResolvedValueOnce({
      code: 0,
      data: previewData([{ path, directExists: true }], true),
    });
    const { result } = renderHook(() => usePathMarkExample(vi.fn()));

    act(() => result.current.start(path, () => false));
    await waitFor(() => expect(result.current.preview).toBeDefined());
    expect(result.current.canSave).toBe(false);
    act(() => result.current.setLayerRule(true));
    expect(result.current.canSave).toBe(false);
  });

  it.each([{ data: [] }, { data: [{ path: "/Art/Other/Book" }] }, { data: [{ path }] }])(
    "does not copy when the preview has no valid targets (%j)",
    async ({ data }) => {
      preview.mockResolvedValueOnce({ code: 0, data: previewData(data) });
      const { result } = renderHook(() => usePathMarkExample(vi.fn()));

      act(() => result.current.start(path, () => false, [exampleMark]));
      await waitFor(() => expect(result.current.preview).toBeDefined());
      expect(result.current.canSave).toBeFalsy();
      await act(async () => result.current.save());
      expect(save).not.toHaveBeenCalled();
    },
  );
});
