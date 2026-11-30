import type { ReactNode } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DeletePathMarkModal from "../DeletePathMarkModal";

import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const api = vi.hoisted(() => ({ remove: vi.fn(), get: vi.fn(), sync: vi.fn() }));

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
    footer,
  }: {
    children: ReactNode;
    onOk: () => unknown;
    footer: { okProps: { children: ReactNode } };
  }) => (
    <section>
      {children}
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

  it("defaults to keeping the records and shows the confirmed deletion", async () => {
    renderRule();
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
    fireEvent.click(screen.getByRole("checkbox"));
    await act(async () => {
      fireEvent.click(screen.getByText("common.action.delete"));
    });
    expect(api.remove).toHaveBeenCalledWith(7, { removeEffects: true });
    expect(screen.getByRole("status").textContent).toBe("resourceRule.pendingDelete");
    await act(async () => {
      fireEvent.click(screen.getByText("pathMarkConfig.action.syncNow"));
    });
    expect(api.sync).toHaveBeenCalledWith([7]);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByRole("status").textContent).toBe("resourceRule.deletedWithEffects");
  });
});
