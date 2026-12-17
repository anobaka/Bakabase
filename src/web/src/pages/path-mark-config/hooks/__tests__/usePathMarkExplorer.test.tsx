import type { ReactElement, ComponentProps } from "react";
import type { ExplorerEntry } from "@/components/FileExplorer";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type PathMarkInspector from "../../components/PathMarkInspector";

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePathMarkExplorer } from "../usePathMarkExplorer";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";
import { toast } from "@/components/bakaui";
import { usePathMarksStore } from "@/stores/pathMarks";

const { portal, add, drop } = vi.hoisted(() => ({ portal: vi.fn(), add: vi.fn(), drop: vi.fn() }));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: portal }),
}));
vi.mock("@/sdk/BApi", () => ({ default: { pathMark: { addPathMark: add } } }));
vi.mock("@/components/bakaui", () => ({ toast: { success: vi.fn(), danger: vi.fn(), warning: vi.fn() } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { name?: string }) => options?.name ?? key,
  }),
}));
vi.mock("../../components/CopyMarks", () => ({ default: () => null }));
vi.mock("../../components/MarkConfigModal", () => ({ default: () => null }));
vi.mock("../../components/DeletePathMarkModal", () => ({ default: () => null }));
vi.mock("../../components/MarkTransferDestination", () => ({ default: () => null }));
vi.mock("../../components/PathMarkInspector", () => ({
  default: () => null,
}));
vi.mock("../../components/ExampleInspector", () => ({default: () => null}));
vi.mock("../useMarkTransfer", () => ({
  copyModifierLabel: () => "Ctrl",
  useMarkTransfer: () => ({
    getMarkDragProps: () => ({ onDragStart: vi.fn() }),
    getPathDropProps: drop,
  }),
}));

const path = "/Media/Works";
const mark = (id: number, at: string, type = PathMarkType.Resource) =>
  ({
    id,
    path: at,
    type,
    priority: 10,
    syncStatus: PathMarkSyncStatus.Synced,
  }) as PathMark;
const entry = (path: string): ExplorerEntry => ({ path, name: path, isDirectory: true });
const inspector = (node: ReactElement) => node.props as ComponentProps<typeof PathMarkInspector>;

beforeEach(() => {
  vi.clearAllMocks();
  usePathMarksStore.setState({ marks: new Map(), deletedMarkIds: new Set() });
});
afterEach(cleanup);

