import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import TaskPopover from "./TaskPopover";

import { BTaskStatus } from "@/sdk/constants";

const state = vi.hoisted(() => ({
  pause: vi.fn(),
  resume: vi.fn(),
  clean: vi.fn(),
  patch: vi.fn(),
  tasks: [] as { id: string; status: number; isPersistent?: boolean }[],
}));

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/sdk/BApi", () => ({
  default: {
    backgroundTask: {
      pauseBackgroundTask: state.pause,
      resumeBackgroundTask: state.resume,
      cleanInactiveBackgroundTasks: state.clean,
    },
  },
}));
vi.mock("@/stores/bTasks", () => ({
  selectTasks: () => state.tasks,
  useBTasksStore: () => state.tasks,
}));
vi.mock("@/stores/options", () => ({
  useUiOptionsStore: (select: (options: object) => unknown) =>
    select({ data: { hideResourceCovers: false }, patch: state.patch }),
}));
vi.mock("@/components/FloatingAssistant/components/TaskTable", () => ({ TaskTable: () => null }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.tasks = [];
});

it("routes batch actions only to eligible tasks and keeps cover and chat shortcuts accessible", async () => {
  const user = userEvent.setup();
  const openChat = vi.fn();

  state.tasks = [
    { id: "a", status: BTaskStatus.Running },
    { id: "b", status: BTaskStatus.Paused },
    { id: "c", status: BTaskStatus.Completed },
    { id: "d", status: BTaskStatus.Running },
  ];
  render(<TaskPopover onOpenChat={openChat} />);
  await user.click(screen.getByRole("button", { name: "common.action.pauseAll" }));
  await waitFor(() => expect(state.pause.mock.calls).toEqual([["a"], ["d"]]));
  await user.click(screen.getByRole("button", { name: "common.action.resumeAll" }));
  expect(state.resume.mock.calls).toEqual([["b"]]);
  await user.click(
    screen.getByRole("button", { name: "floatingAssistant.action.clearInactiveTasks" }),
  );
  expect(state.clean).toHaveBeenCalledOnce();
  await user.click(screen.getByText("floatingAssistant.label.hideResourceCovers"));
  expect(state.patch).toHaveBeenCalledWith({ hideResourceCovers: true });
  await user.tab();
  expect(screen.getByRole("button", { name: "bakaChat.hint.doubleClickToChat" })).toHaveFocus();
  await user.keyboard("{Enter}");
  expect(openChat).toHaveBeenCalledOnce();
});

it("does not offer batch operations for finished permanent jobs", () => {
  state.tasks = [{ id: "a", status: BTaskStatus.Completed, isPersistent: true }];
  render(<TaskPopover onOpenChat={vi.fn()} />);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  expect(screen.getByRole("switch")).toBeEnabled();
});
