import type { ReactNode } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DeletePathMarkModal from "../DeletePathMarkModal";

import DeleteMarksConfirmationModal from "@/pages/path-marks/components/DeleteMarksConfirmationModal";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const api = vi.hoisted(() => ({ remove: vi.fn(), get: vi.fn(), sync: vi.fn() }));

vi.mock("../../components/PathMarkChip", () => ({ default: () => null }));
vi.mock("@/sdk/BApi", () => ({
  default: {
    pathMark: { softDeletePathMark: api.remove, getPathMark: api.get, startPathMarkSync: api.sync },
  },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("../MarkConfigModal/hooks/useResourceMarkImpact", () => ({
  useResourceMarkImpact: () => ({ data: { coverageKnown: true, retired: [] } }),
}));
vi.mock("@/components/bakaui", () => ({
  Modal: ({
    children,
    onOk,
    onClose,
    footer,
  }: {
    children: ReactNode;
    onOk: () => unknown;
    onClose?: () => void;
    footer: { okProps: { children: ReactNode } };
  }) => (
    <section>
      {children}
      {onClose && <button onClick={onClose}>cancel</button>}
      <button onClick={onOk}>{footer.okProps.children}</button>
    </section>
  ),
  Checkbox: ({
    children,
    isSelected,
    onValueChange,
  }: {
    children: ReactNode;
    isSelected: boolean;
    onValueChange: (checked: boolean) => void;
  }) => (
    <label>
      <input
        checked={isSelected}
        type="checkbox"
        onChange={(e) => onValueChange(e.target.checked)}
      />
      {children}
    </label>
  ),
  Button: ({ children, onPress }: { children: ReactNode; onPress: () => unknown }) => (
    <button onClick={onPress}>{children}</button>
  ),
  toast: { danger: vi.fn() },
}));

describe("deleting a path mark", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    api.remove.mockResolvedValue({ code: 0 });
    api.sync.mockResolvedValue({ code: 0 });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  const renderRule = () =>
    render(
      <DeletePathMarkModal
        mark={{ id: 7, path: "/movies", type: PathMarkType.Resource } as PathMark}
        onChanged={vi.fn()}
      />,
    );

  it("allows keeping records without the second confirmation", async () => {
    renderRule();
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => {
      fireEvent.click(screen.getByText("common.action.delete"));
    });
    expect(api.remove).toHaveBeenCalledWith(7, { removeEffects: false });
    expect(screen.getByRole("status").textContent).toBe("resourceRule.deletedOnly");
    expect(api.get).not.toHaveBeenCalled();
  });
  it("keeps cleanup pending after submission and shows completion only after the server finalizes deletion", async () => {
    api.get
      .mockResolvedValueOnce({ code: 0, data: { syncStatus: PathMarkSyncStatus.PendingDelete } })
      .mockResolvedValueOnce({ code: 0, data: null });
    renderRule();
    fireEvent.click(screen.getByText("common.action.delete"));
    expect(api.remove).not.toHaveBeenCalled();
    expect(screen.getByText("pathMarkConfig.confirm.permanentBody")).toBeTruthy();
    expect(screen.getByText("pathMarkConfig.confirm.filesKept")).toBeTruthy();
    fireEvent.click(screen.getByText("cancel"));
    expect(api.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("common.action.delete"));
    await act(async () => {
      fireEvent.click(screen.getByText("pathMarkConfig.confirm.permanentAction"));
    });
    expect(api.remove).toHaveBeenCalledExactlyOnceWith(7, { removeEffects: true });
    expect(screen.getByRole("status").textContent).toBe("resourceRule.pendingDelete");
    await act(async () => {
      fireEvent.click(screen.getByText("pathMarkConfig.action.syncNow"));
    });
    expect(api.sync).toHaveBeenCalledWith([7]);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole("status").textContent).toBe("resourceRule.deletedWithEffects");
  });

  it.each([
    [PathMarkType.Property, "cleanupProperty"],
    [PathMarkType.MediaLibrary, "cleanupLibrary"],
  ] as const)(
    "defaults to removing effects for type %i, and stops polling if the mark was restored",
    async (type, key) => {
      api.get.mockResolvedValue({
        code: 0,
        data: { isDeleted: false, syncStatus: PathMarkSyncStatus.Pending },
      });
      render(
        <DeletePathMarkModal
          mark={{ id: 7, path: "/books", type } as PathMark}
          onChanged={vi.fn()}
        />,
      );
      expect(screen.getByText("pathMarkConfig.confirm." + key)).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByText("common.action.delete"));
      });
      expect(api.remove).toHaveBeenCalledExactlyOnceWith(7, { removeEffects: true });
      expect(screen.getByRole("status").textContent).toBe("pathMarkConfig.confirm.restored");
      await act(() => vi.advanceTimersByTimeAsync(4000));
      expect(api.get).toHaveBeenCalledOnce();
    },
  );

  it("requires a second confirmation for included child resources and respects per-type choices", async () => {
    const confirm = vi.fn();

    render(
      <DeleteMarksConfirmationModal
        childPaths={[
          { path: "/books/one", marks: [{ id: 2, type: PathMarkType.Resource } as PathMark] },
        ]}
        marks={[{ id: 1, type: PathMarkType.Property } as PathMark]}
        path="/books"
        onConfirm={confirm}
      />,
    );
    expect(screen.queryByText("pathMarkConfig.confirm.cleanupResource")).toBeNull();
    fireEvent.click(screen.getByText("pathMarks.checkbox.alsoDeleteChildMarks"));
    fireEvent.click(screen.getByText("pathMarkConfig.confirm.cleanupProperty"));
    fireEvent.click(screen.getByText("common.action.delete"));
    expect(confirm).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByText("pathMarkConfig.confirm.permanentAction"));
    });
    expect(confirm).toHaveBeenCalledExactlyOnceWith(true, new Set([PathMarkType.Resource]));
  });
});
