import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ChangelogModal } from "./ChangelogModal";
import { findWhatsNew } from "./WhatsNewGate";
import { isDeploymentNotice } from "./highlights";

import ChangelogPage from "@/pages/changelog";
import { ClientMode } from "@/sdk/constants";

const api = vi.hoisted(() => ({
  info: vi.fn(),
  index: vi.fn(),
  range: vi.fn(),
  highlights: vi.fn(),
  content: vi.fn(),
}));

vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: vi.fn(),
}));
vi.mock("@/sdk/BApi", () => ({
  default: {
    app: { getAppInfo: api.info },
    changelog: {
      getChangelogReleases: api.index,
      getChangelogRange: api.range,
      getChangelog: api.content,
      getChangelogHighlights: api.highlights,
      getChangelogIllustrationUrl: ({ key }: { key: string }) =>
        "/changelog/illustration?key=" + key,
    },
  },
}));
vi.mock("@/stores/remoteAccess", () => ({
  useRemoteAccessStore: (fn: (s: unknown) => unknown) =>
    fn({ clientMode: ClientMode.RemoteBrowser }),
}));
vi.mock("@/stores/appUpdaterState", () => ({
  useAppUpdaterStateStore: (fn: (s: unknown) => unknown) => fn({ sourceRevision: 0 }),
}));

const current = "2.5.0-beta.71";
const previous = "2.5.0-beta.62";
const other = "2.4.0";
const lastSeen = "bakabase.changelog.lastSeenVersion";
const receipt = `# Bakabase ${current}\n\n本次桌面更新使用已部署的源代码版本 \`0123456789ab\`。\n`;
const story = {
  version: current,
  date: "2026-12-16",
  channel: "beta",
  title: ["示例", "Album example"],
  short: ["画册", "Album"],
  intro: ["介绍", "Description"],
  demo: "collection",
  changes: [],
};
const currentRow = { version: current, prerelease: true };
const older = { version: previous, prerelease: true };
const stable = { version: other, prerelease: false };
const b = (name: string) => screen.getByRole("button", { name });
const click = (key: string) => fireEvent.click(b("releaseUI." + key));

