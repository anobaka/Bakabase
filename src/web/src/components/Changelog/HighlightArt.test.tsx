import type { Release } from "./highlights";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Art, Changes, SummaryThumb } from "./HighlightArt";

import { ClientMode } from "@/sdk/constants";

const locale = vi.hoisted(() => ({ language: "en-US" }));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ i18n: locale, t: (key: string) => key }),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    changelog: {
      getChangelogIllustrationUrl: ({ key }: { key: string }) =>
        "/changelog/illustration?key=" + key,
    },
  },
}));
vi.mock("@/stores/remoteAccess", () => ({
  useRemoteAccessStore: (selector: (s: unknown) => unknown) =>
    selector({ clientMode: ClientMode.RemoteBrowser }),
}));

const release: Release = {
  version: "2.5.0",
  date: "2026-12-16",
  channel: "stable",
  official: true,
  title: ["更新", "Updates"],
  short: ["简述", "Summary"],
  intro: ["介绍", "Introduction"],
  changes: [
    { issue: 12, title: ["第一条", "First"], body: ["第一条详情", "First body"] },
    { issue: 12, title: ["第二条", "Second"], body: ["第二条详情", "Second body"] },
  ],
};

const button = (name: string) => screen.getByRole("button", { name });

afterEach(() => {
  cleanup();
  locale.language = "en-US";
});

it("passes the selected collection mode to Try it and opens the corresponding screenshot", async () => {
  const onMode = vi.fn();

  render(<Art r={{ ...release, demo: "collection" }} onMode={onMode} />);
  expect(button("releaseUI.file")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("releaseUI.two")).toBeVisible();
  fireEvent.click(button("releaseUI.folder"));
  expect(onMode).toHaveBeenCalledWith(true);
  expect(button("releaseUI.folder")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("releaseUI.one")).toBeVisible();
  expect(screen.queryByText("releaseUI.two")).toBeNull();
  fireEvent.click(button("releaseUI.screenshot"));

  const dialog = within(await screen.findByRole("dialog", { name: "releaseUI.folder" }));
  const image = dialog.getByRole("img");

  expect(image).toHaveAttribute("src", "/changelog/illustration?key=by-folder");
  fireEvent.click(dialog.getByRole("button", { name: "releaseUI.actualSize" }));
  expect(image).toHaveClass("rn-natural");
  fireEvent.click(dialog.getByRole("button", { name: "releaseUI.fit" }));
  expect(image).not.toHaveClass("rn-natural");
});

it("keeps the explanation and alternate image available when the marks image fails", async () => {
  render(<Art r={{ ...release, demo: "marks" }} />);
  fireEvent.error(screen.getByRole("img"));
  expect(screen.getByText("releaseUI.imageUnavailable")).toBeVisible();
  expect(screen.getByText("releaseUI.plusDetails")).toBeVisible();
  fireEvent.click(button("common.action.retry"));
  expect(screen.getByRole("img")).toHaveAttribute(
    "src",
    "/changelog/illustration?key=mark-preview",
  );
  fireEvent.click(button("releaseUI.groups"));

  const dialog = within(await screen.findByRole("dialog", { name: "releaseUI.groups" }));

  fireEvent.error(dialog.getByRole("img"));
  fireEvent.click(dialog.getByRole("button", { name: "common.action.retry" }));
  expect(dialog.getByRole("img")).toHaveAttribute("src", "/changelog/illustration?key=file-groups");
});

it("uses the localized device map and confines the changelog demo to one screenshot", () => {
  const devices = <Art r={{ ...release, demo: "devices" }} />;
  const view = render(devices);

  expect(screen.getByRole("img")).toHaveAttribute("src", "/changelog/illustration?key=map-en");
  expect(button("releaseUI.downloads")).toBeVisible();
  locale.language = "zh-CN";
  view.rerender(<Art r={{ ...release, demo: "devices" }} />);
  expect(screen.getByRole("img")).toHaveAttribute("src", "/changelog/illustration?key=map-cn");

  view.rerender(<Art r={{ ...release, demo: "changelog" }} />);
  expect(screen.getByRole("img")).toHaveAttribute("src", "/changelog/illustration?key=changelog");
  expect(screen.queryByText("releaseUI.downloads")).toBeNull();
  expect(screen.queryByText("releaseUI.seasons")).toBeNull();
});

it("does not treat unknown demos as image paths and tolerates missing artwork", () => {
  const view = render(
    <Art r={{ ...release, demo: "https://example.invalid" as Release["demo"] }} />,
  );

  expect(view.container).toBeEmptyDOMElement();
  view.rerender(<SummaryThumb r={{ ...release, demo: "marks" }} />);
  fireEvent.error(screen.getByAltText(""));
  expect(view.container.querySelector("img")).toBeNull();
  view.rerender(<SummaryThumb />);
  expect(view.container.querySelector("img")).toBeNull();
});

it("expands one change at a time even with repeated issue numbers, linking only official changes", () => {
  const view = render(<Changes r={release} />);

  fireEvent.click(button("First"));
  expect(button("First")).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("link", { name: "#12" })).toHaveAttribute(
    "href",
    "https://github.com/anobaka/Bakabase/issues/12",
  );
  fireEvent.click(button("Second"));
  expect(screen.queryByText("First body")).toBeNull();
  expect(button("First")).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByText("Second body")).toBeVisible();

  locale.language = "zh-CN";
  view.rerender(<Changes r={{ ...release, official: false }} />);
  expect(screen.getByText("第二条详情")).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(button("第二条"));
  expect(screen.queryByText("第二条详情")).toBeNull();
});

it("switches gallery frames on demand, retries a failed picture and keeps the current caption", async () => {
  const story: Release = {
    ...release,
    gallery: [
      { key: "gallery:wide.png", caption: ["宽屏", "Wide"] },
      { key: "gallery:phone.webp", caption: ["手机", "Phone"] },
    ],
  };
  const view = render(<Art r={story} />);
  const group = screen.getByRole("group", { name: "releaseUI.gallery" });

  expect(screen.getByAltText("Wide")).toHaveAttribute(
    "src",
    "/changelog/illustration?key=gallery:wide.png",
  );
  expect(screen.queryByAltText("Phone")).toBeNull();
  fireEvent.click(within(group).getByRole("button", { name: "Phone" }));
  expect(screen.queryByAltText("Wide")).toBeNull();
  fireEvent.error(screen.getByAltText("Phone"));
  fireEvent.click(button("common.action.retry"));
  expect(screen.getByAltText("Phone")).toHaveAttribute(
    "src",
    "/changelog/illustration?key=gallery:phone.webp",
  );
  locale.language = "zh-CN";
  view.rerender(<Art r={story} />);
  expect(screen.getByAltText("手机")).toBeVisible();
  fireEvent.click(button("releaseUI.screenshot"));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
