import type { ReactNode } from "react";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";

import HelpCenterModal from "../HelpCenterModal";
import { helpTopics } from "../topics";

import cn from "@/locales/cn/components/helpCenter.json";
import en from "@/locales/en/components/helpCenter.json";
import { trackAnalyticsEvent } from "@/services/Analytics";

vi.mock("@/components/bakaui", () => ({
  Modal: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/services/Analytics", () => ({ trackAnalyticsEvent: vi.fn() }));
vi.mock("@/components/ExternalLink", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const open = () => {
  const close = vi.fn();

  render(<HelpCenterModal visible onClose={close} />);
  const directory = within(screen.getByRole("navigation", { name: "helpCenter.nav.directory" }));
  const search = directory.getByRole("textbox", { name: "helpCenter.nav.search" });
  const type = (value: string) => fireEvent.change(search, { target: { value } });

  return { directory, search, type, close };
};

describe("help directory", () => {
  it("keeps every topic available and expands a glossary without leaving the reader", () => {
    const { directory } = open();

    for (const { titleKey } of helpTopics)
      expect(directory.getByRole("button", { name: titleKey })).toBeVisible();
    const terms = directory.getAllByRole("button", { name: "helpCenter.nav.terms" })[1]!;

    fireEvent.click(terms);
    expect(terms).toHaveAttribute("aria-expanded", "true");
    expect(directory.getByText("helpCenter.pathMark.concept.regex.name")).toBeVisible();
    expect(screen.getByText("helpCenter.gettingStarted.headline")).toBeVisible();
    fireEvent.click(terms);
    expect(terms).toHaveAttribute("aria-expanded", "false");
    expect(directory.queryByText("helpCenter.pathMark.concept.regex.name")).toBeNull();
  });

  it("finds a nested concept, respects IME composition, then opens it with the matching guide", () => {
    const { search, type, directory, close } = open();

    type("  ReGeX ");
    fireEvent.keyDown(search, { key: "Enter", isComposing: true });
    expect(screen.getByText("helpCenter.gettingStarted.headline")).toBeVisible();
    fireEvent.keyDown(search, { key: "Enter" });
    expect(
      directory.getByRole("button", { name: "helpCenter.pathMark.concept.regex.name" }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("region")).toHaveFocus();
    expect(search).toHaveValue("");
    expect(screen.getByRole("link", { name: "helpCenter.guide.footage" })).toHaveAttribute(
      "href",
      "https://www.bakabase.com/en/best-practices/footage/",
    );
    expect(close).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(trackAnalyticsEvent).mock.calls)).not.toContain("ReGeX");
  });

  it("recovers from an empty result and accepts the full question as well as its short name", () => {
    const { directory, search, type, close } = open();

    type("no matches");
    expect(directory.getByRole("status")).toBeVisible();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).toHaveValue("");
    expect(close).not.toHaveBeenCalled();
    type("missing.title");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(
      screen.getByRole("heading", { name: "helpCenter.localResource.missing.title" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "helpCenter.guide.drive" })).toHaveAttribute(
      "href",
      "https://www.bakabase.com/en/best-practices/drives/#part-3",
    );
  });

  it("keeps the directory labels available in both languages", () => {
    const keys = (data: Record<string, string>) =>
      Object.keys(data)
        .filter((key) => key.startsWith("helpCenter.nav."))
        .sort();

    expect(keys(cn)).toEqual(keys(en));
    for (const key of keys(cn)) {
      expect(cn).toHaveProperty([key], expect.stringMatching(/\S/));
      expect(en).toHaveProperty([key], expect.stringMatching(/\S/));
    }
  });
});
