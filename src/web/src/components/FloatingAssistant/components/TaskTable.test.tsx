import type { BTask } from "@/core/models/BTask";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TaskTable } from "./TaskTable";

import { BTaskResourceType, BTaskStatus, BTaskType } from "@/sdk/constants";

const api = vi.hoisted(() => ({
  startBackgroundTask: vi.fn(),
  pauseBackgroundTask: vi.fn(),
  resumeBackgroundTask: vi.fn(),
  stopBackgroundTask: vi.fn(),
  cleanBackgroundTask: vi.fn(),
}));
const effects = vi.hoisted(() => ({
  portal: vi.fn(),
  open: vi.fn(),
  cancel: vi.fn(),
  refresh: vi.fn(),
  success: vi.fn(),
  danger: vi.fn(),
}));

vi.mock("@/sdk/BApi", () => ({ default: { backgroundTask: api } }));
vi.mock("@/components/ResourceMovePanel/api", () => ({ cancelResourceMoveBatch: effects.cancel }));
vi.mock("@/stores/resourceMovePanel", () => ({
  openMovePanel: effects.open,
  refreshMovePanel: effects.refresh,
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: effects.portal }),
}));
vi.mock("@/components/bakaui", async () => ({
  ...(await import("@heroui/react")),
  toast: { success: effects.success, danger: effects.danger },
}));

function task(id: string, status: BTaskStatus, extra: Partial<BTask> = {}): BTask {
  return {
    id,
    name: id,
    status,
    createdAt: "2026-12-17T12:00:00Z",
    type: BTaskType.Decompress,
    isPersistent: false,
    resourceType: BTaskResourceType.Any,
    ...extra,
  };
}

function Location() {
  return <output>{useLocation().pathname}</output>;
}

function show(tasks: BTask[]) {
  return render(
    <MemoryRouter>
      <TaskTable tasks={tasks} />
      <Location />
    </MemoryRouter>,
  );
}

