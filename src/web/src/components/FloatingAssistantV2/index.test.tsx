import { HeroUIProvider } from "@heroui/react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import {
  REDOCK_DELAY,
  WAVING_BYE_DURATION,
  DOCKED_VISIBLE,
  PEEK_DURATION,
  PEEK_INTERVAL_MAX,
  POSITION_STORAGE_KEY,
} from "./constants";

import FloatingAssistantV2 from ".";

import { useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus, BTaskType, BTaskResourceType } from "@/sdk/constants";

vi.mock("@/components/bakaui", async () => ({
  Popover: (await import("@/components/bakaui/components/Popover")).default,
}));
vi.mock("./components/ChatPanel", () => ({ default: () => null }));
vi.mock("./components/TaskPopover", () => ({ default: () => <div>Background tasks</div> }));

afterEach(() => {
  cleanup();
  localStorage.removeItem(POSITION_STORAGE_KEY);
  useBTasksStore.getState().resetTasks();
  vi.useRealTimers();
});

function update(status: BTaskStatus, id = "demo") {
  act(() =>
    useBTasksStore.getState().updateTask({
      id,
      status,
      name: "Demo",
      createdAt: "2026-12-22T00:00:00Z",
      isPersistent: false,
      type: BTaskType.MoveResources,
      resourceType: BTaskResourceType.Resource,
    }),
  );
}

function mount() {
  vi.useFakeTimers();
  render(<FloatingAssistantV2 />, { wrapper: HeroUIProvider });
  const trigger = screen.getByRole("button", { name: "floatingAssistant.label.taskList" });

  return { trigger, character: trigger.querySelector("svg.baka-character")! };
}

it("shows activity until the last running task succeeds and then winks briefly", () => {
  const { character } = mount();

  expect(character).toHaveAttribute("aria-hidden", "true");
  update(BTaskStatus.Completed, "history");
  expect(character).toHaveAttribute("data-pose", "idle");
  update(BTaskStatus.Running);
  update(BTaskStatus.Running, "second");
  update(BTaskStatus.Completed);
  expect(character).toHaveAttribute("data-pose", "working");
  expect(character.querySelectorAll(".baka-lights path")).toHaveLength(3);
  update(BTaskStatus.Completed, "second");
  expect(character).toHaveAttribute("data-pose", "completed");
  act(() => vi.advanceTimersByTime(2000));
  expect(character).toHaveAttribute("data-pose", "idle");
});

it.each([BTaskStatus.Error, BTaskStatus.Paused, BTaskStatus.Cancelled])(
  "does not celebrate a task stopping with status %s",
  (status) => {
    const { character } = mount();

    update(BTaskStatus.Running);
    update(status);
    expect(character).toHaveAttribute("data-pose", "idle");
  },
);

it("restores the full sprite away from the edge and prioritizes hover over background work", () => {
  localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify({ position: { x: 120, y: 180 } }));
  const { trigger, character } = mount();

  expect(trigger).toHaveClass("baka-state-floating-idle");
  expect(trigger).toHaveStyle({ left: "120px", top: "180px" });
  update(BTaskStatus.Running);
  expect(character).toHaveAttribute("data-pose", "working");
  fireEvent.mouseEnter(trigger);
  expect(character).not.toHaveAttribute("data-pose", "working");
  fireEvent.mouseLeave(trigger);
  expect(character).toHaveAttribute("data-pose", "working");
});

it("keeps the compact portrait on the right edge across resize and automatic peeks", () => {
  localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify({ edge: "right", freeAxis: 80 }));
  const { trigger } = mount();

  fireEvent(window, new Event("resize"));
  expect(trigger).toHaveStyle({ left: `${window.innerWidth - DOCKED_VISIBLE}px`, top: "80px" });
  act(() => vi.advanceTimersByTime(PEEK_INTERVAL_MAX));
  expect(trigger).toHaveClass("baka-state-peeking");
  act(() => vi.advanceTimersByTime(PEEK_DURATION));
  expect(trigger).toHaveClass("baka-state-docked");
});

it("opens the task panel during the dock animation and keeps the anchor in place", () => {
  vi.useFakeTimers();
  render(<FloatingAssistantV2 />, { wrapper: HeroUIProvider });
  const assistant = screen.getByRole("button", { name: "floatingAssistant.label.taskList" });

  fireEvent.mouseEnter(assistant);
  fireEvent.mouseLeave(assistant);
  act(() => vi.advanceTimersByTime(REDOCK_DELAY));
  expect(assistant).toHaveClass("baka-state-waving-bye");

  fireEvent.click(assistant);
  expect(assistant).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("dialog")).toHaveTextContent("Background tasks");
  act(() => vi.advanceTimersByTime(REDOCK_DELAY + WAVING_BYE_DURATION));
  expect(assistant).toHaveClass("baka-state-hovered");

  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(assistant).toHaveAttribute("aria-expanded", "false");
});
