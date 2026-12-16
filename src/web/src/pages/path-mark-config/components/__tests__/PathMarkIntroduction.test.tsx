import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import PathMarkIntroduction from "../PathMarkIntroduction";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/HelpCenter", () => ({ PATH_MARK_FIRST_RUN_KEY: "old-guide-completed" }));
vi.mock("@/components/bakaui", async () => ({
  Button: (await import("@/components/bakaui/components/Button")).Button,
}));

afterEach(() => {
  cleanup();
  localStorage.removeItem("old-guide-completed");
  localStorage.removeItem("pathMarkConfig.showExample");
});

it("explains the different outcomes for files and folders without opening a dialog", () => {
  render(<PathMarkIntroduction editing={false} />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText("pathMarkIntro.twoFiles")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "pathMarkIntro.perFolder" }));
  expect(screen.getByText("pathMarkIntro.oneFolder")).toBeVisible();
  expect(screen.queryByText("pathMarkIntro.twoFiles")).toBeNull();
  expect(screen.getByText("pathMarkIntro.authorValue")).toBeVisible();
  expect(screen.getByText("pathMarkIntro.libraryValue")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "pathMarkIntro.perFile" }));
  expect(screen.getByText("pathMarkIntro.twoFiles")).toBeVisible();
});

it("persists the explicit choice while keeping deep-linked editing unobstructed", () => {
  localStorage.setItem("old-guide-completed", "true");
  const view = render(<PathMarkIntroduction editing={false} />);

  expect(screen.queryByText("pathMarkIntro.twoFiles")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "pathMarkIntro.show" }));
  view.unmount();
  const editor = render(<PathMarkIntroduction editing />);

  expect(screen.queryByText("pathMarkIntro.twoFiles")).toBeNull();
  editor.rerender(<PathMarkIntroduction editing={false} />);
  fireEvent.click(screen.getByRole("button", { name: "pathMarkIntro.hide" }));
  editor.unmount();
  render(<PathMarkIntroduction editing={false} />);
  expect(screen.getByText("pathMarkIntro.instruction")).toBeVisible();
  expect(screen.queryByText("pathMarkIntro.twoFiles")).toBeNull();
});

it("opens a requested release-note example without changing the saved preference", () => {
  localStorage.setItem("pathMarkConfig.showExample", "false");
  const demo = render(<PathMarkIntroduction editing={false} example="folder" />);

  expect(screen.getByText("pathMarkIntro.oneFolder")).toBeVisible();
  expect(localStorage.getItem("pathMarkConfig.showExample")).toBe("false");
  demo.unmount();
  render(<PathMarkIntroduction editing={false} />);
  expect(screen.getByText("pathMarkIntro.show")).toBeVisible();
});