const row = (name: string) => within(screen.getByTitle(name).closest("tr")!);
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("compact background tasks", () => {
  it("keeps both filters independent, the original counts and task order", () => {
    show([
      task("waiting", BTaskStatus.NotStarted),
      task("active", BTaskStatus.Running, { percentage: 46, type: BTaskType.CopyFiles }),
      task("done", BTaskStatus.Completed, { percentage: 100 }),
      task("aborted", BTaskStatus.Cancelled),
    ]);
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("aborted");
    expect(row("active").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "46");
    expect(row("active").getByText("backgroundTask.status.running")).toHaveClass("bk-chip");
    expect(row("done").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    const copy = button("floatingAssistant.taskType.copyFiles");

    expect(copy).toHaveClass("bk-btn");
    fireEvent.click(copy);
    expect(copy).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("floatingAssistant.status.failed (1)"));
    expect(screen.getByText("floatingAssistant.empty.noTasksMatchFilter")).toBeInTheDocument();
    fireEvent.click(button("floatingAssistant.taskType.all"));
    expect(screen.getByTitle("aborted")).toBeInTheDocument();
    expect(screen.queryByTitle("active")).not.toBeInTheDocument();
    fireEvent.click(button("floatingAssistant.status.pending (1)"));
    expect(screen.getByTitle("waiting")).toBeInTheDocument();
    fireEvent.click(button("common.label.all (4)"));
    expect(screen.getAllByRole("progressbar")).toHaveLength(4);
  });

  it("retains the transition states without offering duplicate pause or resume actions", () => {
    show([
      task("pausing", BTaskStatus.Pausing),
      task("resuming", BTaskStatus.Resuming),
      task("cancelling", BTaskStatus.Cancelling),
    ]);
    fireEvent.click(button("floatingAssistant.status.running (3)"));
    for (const id of ["pausing", "resuming", "cancelling"]) {
      expect(row(id).getByText("backgroundTask.status." + id)).toBeInTheDocument();
      expect(row(id).queryByRole("button", { name: "common.action.pause" })).toBeNull();
      expect(row(id).queryByRole("button", { name: "common.action.resume" })).toBeNull();
    }
    expect(screen.getAllByRole("button", { name: "common.action.stop" })).toHaveLength(2);
    expect(row("cancelling").queryByRole("button")).toBeNull();
  });

  it("starts scheduled tasks, pauses and resumes with the correct ID", async () => {
    show([
      task("scheduled", BTaskStatus.NotStarted, { isPersistent: true }),
      task("copy", BTaskStatus.Running),
      task("extract", BTaskStatus.Paused),
    ]);
    fireEvent.click(button("common.action.start"));
    fireEvent.click(button("common.action.pause"));
    fireEvent.click(button("common.action.resume"));
    await waitFor(() => expect(effects.success).toHaveBeenCalledTimes(3));
    expect(api.startBackgroundTask).toHaveBeenCalledWith("scheduled");
    expect(api.pauseBackgroundTask).toHaveBeenCalledWith("copy");
    expect(api.resumeBackgroundTask).toHaveBeenCalledWith("extract");
    expect(effects.portal).not.toHaveBeenCalled();
  });

  it("requires confirmation to interrupt an ordinary task or leave for settings", async () => {
    show([
      task("scheduled", BTaskStatus.Running, {
        isPersistent: true,
        messageOnInterruption: "Interrupted files must be retried",
      }),
    ]);
    fireEvent.click(button("common.action.stop"));
    const stop = effects.portal.mock.calls[0][1];

    expect(stop.children).toBe("Interrupted files must be retried");
    expect(api.stopBackgroundTask).not.toHaveBeenCalled();
    await act(async () => stop.onOk());
    expect(api.stopBackgroundTask).toHaveBeenCalledWith("scheduled");
    fireEvent.click(button("common.action.configure"));
    expect(screen.queryByText("/background-task")).toBeNull();
    act(() => effects.portal.mock.calls[1][1].onOk());
    expect(await screen.findByText("/background-task")).toBeInTheDocument();
  });

  it("opens the move panel and stops the batch at a resource boundary", async () => {
    show([
      task("MoveResources:sample", BTaskStatus.WaitingForInput, {
        type: BTaskType.MoveResources,
      }),
    ]);
    expect(screen.getByText("resourceMove.panel.waitingForInput")).toBeInTheDocument();
    fireEvent.click(button("resourceMove.panel.open"));
    expect(effects.open).toHaveBeenCalledTimes(1);
    fireEvent.click(button("resourceMove.panel.stopAtBoundary"));
    expect(effects.cancel).toHaveBeenCalledWith("sample");
    await waitFor(() => expect(effects.refresh).toHaveBeenCalledTimes(1));
    expect(api.stopBackgroundTask).not.toHaveBeenCalled();
    expect(effects.portal).not.toHaveBeenCalled();
  });

  it("keeps failure details and cleans only the selected one-off task after fading", () => {
    show([
      task("failed", BTaskStatus.Error, { briefError: "Short", error: "Full details" }),
      task("kept", BTaskStatus.Completed, { isPersistent: true }),
    ]);
    expect(row("failed").getByText("Short")).toBeInTheDocument();
    fireEvent.click(button("backgroundTask.status.error"));
    render(effects.portal.mock.calls[0][1].children);
    expect(screen.getByText("Full details")).toBeInTheDocument();
    expect(button("common.action.copy")).toHaveClass("bk-btn");
    fireEvent.click(button("floatingAssistant.tip.removeFromList"));
    expect(api.cleanBackgroundTask).not.toHaveBeenCalled();
    const fade = new Event("transitionend", { bubbles: true });

    Object.defineProperty(fade, "propertyName", { value: "opacity" });
    fireEvent(screen.getByTitle("failed").closest("tr")!, fade);
    expect(api.cleanBackgroundTask).toHaveBeenCalledWith("failed");
  });

  it("keeps loading local to a task and restores controls after a failed request", async () => {
    let reject!: (cause: Error) => void;

    api.pauseBackgroundTask.mockReturnValueOnce(
      new Promise((_, failure) => {
        reject = failure;
      }),
    );
    show([task("first", BTaskStatus.Running), task("second", BTaskStatus.Running)]);
    const pause = (id: string) => row(id).getByRole("button", { name: "common.action.pause" });

    fireEvent.click(pause("first"));
    expect(pause("first")).toHaveAttribute("aria-busy", "true");
    expect(pause("second")).not.toHaveAttribute("aria-busy", "true");
    await act(async () => reject(new Error("cannot pause")));
    await waitFor(() => expect(pause("first")).not.toHaveAttribute("aria-busy", "true"));
    expect(effects.danger).toHaveBeenCalledWith({ title: "first: cannot pause" });
  });

  it("keeps a scheduled task's next-run hint separate from the progress fallback", () => {
    show([
      task("daily", BTaskStatus.NotStarted, {
        isPersistent: true,
        nextTimeStartAt: "2026-12-31T08:15:00",
        process: "Reading metadata",
      }),
    ]);
    expect(screen.getByText("08:15")).toBeInTheDocument();
    expect(screen.getByText("Reading metadata")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(screen.queryByRole("group", { name: "common.label.type" })).toBeNull();
    expect(screen.getByRole("group", { name: "common.label.status" })).toBeInTheDocument();
  });

  it("keeps keyboard navigation on the selected row when tasks share columns", async () => {
    show([task("one", BTaskStatus.Running), task("two", BTaskStatus.Paused)]);
    const first = screen.getByTitle("one").closest("tr")!;

    act(() => first.focus());
    fireEvent.keyDown(first, { key: "ArrowRight", code: "ArrowRight" });
    await waitFor(() => expect(first.querySelector("td")).toHaveFocus());
  });

  it("shows an empty task list without controls", () => {
    show([]);
    expect(screen.getByText("floatingAssistant.empty.noBackgroundTask")).toBeInTheDocument();
    expect(screen.queryByRole("grid")).toBeNull();
  });

  it("leaves scheduling and running-first order with the full settings page", () => {
    const { container } = render(
      <MemoryRouter>
        <TaskTable
          presentation="page"
          renderSchedule={(item) => <span>schedule-{item.id}</span>}
          tasks={[
            task("after", BTaskStatus.Completed, { isPersistent: true }),
            task("now", BTaskStatus.Running),
          ]}
        />
      </MemoryRouter>,
    );

    expect(container.querySelector(".bk-task-table")).toBeNull();
    expect(container.querySelector(".background-task-table-scroll")).not.toBeNull();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("now");
    expect(row("after").getByText("schedule-after")).toBeInTheDocument();
    expect(row("after").queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.action.configure" })).toBeNull();
  });
});