beforeEach(() => {
  api.info.mockResolvedValue({ data: { coreVersion: current + "+build" } });
  api.index.mockResolvedValue({ data: { releases: [currentRow, older, stable] } });
  api.range.mockResolvedValue({
    data: { from: previous, to: current, releases: [currentRow], hiddenPrereleaseCount: 0 },
  });
  api.highlights.mockResolvedValue({ data: { official: true, releases: [story] } });
  api.content.mockResolvedValue({
    data: { version: current, markdown: "### Features\n\nArchive content" },
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.removeItem(lastSeen);
  localStorage.removeItem(lastSeen + ".retry");
});

it("uses the resolved range before updating, loads Markdown only on demand, and keeps the sample choice", async () => {
  render(<ChangelogModal visible from={previous + "+abc"} version={current + "+def"} />);
  await waitFor(() => expect(screen.getByText("Album example")).toBeVisible());
  expect(screen.getByText(previous)).toBeVisible();
  expect(screen.getByText("releaseUI.backup")).toBeVisible();
  expect(screen.queryByText("releaseUI.try")).toBeNull();
  expect(screen.getByRole("link", { name: "releaseUI.web" })).toHaveAttribute(
    "href",
    "https://www.bakabase.com/changelog/?lang=en#" + current,
  );
  expect(api.content).not.toHaveBeenCalled();
  click("folder");
  click("full");
  await waitFor(() => expect(screen.getByText("Archive content")).toBeVisible());
  expect(api.content).toHaveBeenCalledWith({ version: current }, expect.anything());
  click("focus");
  expect(b("releaseUI.folder")).toHaveAttribute("aria-pressed", "true");
});

it("only offers a mapped action after upgrading and carries the selection into the correct version", async () => {
  const onTry = vi.fn();

  render(<ChangelogModal visible from={previous} version={current} onTry={onTry} />);
  await screen.findByText("Album example");
  expect(screen.queryByText("releaseUI.backup")).toBeNull();
  click("folder");
  fireEvent.click(screen.getByText("releaseUI.try"));
  expect(onTry).toHaveBeenCalledWith("collection", true, current);
});

it("keeps every row in a mixed range, including Markdown-only entries, and resets the sample on reselect", async () => {
  api.range.mockResolvedValue({
    data: { from: other, to: current, releases: [currentRow, older] },
  });
  const onTry = vi.fn();

  render(<ChangelogModal visible from={other} version={current} onTry={onTry} />);
  await screen.findByText("releaseUI.roundTitle");
  expect(screen.queryByText("releaseUI.try")).toBeNull();
  fireEvent.click(screen.getByText("Album example"));
  click("folder");
  fireEvent.click(screen.getByRole("button", { name: new RegExp(previous) }));
  await screen.findByText("Archive content");
  expect(api.content).toHaveBeenLastCalledWith({ version: previous }, expect.anything());
  expect(screen.queryByText("releaseUI.try")).toBeNull();
  click("overview");
  fireEvent.click(screen.getByText("Album example"));
  fireEvent.click(screen.getByText("releaseUI.try"));
  expect(onTry).toHaveBeenCalledWith("collection", false, current);
});

it("shows a single target on a failed range, even when the site has other releases", async () => {
  api.range.mockRejectedValue(new Error("offline"));
  render(<ChangelogModal visible from={previous} version={other} />);
  await waitFor(() => expect(screen.getByText("changelog.range.unavailable")).toBeVisible());
  await waitFor(() => expect(screen.getByText("Archive content")).toBeVisible());
  expect(screen.queryByText("Album example")).toBeNull();
  expect(screen.queryByText("releaseUI.overview")).toBeNull();
  expect(api.content).toHaveBeenCalledWith({ version: other }, expect.anything());
});

it("keeps the stable range notice and the GitHub escape hatch when both sources fail", async () => {
  api.range.mockResolvedValue({
    data: { from: "2.3.0", to: other, releases: [stable], hiddenPrereleaseCount: 50 },
  });
  api.highlights.mockRejectedValue(new Error("no website"));
  api.content.mockRejectedValue(new Error("no archive"));
  render(<ChangelogModal visible from="2.3.0" version={other} />);
  await screen.findByText("changelog.unavailable");
  await waitFor(() => expect(screen.getByText("changelog.range.hiddenPreReleases")).toBeVisible());
  expect(screen.getByRole("link", { name: "releaseUI.github" })).toHaveAttribute(
    "href",
    "https://github.com/anobaka/Bakabase/releases/tag/v" + other,
  );
});

it("does not attach official site links or navigation to a private mirror", async () => {
  api.highlights.mockResolvedValue({ data: { official: false, releases: [story] } });
  render(<ChangelogModal visible version={current + "+sha"} onTry={vi.fn()} />);
  await screen.findByText("Album example");
  expect(screen.queryByText("releaseUI.try")).toBeNull();
  expect(screen.queryByText("releaseUI.web")).toBeNull();
  expect(screen.queryByText("releaseUI.github")).toBeNull();
});

it("keeps the local Markdown without linking an independent build to a public tag", async () => {
  api.highlights.mockResolvedValue({ data: { official: false, releases: [story] } });
  api.range.mockResolvedValue({
    data: {
      from: previous,
      to: current,
      releases: [{ ...currentRow, htmlUrl: "http://updates.example.test/" }],
    },
  });
  render(<ChangelogModal visible from={previous} version={current} />);
  await screen.findByText("Album example");
  expect(screen.queryByText("releaseUI.web")).toBeNull();
  expect(screen.queryByText("releaseUI.github")).toBeNull();
  click("full");
  await screen.findByText("Archive content");
});

it("recognizes only a complete generated notice for the requested version", () => {
  expect(isDeploymentNotice(current, receipt.replaceAll("\n", "\r\n"))).toBe(true);
  expect(isDeploymentNotice(other, receipt)).toBe(false);
  expect(isDeploymentNotice(current, receipt + "\nA real change")).toBe(false);
  expect(isDeploymentNotice(current, receipt.replace("0123456789ab", "short"))).toBe(false);
  expect(
    isDeploymentNotice(
      current,
      `# Bakabase ${current}\n\n此版本暂未提供详细更新说明。\n\nDetailed release notes are not available for this version.\n`,
    ),
  ).toBe(true);
});

it("rechecks a deployment-only archive and shows the matching story when it becomes available", async () => {
  api.content.mockResolvedValue({ data: { version: current, markdown: receipt } });
  api.highlights
    .mockResolvedValueOnce({ data: { official: false, releases: [] } })
    .mockResolvedValue({ data: { official: false, releases: [story] } });
  render(<ChangelogModal visible version={current} />);
  await screen.findByText("Album example");
  expect(api.highlights).toHaveBeenLastCalledWith(
    expect.objectContaining({ headers: { "Cache-Control": "no-cache" } }),
  );
  expect(screen.queryByText("releaseUI.github")).toBeNull();
  click("full");
  const source = await screen.findByText("releaseUI.archivedText");

  expect(source.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(source);
  expect(source.closest("details")).toHaveAttribute("open");
  await waitFor(() => expect(screen.getByText("0123456789ab")).toBeVisible());
  expect(api.highlights).toHaveBeenCalledTimes(2);
});

it("never borrows another release's notes when the archive only has a deployment receipt", async () => {
  api.content.mockResolvedValue({ data: { version: current, markdown: receipt } });
  api.highlights.mockResolvedValue({
    data: { official: false, releases: [{ ...story, version: other }] },
  });
  render(
    <MemoryRouter>
      <ChangelogPage />
    </MemoryRouter>,
  );
  await screen.findByText("releaseUI.noDetails");
  expect(screen.queryByText("Album example")).toBeNull();
  expect(screen.getByText("0123456789ab")).not.toBeVisible();
  expect(api.highlights).toHaveBeenCalledTimes(2);
});

it("leaves a deployment-only announcement unread until reviewed notes arrive", async () => {
  localStorage.setItem(lastSeen, previous);
  api.content.mockResolvedValue({ data: { version: current, markdown: receipt } });
  api.highlights.mockResolvedValue({ data: { official: false, releases: [] } });
  expect(await findWhatsNew()).toBeNull();
  expect(localStorage.getItem(lastSeen)).toBe(previous);
  api.highlights.mockResolvedValue({ data: { official: false, releases: [story] } });
  expect(await findWhatsNew()).toEqual({ from: previous, version: current + "+build" });
});

it("can open the requested highlighted beta when the archive index is behind", async () => {
  api.index.mockResolvedValue({ data: { releases: [stable] } });
  api.highlights.mockResolvedValue({
    data: {
      official: true,
      releases: [story, { ...story, version: previous, title: ["之前", "Previous story"] }],
    },
  });
  render(
    <MemoryRouter
      initialEntries={[{ pathname: "/changelog", state: { changelogVersion: previous } }]}
    >
      <ChangelogPage />
    </MemoryRouter>,
  );
  await screen.findByText("Previous story");
  expect(screen.getByText("changelog.current")).toBeVisible();
  expect(screen.getByRole("switch")).toBeChecked();
  fireEvent.click(screen.getByRole("switch"));
  await screen.findByText("Album example");
  expect(screen.queryByText("Previous story")).toBeNull();
});

it("shows cached highlights when the archive is unavailable", async () => {
  api.index.mockRejectedValue(new Error("offline"));
  render(
    <MemoryRouter>
      <ChangelogPage />
    </MemoryRouter>,
  );
  await screen.findByText("releaseUI.showWebsiteOnly");
  await waitFor(() => expect(screen.getByText("Album example")).toBeVisible());
});

it("does not load notes for first run or a change of build metadata alone", async () => {
  expect(await findWhatsNew()).toBeNull();
  expect(localStorage.getItem(lastSeen)).toBe(current + "+build");
  api.info.mockResolvedValue({ data: { coreVersion: current + "+other" } });
  expect(await findWhatsNew()).toBeNull();
  expect(api.highlights).not.toHaveBeenCalled();
  expect(api.content).not.toHaveBeenCalled();
});

it("offers a site-only release without waiting for the archive or prematurely marking it as read", async () => {
  localStorage.setItem(lastSeen, previous);
  api.content.mockReturnValue(new Promise(() => {}));
  expect(await findWhatsNew()).toEqual({ from: previous, version: current + "+build" });
  expect(localStorage.getItem(lastSeen)).toBe(previous);
});

it("retries a missing release once instead of permanently losing or repeatedly opening the dialog", async () => {
  localStorage.setItem(lastSeen, previous);
  api.content.mockResolvedValue({ data: null });
  api.highlights.mockResolvedValue({ data: null });
  expect(await findWhatsNew()).toBeNull();
  expect(localStorage.getItem(lastSeen)).toBe(previous);
  expect(await findWhatsNew()).toBeNull();
  await waitFor(() => expect(localStorage.getItem(lastSeen)).toBe(current + "+build"));
  expect(await findWhatsNew()).toBeNull();
  expect(api.highlights).toHaveBeenCalledTimes(2);
});

it("links an explicitly mapped private build to its public version without enabling actions", async () => {
  api.highlights.mockResolvedValue({
    data: { official: false, releases: [{ ...story, publicVersion: previous }] },
  });
  render(<ChangelogModal visible version={current} onTry={vi.fn()} />);
  await screen.findByText("Album example");
  expect(screen.queryByText("releaseUI.try")).toBeNull();
  expect(screen.getByRole("link", { name: "releaseUI.web" })).toHaveAttribute(
    "href",
    "https://www.bakabase.com/changelog/?lang=en#" + previous,
  );
  expect(screen.getByRole("link", { name: "releaseUI.github" })).toHaveAttribute(
    "href",
    "https://github.com/anobaka/Bakabase/releases/tag/v" + previous,
  );
});