describe("path mark explorer integration", () => {
  it.each([true, undefined])(
    "keeps the host appearance for both editor portals without changing the selected path (%s)",
    (librarySetup) => {
      const existing = mark(7, path);
      const { result } = renderHook(() =>
        usePathMarkExplorer({ allMarks: [existing], librarySetup, onChanged: vi.fn() }),
      );
      const props = inspector(
        result.current.renderInspector({ directory: entry("/other"), selectedEntries: [entry(path)] }),
      );

      props.actions.edit(existing);
      props.add(PathMarkType.Property);
      expect(portal).toHaveBeenCalledTimes(2);
      for (const [, editor] of portal.mock.calls) {
        expect(editor.rootPath).toBe(path);
        expect(editor.librarySetup).toBe(librarySetup);
      }
      expect(portal.mock.calls[0][1].mark).toBe(existing);
      expect(portal.mock.calls[1][1].markType).toBe(PathMarkType.Property);
    },
  );

  it("resolves virtual keys and shows direct live marks only, preserving POSIX case", () => {
    const direct = mark(1, path, PathMarkType.Property);
    const allMarks = [direct, mark(2, "/Media"), mark(3, "/media/Works"), mark(4, path)];
    const resolvePath = ({ path: key }: ExplorerEntry) => (key === "card" ? path : undefined);
    const hooks = renderHook(() =>
      usePathMarkExplorer({ allMarks, resolvePath, onChanged: vi.fn() }),
    );
    act(() => {
      usePathMarksStore
        .getState()
        .updateMark({ ...direct, property: { name: "Artist" } } as PathMark);
      usePathMarksStore.getState().removeMark(4);
    });
    const explorer = hooks.result.current;
    expect(explorer.getEntryBadges(entry("card"))).toMatchObject([
      { id: 1, label: "Artist", onDragStart: expect.any(Function) },
    ]);
    expect(explorer.getEntryBadges(entry("synthetic root"))).toEqual([]);
    explorer.getEntryDropProps(entry("card"));
    explorer.getEntryDropProps(entry("synthetic root"));
    expect(drop.mock.calls).toEqual([[path]]);
    const directory = entry("card");
    const props = inspector(explorer.renderInspector({ selectedEntries: [], directory }));
    expect(props.marks.map((rule) => rule.id)).toEqual([1]);
    expect(props.items).toEqual([{ entry: directory, path }]);
  });

  it("tracks each saved mark independently in both the row and inspector across live updates", () => {
    const a = { ...mark(1, path), syncStatus: PathMarkSyncStatus.Pending };
    const b = mark(2, path);
    const { result } = renderHook(() => usePathMarkExplorer({ allMarks: [a, b], onChanged: vi.fn() }));
    const badges = () => result.current.getEntryBadges(entry(path));
    const details = () => {
      const props = inspector(result.current.renderInspector({ selectedEntries: [entry(path)] }));

      return props.marks.map(props.actions.describe);
    };

    expect(badges()[0].pending).toBeUndefined();
    expect(badges()[0].syncStatus).toEqual({ state: "pending", label: "pathMarkConfig.action.pendingSync" });
    expect(details()[0].syncStatus).toEqual(badges()[0].syncStatus);
    act(() => usePathMarksStore.getState().updateMark({ ...a, syncStatus: PathMarkSyncStatus.Syncing }));
    expect(badges()[0].syncStatus?.state).toBe("syncing");
    expect(details()[0].syncStatus?.state).toBe("syncing");
    expect(badges()[1].syncStatus).toBeUndefined();
    expect(details()[1].syncStatus).toBeUndefined();
    act(() => {
      usePathMarksStore.getState().updateMark({ ...a, syncStatus: PathMarkSyncStatus.Failed, syncError: "offline" });
    });
    expect(badges()[0].syncStatus?.state).toBe("failed");
    expect(badges()[0].title).toContain("offline");
    expect(badges()[0].title).toContain("common.label.resource");
    act(() => usePathMarksStore.getState().updateMark({ ...a, syncStatus: PathMarkSyncStatus.Synced }));
    expect(badges()[0].syncStatus).toBeUndefined();
    expect(details()[0].syncStatus).toBeUndefined();
  });

  it("keeps the editor open and shows a translated warning on duplicate creation", async () => {
    const onChanged = vi.fn();
    const {result} = renderHook(() => usePathMarkExplorer({ allMarks: [], onChanged }));
    const props = inspector(result.current.renderInspector({ selectedEntries: [entry("/A")] }));
    props.add(PathMarkType.Resource);
    add.mockResolvedValueOnce({code:409});
    expect(await portal.mock.calls[0][1].onSave({ type: PathMarkType.Resource })).toBe(false);
    expect(toast.warning).toHaveBeenCalledWith("pathMarkConfig.error.duplicate");
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("uses selected targets for batch additions and retries only failed targets", async () => {
    const onChanged = vi.fn();
    const { result } = renderHook(() => usePathMarkExplorer({ allMarks: [], onChanged }));
    const selectedEntries = [entry("/A"), entry("/B")];
    const props = inspector(
      result.current.renderInspector({ directory: entry("/other"), selectedEntries }),
    );
    expect(props.items.map((item) => item.path)).toEqual(["/A", "/B"]);
    props.add(PathMarkType.Resource);
    const editor = portal.mock.calls[0][1];
    expect(editor.rootPaths).toEqual(["/A", "/B"]);
    add.mockResolvedValueOnce({ code: 0 }).mockResolvedValueOnce({ code: 1, message: "busy" });
    await expect(editor.onSave({ type: PathMarkType.Resource })).rejects.toThrow("busy");
    add.mockResolvedValueOnce({ code: 0 });
    await editor.onSave({ type: PathMarkType.Resource });
    expect(add.mock.calls.map(([rule]) => rule.path)).toEqual(["/A", "/B", "/B"]);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });
});
