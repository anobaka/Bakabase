import type { DragEvent } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useMarkTransfer } from "../useMarkTransfer";
import { markPathKey } from "../../utils/markPathKey";
import { PathMarkSyncStatus, PathMarkTransferResult, PathMarkType } from "@/sdk/constants";

const { request, notice } = vi.hoisted(() => ({ request: vi.fn(), notice: vi.fn() }));
vi.mock("@/sdk/BApi", () => ({ default: { pathMark: { transferPathMark: request } } }));
vi.mock("@/components/bakaui", () => ({ toast: { success: notice, danger: notice, warning: notice } }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const mark = {
  id: 42, path: "/media/A", type: PathMarkType.Resource, priority: 0, configJson: "{}",
  syncStatus: PathMarkSyncStatus.Synced, isDeleted: false,
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
};
const changed = vi.fn();
function setup() {
  return renderHook(() => useMarkTransfer({ allMarks: [mark], onChanged: changed })).result.current;
}
function event() {
  const data = new Map<string, string>();
  return {
    ctrlKey: false, metaKey: false,
    stopPropagation: vi.fn(), preventDefault: vi.fn(),
    dataTransfer: {
      setData: (key: string, value: string) => data.set(key, value),
      getData: (key: string) => data.get(key),
      get types() { return [...data.keys()]; },
    },
  } as unknown as DragEvent<HTMLElement>;
}
beforeEach(() => { vi.clearAllMocks(); request.mockResolvedValue({ code: 0, data: PathMarkTransferResult.Applied }); });

it.each([[false, false], [true, false], [false, true]])("uses the modifier held at drop (Ctrl %s, Meta %s)", async (ctrlKey, metaKey) => {
  const transfer = setup();
  const drag = event();
  const target = transfer.getPathDropProps("/media/B");
  transfer.getMarkDragProps(mark).onDragStart!(drag);
  target.onDragOver(drag);
  expect(drag.dataTransfer.dropEffect).toBe("move");
  const modified = { ...drag, ctrlKey, metaKey };
  target.onDragOver(modified);
  expect(drag.dataTransfer.dropEffect).toBe(ctrlKey || metaKey ? "copy" : "move");
  target.onDrop(modified);
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(request).toHaveBeenCalledWith(42, { sourcePath: "/media/A", destinationPath: "/media/B", copy: ctrlKey || metaKey }, expect.anything());
});

it("ignores file drags, stale drag events and requests for the same path", async () => {
  const transfer = setup();
  const external = event();
  external.dataTransfer.setData("text/plain", "42");
  const target = transfer.getPathDropProps("/media/B");
  target.onDragOver(external); target.onDrop(external);
  expect(external.preventDefault).not.toHaveBeenCalled();
  const drag = event();
  const handlers = transfer.getMarkDragProps(mark);
  handlers.onDragStart!(drag); handlers.onDragEnd!(); target.onDrop(drag);
  expect(await transfer.transferMark(mark, "/media/A/", "move")).toBe(false);
  expect(request).not.toHaveBeenCalled();
  expect(markPathKey("/media/A")).not.toBe(markPathKey("/media/a"));
  expect(markPathKey("/media/X\\Y")).not.toBe(markPathKey("/media/X/Y"));
  expect(markPathKey("C:\\Album\\")).toEqual(markPathKey("c:/album"));
  expect(markPathKey("//NAS/Photos/")).toEqual(markPathKey("\\\\nas\\photos"));
});

it("coalesces repeat drops and allows retry after a transport failure", async () => {
  const transfer = setup();
  let fail!: (error: Error) => void;
  request.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
  const pending = transfer.transferMark(mark, "/media/B", "move");
  expect(await transfer.transferMark(mark, "/media/B", "move")).toBe(false);
  fail(new Error("offline"));
  await act(async () => expect(await pending).toBe(false));
  expect(request).toHaveBeenCalledTimes(1);
  expect(await transfer.transferMark(mark, "/media/B", "move")).toBe(true);
});
