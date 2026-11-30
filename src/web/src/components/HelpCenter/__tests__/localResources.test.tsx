import type { ReactNode } from "react";

import { forwardRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import HelpCenterModal from "../HelpCenterModal";

import cnHelp from "@/locales/cn/components/helpCenter.json";
import enHelp from "@/locales/en/components/helpCenter.json";

vi.mock("@/components/bakaui", () => ({
  Button: forwardRef<HTMLButtonElement, { children?: ReactNode; onPress?: () => void }>(
    ({ children, onPress }, ref) => (
      <button ref={ref} onClick={onPress}>
        {children}
      </button>
    ),
  ),
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/services/Analytics", () => ({ trackAnalyticsEvent: vi.fn() }));

afterEach(cleanup);

describe("local resource help", () => {
  it("opens the library page's existing concept link and follows its action through the host", () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();

    render(
      <HelpCenterModal
        visible
        concept="mediaLibrary"
        topic="pathMark"
        onClose={onClose}
        onNavigate={onNavigate}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "helpCenter.localResource.library.title" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "helpCenter.localResource.action.resources" }),
    );
    expect(onNavigate).toHaveBeenCalledWith("/resource");
    expect(onClose).not.toHaveBeenCalled();
  });

  it.each([
    ["library", "preview", "/path-mark-config?quick=1"],
    ["unit", "preview", "/path-mark-config?quick=1"],
    ["old", "marks", "/path-marks"],
    ["missing", "missing", "/resource?filesMissing=1"],
  ])("can reach %s from Getting started and navigate from the answer", (id, action, route) => {
    const onClose = vi.fn();

    render(<HelpCenterModal visible topic="gettingStarted" onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: `helpCenter.localResource.${id}.title` }));
    expect(
      screen.getByRole("heading", { name: `helpCenter.localResource.${id}.title` }),
    ).toBeVisible();

    for (const element of screen.getByRole("article").querySelectorAll("h3, p, dt, dd, button")) {
      const key = element.textContent!;

      expect(cnHelp).toHaveProperty([key]);
      expect(enHelp).toHaveProperty([key]);
    }
    fireEvent.click(
      screen.getByRole("button", { name: `helpCenter.localResource.action.${action}` }),
    );
    expect(window.location.hash).toBe(`#${route}`);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("shows the topic overview for an obsolete concept link", () => {
    render(
      <HelpCenterModal visible concept="retired" topic="localResourceHelp" onClose={vi.fn()} />,
    );
    expect(
      screen.getByRole("heading", { name: "helpCenter.topic.localResourceHelp" }),
    ).toBeVisible();
  });
});
