import type { ReactNode } from "react";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Link } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import AppRouter from "@/router";
import { usePageLoad } from "@/hooks/usePageLoad";

const api = vi.hoisted(() => ({ summary: vi.fn(), workflow: vi.fn() }));

vi.mock("@/sdk/BApi", () => ({
  default: {
    ai: { getLlmUsageSummary: api.summary, getAllAiProviders: async () => ({ data: [] }) },
    workflow: { getWorkflow: api.workflow, getWorkflowTriggers: async () => ({ data: [] }) },
  },
}));
vi.mock("@/components/routesMenuConfig", async () => {
  const { lazy } = await import("react");
  const { default: usage } = await import("../ai-usage");
  const { default: editor } = await import("../workflow/editor");

  return {
    routesMenuConfig: [
      { name: "usage", path: "/ai/usage", component: usage },
      { name: "editor", path: "/workflows/editor", component: editor },
      { name: "lazy", path: "/lazy", component: lazy(() => new Promise(() => {})) },
      { name: "home", path: "/", component: () => <div>Home</div> },
    ],
  };
});
vi.mock("@/components/Workflow/CanvasEditor", () => ({
  default: ({ workflow }: { workflow?: { id: number } }) => <p>Editing {workflow?.id}</p>,
}));
vi.mock("@/components/Workflow/CanvasEditor/templates", () => ({}));
vi.mock("@/layouts/BasicLayout", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <>
      <Link to="/">Leave</Link>
      <Link to="/workflows/editor?id=2">Other workflow</Link>
      <main>{children}</main>
    </>
  ),
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/services/Analytics", () => ({ trackPageView: vi.fn() }));
vi.mock("@/components/utils", () => ({ buildLogger: () => () => {} }));

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRouter />
    </MemoryRouter>,
  );
const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  api.summary.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("keeps navigation available while the route bundle is pending and drops its fallback on exit", async () => {
  open("/lazy");
  await advance(200);
  expect(screen.getByRole("main")).toContainElement(screen.getByRole("status"));
  fireEvent.click(screen.getByRole("link", { name: "Leave" }));
  await advance(500);
  expect(screen.getByText("Home")).toBeVisible();
  expect(screen.queryByRole("status")).toBeNull();
});

it("delays the first read indicator and never reports an empty page before the response", async () => {
  let resolve!: (value: unknown) => void;

  api.summary.mockReturnValue(new Promise((done) => (resolve = done)));
  open("/ai/usage");
  await advance(100);
  expect(screen.queryByRole("status")).toBeNull();
  await advance(100);
  expect(screen.getByRole("status")).toHaveTextContent("common.state.loading");
  expect(screen.queryByText("configuration.ai.usage.noData")).toBeNull();
  await act(async () => resolve({ data: { totalCalls: 0 } }));
  expect(screen.getByText("configuration.ai.usage.noData")).toBeVisible();
  expect(screen.queryByRole("status")).toBeNull();
});

it("stops loading after a failed read and permits an explicit retry", async () => {
  api.summary.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: null });
  open("/ai/usage");
  await advance(200);
  expect(screen.getByRole("alert")).toHaveTextContent("common.error.failedToLoadData");
  expect(screen.queryByRole("status")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "common.action.retry" }));
  await advance(200);
  expect(screen.getByText("configuration.ai.usage.noData")).toBeVisible();
  expect(api.summary).toHaveBeenCalledTimes(2);
});

it("never mounts the previous workflow for another ID, even when the new read fails", async () => {
  api.workflow
    .mockResolvedValueOnce({ data: { id: 1 } })
    .mockResolvedValueOnce({ code: 404 })
    .mockResolvedValueOnce({ data: { id: 2 } });
  open("/workflows/editor?id=1");
  await advance(10);
  expect(screen.getByText("Editing 1")).toBeVisible();
  fireEvent.click(screen.getByRole("link", { name: "Other workflow" }));
  expect(screen.queryByText("Editing 1")).toBeNull();
  await advance(200);
  expect(screen.getByRole("alert")).toBeVisible();
  expect(screen.queryByText(/Editing/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "common.action.retry" }));
  await advance(10);
  expect(screen.getByText("Editing 2")).toBeVisible();
});

it("ignores superseded reads and keeps content mounted through a slow background refresh", async () => {
  const load = vi.fn().mockReturnValue(new Promise(() => {}));
  const Page = ({ revision }: { revision: number }) =>
    usePageLoad(load, [revision]) ?? <p>Ready</p>;
  const view = render(<Page revision={1} />);

  load.mockResolvedValueOnce(undefined);
  view.rerender(<Page revision={2} />);
  await advance(10);
  expect(load.mock.calls[0][0].aborted).toBe(true);
  const content = screen.getByText("Ready");

  view.rerender(<Page revision={3} />);
  await advance(1000);
  expect(screen.getByText("Ready")).toBe(content);
  expect(screen.queryByRole("status")).toBeNull();
});
