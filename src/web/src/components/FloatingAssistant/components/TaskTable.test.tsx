import type { BTask } from "@/core/models/BTask";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatCountdown,
  formatElapsedDuration,
  formatRemainingDuration,
} from "../hooks/useTaskTimingSimulation";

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

const taskItem = (id: string) =>
  within(document.querySelector(`[data-task-id="${id}"]`) as HTMLElement);
const pageRow = (name: string) => within(screen.getByTitle(name).closest("tr")!);
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("compact layered background tasks", () => {
  it("groups focus cards above compact history/scheduled rows and keeps filters independent", () => {
    show([
      task("waiting", BTaskStatus.NotStarted),
      task("active", BTaskStatus.Running, {
        percentage: 46,
        type: BTaskType.CopyFiles,
        description: "Copying media",
      }),
      task("done", BTaskStatus.Completed, { percentage: 100 }),
      task("aborted", BTaskStatus.Cancelled),
    ]);

    expect(taskItem("active").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "46");
    expect(taskItem("active").getByText("backgroundTask.status.running")).toHaveClass("bk-chip");
    expect(taskItem("active").getByText("Copying media")).toBeInTheDocument();
    // Completed history renders as a compact row without a progress bar.
    expect(taskItem("done").queryByRole("progressbar")).toBeNull();

    const copy = button("floatingAssistant.taskType.copyFiles");

    expect(copy).toHaveClass("bk-btn");
    fireEvent.click(copy);
    expect(copy).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(button("floatingAssistant.status.failed 1"));
    expect(screen.getByText("floatingAssistant.empty.noTasksMatchFilter")).toBeInTheDocument();
    fireEvent.click(button("floatingAssistant.taskType.all"));
    expect(screen.getByTitle("aborted")).toBeInTheDocument();
    expect(screen.queryByTitle("active")).not.toBeInTheDocument();
    fireEvent.click(button("floatingAssistant.filter.active 2"));
    expect(screen.getByTitle("active")).toBeInTheDocument();
    expect(screen.getByTitle("waiting")).toBeInTheDocument();
    fireEvent.click(button("common.label.all 4"));
    expect(screen.getByTitle("done")).toBeInTheDocument();
  });

  it("auto-collapses 7+ scheduled persistent tasks when active cards exist and expands on demand", () => {
    const persistentTasks = Array.from({ length: 10 }, (_, idx) =>
      task(`sched-${idx}`, BTaskStatus.NotStarted, {
        isPersistent: true,
        description: `Scheduled description ${idx}`,
        nextTimeStartAt: `2026-12-31T08:${String(10 + idx).padStart(2, "0")}:00`,
      }),
    );

    show([
      task("live-job", BTaskStatus.Running, { percentage: 35, process: "Scanning files" }),
      ...persistentTasks,
    ]);

    // Active focus card is visible while the 10 scheduled rows start collapsed.
    expect(screen.getByTitle("live-job")).toBeInTheDocument();
    expect(screen.queryByTitle("sched-0")).toBeNull();

    // Expanding the scheduled section reveals all 10 compact rows.
    const toggle = screen.getByRole("button", { name: /floatingAssistant\.section\.scheduled/ });

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTitle("sched-0")).toBeInTheDocument();
    expect(screen.getByTitle("sched-9")).toBeInTheDocument();

    // Clicking a compact row expands its inline description.
    expect(screen.queryByText("Scheduled description 0")).toBeNull();
    fireEvent.click(screen.getByTitle("sched-0"));
    expect(screen.getByText("Scheduled description 0")).toBeInTheDocument();

    // Quick search filters across tasks cleanly.
    const search = screen.getByRole("searchbox");

    fireEvent.change(search, { target: { value: "sched-7" } });
    expect(screen.getByTitle("sched-7")).toBeInTheDocument();
    expect(screen.queryByTitle("sched-0")).toBeNull();
  });

  it("ticks elapsed up and remaining down every second, including under 60s", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-25T15:00:00Z"));

    show([
      task("live", BTaskStatus.Running, {
        percentage: 70,
        startedAt: "2026-12-25T14:59:10Z",
        elapsed: "00:00:50",
        estimateRemainingTime: "00:00:12",
      }),
    ]);

    expect(screen.getByText("00:50")).toBeInTheDocument();
    expect(screen.getByText("~12s")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(screen.getByText("00:53")).toBeInTheDocument();
    expect(screen.getByText("~9s")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(10000);
    });

    expect(screen.getByText("01:03")).toBeInTheDocument();
    expect(screen.getByText("floatingAssistant.time.finishing")).toBeInTheDocument();
  });

  it("formats durations > 24h and countdowns accurately", () => {
    expect(formatElapsedDuration(26 * 3600_000 + 4 * 60_000 + 9_000)).toBe("26h 04m 09s");
    expect(formatRemainingDuration(45_000, "Finishing")).toBe("~45s");
    expect(formatRemainingDuration(0, "Finishing")).toBe("Finishing");
    const now = new Date("2026-12-25T15:00:00Z").getTime();

    expect(formatCountdown("2026-12-25T15:14:18Z", now, "Due")).toBe("14m 18s");
    expect(formatCountdown("2026-12-25T14:59:00Z", now, "Due")).toBe("Due");
  });

  it("retains the transition states without offering duplicate pause or resume actions", () => {
    show([
      task("pausing", BTaskStatus.Pausing),
      task("resuming", BTaskStatus.Resuming),
      task("cancelling", BTaskStatus.Cancelling),
    ]);
    fireEvent.click(button("floatingAssistant.filter.active 3"));
    for (const id of ["pausing", "resuming", "cancelling"]) {
      expect(taskItem(id).getByText("backgroundTask.status." + id)).toBeInTheDocument();
      expect(taskItem(id).queryByRole("button", { name: "common.action.pause" })).toBeNull();
      expect(taskItem(id).queryByRole("button", { name: "common.action.resume" })).toBeNull();
    }
    expect(screen.getAllByRole("button", { name: "common.action.stop" })).toHaveLength(2);
    expect(taskItem("cancelling").queryByRole("button")).toBeNull();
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
    expect(screen.getAllByText("resourceMove.panel.waitingForInput").length).toBeGreaterThan(0);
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
    expect(taskItem("failed").getByText("Short")).toBeInTheDocument();
    fireEvent.click(button("floatingAssistant.action.viewError"));
    render(effects.portal.mock.calls[0][1].children);
    expect(screen.getByText("Full details")).toBeInTheDocument();
    expect(button("common.action.copy")).toHaveClass("bk-btn");
    fireEvent.click(button("floatingAssistant.tip.removeFromList"));
    expect(api.cleanBackgroundTask).not.toHaveBeenCalled();
    const fade = new Event("transitionend", { bubbles: true });

    Object.defineProperty(fade, "propertyName", { value: "opacity" });
    fireEvent(document.querySelector('[data-task-id="failed"]')!, fade);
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
    const pause = (id: string) => taskItem(id).getByRole("button", { name: "common.action.pause" });

    fireEvent.click(pause("first"));
    expect(pause("first")).toHaveAttribute("aria-busy", "true");
    expect(pause("second")).not.toHaveAttribute("aria-busy", "true");
    await act(async () => reject(new Error("cannot pause")));
    await waitFor(() => expect(pause("first")).not.toHaveAttribute("aria-busy", "true"));
    expect(effects.danger).toHaveBeenCalledWith({ title: "first: cannot pause" });
  });

  it("shows a scheduled task's next-run time and expandable process details in compact view", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T08:00:00"));

    show([
      task("daily", BTaskStatus.NotStarted, {
        isPersistent: true,
        nextTimeStartAt: "2026-12-31T08:15:00",
        process: "Reading metadata",
      }),
    ]);

    expect(screen.getByText("08:15")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("daily"));
    expect(screen.getByText("Reading metadata")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "common.label.type" })).toBeNull();
    expect(screen.getByRole("group", { name: "common.label.status" })).toBeInTheDocument();
  });

  it("shows an empty task list without controls", () => {
    show([]);
    expect(screen.getByText("floatingAssistant.empty.noBackgroundTask")).toBeInTheDocument();
    expect(screen.queryByRole("group")).toBeNull();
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
    expect(pageRow("after").getByText("schedule-after")).toBeInTheDocument();
    expect(pageRow("after").queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "common.action.configure" })).toBeNull();
  });
});
