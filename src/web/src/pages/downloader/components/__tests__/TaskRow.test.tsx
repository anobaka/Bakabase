import {withSiteFixtures} from "@/__tests__/siteFixtures";
import {ThirdPartyId as Site} from "@/sdk/constants";
import type { DownloadTask } from "@/core/models/DownloadTask";
import type { TaskRowProps } from "../TaskRow";

withSiteFixtures(Site.ExHentai);

import { HeroUIProvider } from "@heroui/react";
import { act } from "@testing-library/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import TaskRow from "../TaskRow";

import {
  DownloadTaskAction,
  DownloadTaskStatus,
  ExHentaiDownloadMode,
  ThirdPartyId,
} from "@/sdk/constants";

const { dangerToast, portal } = vi.hoisted(() => ({ dangerToast: vi.fn(), portal: vi.fn() }));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: portal }),
}));

// Keep real HeroUI press handling and portalled menus: bubbling keyboard events were the bug.
vi.mock("@/components/bakaui", async () => ({
  ...(await import("@heroui/react")),
  Button: (await import("@/components/bakaui/components/Button")).Button,
  toast: { danger: dangerToast },
}));
vi.mock("@/components/ThirdPartyIcon", () => ({ default: () => <span>ExHentai</span> }));

const task: DownloadTask = {
  id: 17,
  name: "Gallery with several files",
  key: "https://exhentai.org/g/123/example/",
  thirdPartyId: ThirdPartyId.ExHentai,
  type: 1,
  progress: 42.3,
  downloadStatusUpdateDt: new Date("2026-09-14T01:00:00Z"),
  status: DownloadTaskStatus.Idle,
  downloadPath: "/downloads/gallery",
  failureTimes: 0,
  autoRetry: false,
  availableActions: [DownloadTaskAction.StartManually],
  displayName: "Gallery with several files",
  canStart: true,
  createdAt: "2026-09-14T01:00:00Z",
};

let container: HTMLDivElement;
let root: Root;
let originalClipboard: PropertyDescriptor | undefined;

function element(label: string) {
  return document.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
}

async function click(target: HTMLElement, init: MouseEventInit = {}) {
  await act(async () => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}

async function key(target: HTMLElement, value: string) {
  await act(async () => {
    target.focus();
  });
  for (const type of ["keydown", "keyup"]) {
    // Commit each input event so React Aria can register its keyup listener.
    await act(async () => {
      // Menu triggers can move focus on keydown; keyup follows the new focus.
      const focused =
        document.activeElement instanceof HTMLElement ? document.activeElement : target;

      focused.dispatchEvent(
        new KeyboardEvent(type, {
          key: value,
          code: value === " " ? "Space" : value,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  }
}

async function show(
  overrides: Partial<DownloadTask> = {},
  onDownloadDirectly = vi.fn().mockResolvedValue(undefined),
  execution?: TaskRowProps["execution"],
  onDownloadWithBt = vi.fn().mockResolvedValue(undefined),
  onDownloadTorrentFile = vi.fn().mockResolvedValue(undefined),
  centerTask?: TaskRowProps["centerTask"],
) {
  const props: TaskRowProps = {
    task: { ...task, ...overrides },
    execution,
    centerTask,
    statusColor: "default",
    progressColor: "primary",
    formatDateTime: (value) => String(value),
    onStart: vi.fn(),
    onDownloadDirectly,
    onDownloadWithBt,
    onDownloadTorrentFile,
    onStop: vi.fn(),
    onEdit: vi.fn(),
    onOpenFolder: vi.fn(),
    onDelete: vi.fn(),
    onShowError: vi.fn(),
    onClick: vi.fn(),
    onContextMenu: vi.fn(),
  };

  await act(async () =>
    root.render(
      <HeroUIProvider disableAnimation>
        <TaskRow {...props} />
      </HeroUIProvider>,
    ),
  );

  return props;
}

beforeEach(() => {
  portal.mockClear();
  dangerToast.mockClear();
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

it("shows the site's retry wait ahead of stale native failure details", async () => {
  const center: NonNullable<TaskRowProps["centerTask"]> = {
    id: "site:17", siteTaskId: 17, category: "site", provider: "site", providerTaskId: "17",
    name: "Gallery", status: "waiting", stage: "SiteAccessRestricted", createdAt: "2026-12-08",
    updatedAt: "2026-12-08", outputDirectory: "/files", originKind: "manual", files: [],
    progress: 42, availableActions: ["stop", "delete"],
    accessRestriction: { reason: "rateLimited", retryAt: "2026-12-08T08:00:00Z" },
  };
  const ready = await show({ status: DownloadTaskStatus.Failed, message: "Old error" },
    undefined, undefined, undefined, undefined, center);
  expect(container).toHaveTextContent("downloadCenter.status.waiting");
  expect(container).toHaveTextContent("downloadCenter.accessRestriction.retryAfter");
  expect(container).toHaveTextContent("42%");
  expect(container).not.toHaveTextContent("Old error");
  await act(async () => element("downloader.action.stop").click());
  expect(ready.onStop).toHaveBeenCalledWith(task.id);
  expect(ready.onStart).not.toHaveBeenCalled();
});

it("opens the registered cloud copy without selecting or retrying its download", async () => {
  const center: NonNullable<TaskRowProps["centerTask"]> = {
    id: "site:17", siteTaskId: 17, category: "site", provider: "site", providerTaskId: "17",
    name: "Example", status: "completed", createdAt: "2026-11-24", updatedAt: "2026-11-24",
    outputDirectory: "/files", originKind: "workflow", files: [], availableActions: [],
  };
  const label = "downloadCenter.ownedCopy.show";
  await show({}, undefined, undefined, undefined, undefined, center);
  expect(element(label)).toBeNull();
  const ownedCopy = { downloadTaskId: 17, status: "trashed", canRetry: false };
  const controls = await show({}, undefined, undefined, undefined, undefined, { ...center, ownedCopy });
  await click(element(label));
  expect(portal).toHaveBeenCalledWith(expect.any(Function), { taskId: 17 });
  expect(controls.onClick).not.toHaveBeenCalled();
  expect(controls.onStart).not.toHaveBeenCalled();
});

it("opens a review only when the download center advertises existing-file verification", async () => {
  const center: NonNullable<TaskRowProps["centerTask"]> = {
    id: "site:17", siteTaskId: 17, category: "site", provider: "baidu", providerTaskId: "17", name: "Saved files",
    status: "failed", createdAt: "2026-10-19", updatedAt: "2026-10-19", outputDirectory: "/files",
    originKind: "workflow", files: [], availableActions: ["verifyExistingFiles"],
  };
  const label = "downloadCenter.existingFiles.action";
  const callbacks = await show({}, undefined, undefined, undefined, undefined, center);
  await click(element(label));
  expect(portal).toHaveBeenCalledWith(expect.any(Function), { task: center });
  expect(callbacks.onStart).not.toHaveBeenCalled();
  await show({}, undefined, undefined, undefined, undefined, { ...center, stage: "VerifyingLocalFiles" });
  expect(element(label)).toBeNull();
  await show({}, undefined, undefined, undefined, undefined, { ...center, availableActions: ["retry"] });
  expect(element(label)).toBeNull();
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

describe("download task row interaction", () => {
  const execution = (status: string): NonNullable<TaskRowProps["execution"]> => ({
    downloadTaskId: task.id,
    status,
    sourceCompleted: true,
    totalCount: 2,
    completedCount: 0,
    runningCount: status === "running" ? 1 : 0,
    queuedCount: 0,
    stoppedCount: status === "stopped" ? 2 : 0,
    failedCount: 0,
    waitingCount: 0,
    progress: 25,
    speedBytesPerSecond: status === "running" ? 1024 : undefined,
  });

  it("shows ongoing BT execution instead of the completed seed-fetch status and bytes", async () => {
    const props = await show(
      {
        status: DownloadTaskStatus.Complete,
        progress: 100,
        completedAt: "2026-10-19T00:00:00Z",
        downloadedBytes: 4096,
        availableActions: [],
      },
      undefined,
      execution("running"),
    );
    expect(container).toHaveTextContent("downloader.execution.status.running");
    expect(container).toHaveTextContent("25%");
    expect(container).not.toHaveTextContent("100%");
    expect(container).not.toHaveTextContent("downloader.label.completedAt");
    expect(
      document.querySelector('[aria-label^="downloader.label.downloadedFileSize:"]'),
    ).toBeNull();
    await act(async () => element("downloader.action.stop").click());
    expect(props.onStop).toHaveBeenCalledWith(task.id);
  });

  it("can continue a stopped BT execution after its source task has completed", async () => {
    const props = await show(
      { status: DownloadTaskStatus.Complete, availableActions: [] },
      undefined,
      execution("stopped"),
    );
    await act(async () => element("bt.action.resume").click());
    expect(props.onStart).toHaveBeenCalledWith(task.id);
  });

  it("shows the attributed file size before the progress percent", async () => {
    await show({ downloadedBytes: 1572864 });

    expect(element("downloader.label.downloadedFileSize: 1.5 MiB")).toHaveTextContent("1.5 MiB");
    expect(container).toHaveTextContent("42%");
  });

  it("omits file size until a file is attributed", async () => {
    await show();

    expect(
      document.querySelector('[aria-label^="downloader.label.downloadedFileSize:"]'),
    ).toBeNull();
  });

  it.each([null, undefined])(
    "does not invent a completed date when it is %s",
    async (completedAt) => {
      await show({ status: DownloadTaskStatus.Complete, completedAt });

      expect(container).not.toHaveTextContent("downloader.label.completedAt");
      expect(container).toHaveTextContent(`downloader.label.createdAt ${task.createdAt}`);
    },
  );

  it("shows the last successful completion even after a later failure", async () => {
    const completedAt = "2026-09-15T02:03:04Z";

    await show({ status: DownloadTaskStatus.Failed, completedAt });

    const dates = document.querySelector<HTMLElement>(
      '[aria-label^="downloader.label.createdAt"]',
    )!;

    expect(dates).toHaveTextContent(`downloader.label.completedAt ${completedAt}`);
    expect(dates).toHaveTextContent(`downloader.label.createdAt ${task.createdAt}`);
  });

  it("keeps the next start and original creation date available beside the completion", async () => {
    const completedAt = "2026-09-15T02:03:04Z";
    const nextStartDt = new Date("2026-09-16T05:00:00Z");

    await show({ completedAt, nextStartDt });

    const dates = document.querySelector<HTMLElement>(
      '[aria-label^="downloader.label.createdAt"]',
    )!;

    expect(dates).toHaveTextContent(`downloader.label.completedAt ${completedAt}`);
    expect(dates).toHaveTextContent(`downloader.label.nextStartTime ${String(nextStartDt)}`);
    expect(dates.title).toContain(`downloader.label.createdAt ${task.createdAt}`);
  });

  it("copies the download key without selecting the row and keeps clicking its text unchanged", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);

    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const props = await show();
    const address = document.querySelector<HTMLElement>(`[title="${task.key}"]`)!;

    expect(address.closest("a")).toBeNull();
    await click(element("downloader.action.copyDownloadLink"));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(task.key);
    expect(props.onClick).not.toHaveBeenCalled();
    await click(address);
    expect(props.onClick).toHaveBeenCalledExactlyOnceWith(task.id, expect.anything());
  });

  it.each(["VerifyingSource", "VerifyingLocalFiles"])("shows %s without stale transfer or failure data", async (stage) => {
    await show({
      status: DownloadTaskStatus.Failed,
      downloadedBytes: 1572864,
      downloadSpeedBytesPerSecond: 1536,
      estimatedRemainingSeconds: 65,
      message: "previous provider failure",
      fileVerification: { stage, observedAt: "2026-11-20T04:00:00Z" },
    });
    expect(container.textContent).toContain(`downloadCenter.stage.${stage}`);
    expect(container.textContent).toContain("downloadCenter.status.running");
    expect(container.textContent).not.toMatch(/previous provider failure|42%|MiB|KiB|estimatedRemaining/);
    expect(container.querySelector('[role="progressbar"]')).not.toHaveAttribute("aria-valuenow");
    await show({ status: DownloadTaskStatus.Complete, progress: 100 });
    expect(container.textContent).not.toContain(stage);
    expect(container.textContent).toContain("100%");
  });

  it("orders size, speed, remaining time, and percent while downloading", async () => {
    const estimate =
      "downloader.label.estimatedRemaining 1datetime.duration.minute 5datetime.duration.second";

    await show({
      status: DownloadTaskStatus.Downloading,
      downloadedBytes: 1572864,
      downloadSpeedBytesPerSecond: 1536,
      estimatedRemainingSeconds: 65,
    });

    const size = element("downloader.label.downloadedFileSize: 1.5 MiB");
    const speed = element("downloader.label.downloadSpeed: 1.5 KiB/s");
    const remaining = document.querySelector<HTMLElement>(`[title="${estimate}"]`)!;
    const percent = remaining.parentElement!.lastElementChild!;

    expect([size, speed, remaining, percent].map((node) => node.textContent)).toEqual([
      "1.5 MiB",
      "1.5 KiB/s",
      estimate,
      "42%",
    ]);
    expect(size.compareDocumentPosition(speed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      speed.compareDocumentPosition(remaining) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      remaining.compareDocumentPosition(percent) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      Array.from(size.parentElement!.children).filter((node) => node.textContent === "·"),
    ).toHaveLength(3);
  });

  it.each([
    [DownloadTaskStatus.Idle, 1536],
    [DownloadTaskStatus.Complete, 1536],
    [DownloadTaskStatus.Downloading, null],
    [DownloadTaskStatus.Downloading, 0],
    [DownloadTaskStatus.Downloading, -1],
    [DownloadTaskStatus.Downloading, Number.NaN],
  ])("omits unavailable speed for status %s and value %s", async (status, speed) => {
    await show({ status, downloadSpeedBytesPerSecond: speed });

    expect(document.querySelector('[aria-label^="downloader.label.downloadSpeed:"]')).toBeNull();
    expect(container).not.toHaveTextContent("·");
  });

  it("shows the server estimate beside the progress percentage, not among the dates", async () => {
    const estimate =
      "downloader.label.estimatedRemaining 1datetime.duration.minute 5datetime.duration.second";

    await show({ status: DownloadTaskStatus.Downloading, estimatedRemainingSeconds: 65 });

    const readouts = document.querySelectorAll<HTMLElement>(`[title="${estimate}"]`);

    expect(readouts).toHaveLength(1);
    expect(readouts[0]).toHaveTextContent(estimate);
    // Same line as the percentage, which stays last so it keeps its column in every row.
    expect(readouts[0].parentElement!.lastElementChild).toHaveTextContent("42%");
    // And nowhere in the dates line it used to open.
    expect(
      document.querySelector('[aria-label^="downloader.label.createdAt"]')!.parentElement,
    ).not.toHaveTextContent("downloader.label.estimatedRemaining");
    expect(document.querySelector('[role="progressbar"]')).toHaveAttribute("aria-valuenow", "42.3");
  });

  it("does not leave a separator behind when there is no estimate", async () => {
    await show({ status: DownloadTaskStatus.Downloading, estimatedRemainingSeconds: undefined });

    expect(container).not.toHaveTextContent("downloader.label.estimatedRemaining");
    expect(container).not.toHaveTextContent("·");
  });

  it("keeps row click modifiers and the context menu callbacks", async () => {
    const props = await show();
    const title = document.querySelector<HTMLElement>(`[title="${task.name}"]`)!;

    await click(title, { ctrlKey: true, shiftKey: true });
    expect(props.onClick).toHaveBeenCalledWith(
      task.id,
      expect.objectContaining({ ctrlKey: true, shiftKey: true }),
    );
    await act(async () => {
      title.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    });
    expect(props.onContextMenu).toHaveBeenCalledWith(task.id, expect.anything());
  });

  it("selects a focused row once with Enter or Space", async () => {
    const props = await show();
    const row = element(task.name!);

    await key(row, "Enter");
    await key(row, " ");
    expect(props.onClick).toHaveBeenCalledTimes(2);
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it.each([
    [DownloadTaskAction.StartManually, "downloader.action.start", "onStart"],
    [DownloadTaskAction.Restart, "downloader.action.restart", "onStart"],
    [DownloadTaskAction.Disable, "downloader.action.stop", "onStop"],
  ] as const)(
    "isolates action %s for pointer, Enter and Space",
    async (action, label, callback) => {
      const props = await show({ availableActions: [action] });
      const button = element(label);

      await click(button);
      await key(button, "Enter");
      await key(button, " ");
      expect(props[callback]).toHaveBeenCalledTimes(3);
      expect(props[callback]).toHaveBeenLastCalledWith(task.id);
      expect(props.onClick).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["downloader.action.edit", "onEdit", task.id],
    ["common.action.openFolder", "onOpenFolder", task],
  ] as const)(
    "isolates %s from row selection and context menus",
    async (label, callback, argument) => {
      const props = await show();
      const button = element(label);

      await click(button);
      await key(button, "Enter");
      await key(button, " ");
      await act(async () => {
        button.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
      });
      expect(props[callback]).toHaveBeenCalledTimes(3);
      expect(props[callback]).toHaveBeenLastCalledWith(argument);
      expect(props.onClick).not.toHaveBeenCalled();
      expect(props.onContextMenu).not.toHaveBeenCalled();
    },
  );

  it("keeps the error visible and opens its detail without selecting the row", async () => {
    const props = await show({
      status: DownloadTaskStatus.Failed,
      failureTimes: 2,
      message: "The download connection was interrupted.",
      availableActions: [DownloadTaskAction.Restart],
    });
    const button = element("downloader.action.showError");

    expect(button).toHaveTextContent(props.task.message!);
    await click(button);
    await key(button, "Enter");
    await key(button, " ");
    await act(async () => {
      button.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    });
    expect(props.onContextMenu).not.toHaveBeenCalled();
    expect(props.onShowError).toHaveBeenCalledTimes(3);
    expect(props.onShowError).toHaveBeenLastCalledWith(props.task);
    expect(props.onClick).not.toHaveBeenCalled();
  });

  it("summarizes the exact legacy no-torrent stack and passes the untouched task to error details", async () => {
    const message =
      "System.InvalidOperationException: This gallery has no torrent. Direct download fallback is disabled.\n   at Downloader()";
    const props = await show({ status: DownloadTaskStatus.Failed, failureTimes: 1, message });
    const button = element("downloader.action.showError");
    expect(button).toHaveTextContent("downloader.problem.exHentaiNoTorrentLegacy");
    expect(button).not.toHaveTextContent("System.InvalidOperationException");
    await click(button);
    expect(props.onShowError).toHaveBeenCalledWith(expect.objectContaining({ message }));
    expect(props.onStart).not.toHaveBeenCalled();
  });

  it.each([0, undefined])("does not invent a failure count when it is %s", async (failureTimes) => {
    await show({
      status: DownloadTaskStatus.Failed,
      failureTimes,
      message: "The task was interrupted after a restart.",
    });
    const button = element("downloader.action.viewError");

    expect(button).toBeInTheDocument();
    expect(button).toHaveTextContent("The task was interrupted after a restart.");
    expect(button).toHaveAttribute(
      "title",
      "downloader.action.viewError: The task was interrupted after a restart.",
    );
    expect(element("downloader.action.showError")).not.toBeInTheDocument();
  });

  it("offers a completed task's notes by their summary line and opens them without selecting the row", async () => {
    const message = [
      "2 note(s) from this task:",
      "- av1 Some video — skipped: deleted or no longer visible",
      "- av2 Another video — skipped: interactive videos are not supported",
      "",
      "Skipped items are not retried automatically.",
    ].join("\n");
    const props = await show({
      status: DownloadTaskStatus.Complete,
      progress: 100,
      current: "Done",
      message,
    });
    const button = element("downloader.action.viewNotices");

    expect(button).toBeInTheDocument();
    expect(button).toHaveTextContent("2 note(s) from this task:");
    expect(button).not.toHaveTextContent("- av1");
    expect(button).toHaveAttribute(
      "title",
      "downloader.action.viewNotices: 2 note(s) from this task:",
    );
    // Informational, not an error.
    expect(element("downloader.action.viewError")).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent("Done");

    await click(button);
    await act(async () => {
      button.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    });
    expect(props.onShowError).toHaveBeenCalledExactlyOnceWith(props.task);
    expect(props.onClick).not.toHaveBeenCalled();
    expect(props.onContextMenu).not.toHaveBeenCalled();
  });

  it("opens a completed task's notes from the keyboard", async () => {
    const props = await show({
      status: DownloadTaskStatus.Complete,
      message: "1 item was skipped:",
    });
    const button = element("downloader.action.viewNotices");

    await key(button, "Enter");
    await key(button, " ");
    expect(props.onShowError).toHaveBeenCalledTimes(2);
    expect(props.onClick).not.toHaveBeenCalled();
  });

  it.each([undefined, ""])(
    "keeps the progress text on a completed task without notes (%o)",
    async (message) => {
      await show({ status: DownloadTaskStatus.Complete, current: "All files downloaded", message });

      expect(element("downloader.action.viewNotices")).not.toBeInTheDocument();
      expect(container).toHaveTextContent("All files downloaded");
    },
  );

  it.each([DownloadTaskStatus.Idle, DownloadTaskStatus.Downloading, DownloadTaskStatus.Disabled])(
    "does not offer notes for a task in status %s",
    async (status) => {
      await show({ status, message: "Left over from an earlier run" });

      expect(element("downloader.action.viewNotices")).not.toBeInTheDocument();
    },
  );

  it("shows a failed task's error, not notes, even when it has several lines", async () => {
    await show({
      status: DownloadTaskStatus.Failed,
      message: "Bilibili is temporarily refusing requests.\n\n1 item(s) were skipped:",
    });

    expect(element("downloader.action.viewError")).toBeInTheDocument();
    expect(element("downloader.action.viewNotices")).not.toBeInTheDocument();
  });

  it.each(["pointer", "keyboard"])(
    "deletes from the portalled menu using %s without selecting the row",
    async (method) => {
      const props = await show();
      const more = element("common.action.more");

      if (method === "pointer") {
        await click(more);
        await click(document.querySelector<HTMLElement>('[role="menuitem"]')!);
      } else {
        await key(more, "Enter");
        await key(document.querySelector<HTMLElement>('[role="menuitem"]')!, "Enter");
      }
      expect(props.onDelete).toHaveBeenCalledExactlyOnceWith(task.id);
      expect(props.onClick).not.toHaveBeenCalled();
    },
  );

  it("does not open an undefined download folder", async () => {
    const props = await show({ thirdPartyId: ThirdPartyId.Bilibili, downloadPath: undefined });
    const button = element("common.action.openFolder");

    expect(button).toBeDisabled();
    await click(button);
    expect(props.onOpenFolder).not.toHaveBeenCalled();
    expect(props.onClick).not.toHaveBeenCalled();
  });

  it("lets ExHentai locate persisted output without a configured folder", async () => {
    const props = await show({ downloadPath: undefined });
    const button = element("common.action.openFolder");

    expect(button).not.toBeDisabled();
    await click(button);
    expect(props.onOpenFolder).toHaveBeenCalledExactlyOnceWith(props.task);
    expect(props.onClick).not.toHaveBeenCalled();
  });

  it("keeps torrent availability separate from completed content and retains both dates", async () => {
    const nextStartDt = new Date("2026-09-15T01:00:00Z");

    await show({
      status: DownloadTaskStatus.Complete,
      progress: 100,
      nextStartDt,
      metadata: { torrentFoundAt: "2026-09-14T01:01:00Z" },
    });
    expect(document.querySelector('[role="progressbar"]')).toHaveAttribute("aria-valuenow", "100");
    expect(element("downloader.label.torrentAvailable")).toHaveAttribute("aria-haspopup", "true");
    expect(container).not.toHaveTextContent("downloader.results.contentsReady");
    const schedule = document.querySelector('[aria-label^="downloader.label.createdAt"]')!;

    expect(schedule).toHaveAttribute("title", expect.stringContaining(task.createdAt));
    expect(schedule).toHaveAttribute("title", expect.stringContaining(String(nextStartDt)));
  });

  it.each([
    [
      { torrentFoundAt: "2026-09-14T01:01:00Z" },
      "downloader.label.torrentAvailable",
      "text-success",
    ],
    [
      { noTorrentCheckedAt: "2026-09-14T01:02:00Z" },
      "downloader.label.torrentUnavailable",
      "text-warning",
    ],
    [{ preferTorrent: false }, "downloader.label.torrentDisabled", "text-default-400"],
  ] as const)(
    "shows the torrent state %o as an icon right after the task name",
    async (metadata, label, color) => {
      await show({ metadata });
      const indicator = element(label);

      expect(indicator.tagName).toBe("BUTTON");
      expect(indicator).toHaveAttribute("aria-haspopup", "true");
      expect(indicator).toHaveClass(color);
      expect(indicator.querySelector("svg")).toBeInTheDocument();
      // An icon, not a chip: the label is for assistive technology, not rendered text.
      expect(container).not.toHaveTextContent(label);
      expect(indicator.closest("[data-task-action]")!.previousElementSibling).toHaveAttribute(
        "title",
        task.name,
      );
    },
  );

  it("keeps the no-torrent explanation in the icon's tooltip", async () => {
    await show({ metadata: { noTorrentCheckedAt: "2026-09-14T01:02:00Z" } });
    const indicator = element("downloader.label.torrentUnavailable");

    // jsdom cannot emulate react-aria hover; focus opens the same tooltip, and also proves the icon
    // is reachable without a mouse.
    await act(async () => indicator.focus());

    expect(document.querySelector('[role="tooltip"]')).toHaveTextContent(
      "downloader.tip.noTorrentCheckedAt",
    );
  });

  it.each([undefined, { preferTorrent: true }])(
    "offers direct download before an ExHentai task has been probed (%o)",
    async (metadata) => {
      await show({ metadata });

      expect(element("downloader.label.torrentUnknown")).toHaveAttribute("aria-haspopup", "true");
      await click(element("downloader.label.torrentUnknown"));
      expect(document.querySelector('[role="menuitem"]')).toHaveTextContent(
        "downloader.action.directDownload",
      );
    },
  );

  it("does not offer ExHentai download actions for another source", async () => {
    await show({ thirdPartyId: ThirdPartyId.Steam, metadata: { preferTorrent: false } });

    expect(element("downloader.label.torrentDisabled")).not.toBeInTheDocument();
    expect(element("downloader.label.torrentUnknown")).not.toBeInTheDocument();
  });

  it.each([
    [ExHentaiDownloadMode.Direct, "directDownload", "btDownload", "torrentFileDownload"],
    [ExHentaiDownloadMode.Torrent, "btDownload", "directDownload", "torrentFileDownload"],
    [ExHentaiDownloadMode.TorrentFile, "torrentFileDownload", "directDownload", "btDownload"],
  ] as const)(
    "omits the current acquisition mode %s from the menu",
    async (mode, omitted, first, second) => {
      await show({
        options: JSON.stringify({ downloadMode: mode }),
        metadata: { preferTorrent: true },
      });
      await click(element("downloader.label.torrentUnknown"));
      const choices = Array.from(document.querySelectorAll('[role="menuitem"]'));
      expect(choices).toHaveLength(2);
      expect(choices[0]).toHaveTextContent(`downloader.action.${first}`);
      expect(choices[1]).toHaveTextContent(`downloader.action.${second}`);
      expect(
        choices.some((item) => item.textContent?.includes(`downloader.action.${omitted}`)),
      ).toBe(false);
    },
  );

  it.each([
    [undefined, "torrentFileDownload"],
    ["{}", "torrentFileDownload"],
    ['{"preferTorrent":false}', "directDownload"],
    ['{"DownloadMode":2,"SaveTorrentFile":true}', "btDownload"],
    ['{"DownloadMode":2,"SaveTorrentFile":false}', "btDownload"],
  ])(
    "resolves a legacy mode before hiding the current menu action (%s)",
    async (options, omitted) => {
      await show({ options });
      await click(element("downloader.label.torrentUnknown"));
      const choices = Array.from(document.querySelectorAll('[role="menuitem"]'));
      expect(choices).toHaveLength(2);
      expect(
        choices.some((item) => item.textContent?.includes(`downloader.action.${omitted}`)),
      ).toBe(false);
    },
  );

  it.each(["pointer", "keyboard"])(
    "switches to torrent-file-only using %s without normally starting or selecting the row",
    async (method) => {
      const props = await show({
        options: JSON.stringify({ downloadMode: ExHentaiDownloadMode.Torrent }),
      });
      const trigger = element("downloader.label.torrentUnknown");
      if (method === "pointer") await click(trigger);
      else await key(trigger, "Enter");
      const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
        (item) => item.textContent?.includes("downloader.action.torrentFileDownload"),
      )!;
      if (method === "pointer") await click(item);
      else await key(item, "Enter");
      expect(props.onDownloadTorrentFile).toHaveBeenCalledExactlyOnceWith(task.id);
      expect(props.onDownloadWithBt).not.toHaveBeenCalled();
      expect(props.onDownloadDirectly).not.toHaveBeenCalled();
      expect(props.onStart).not.toHaveBeenCalled();
      expect(props.onClick).not.toHaveBeenCalled();
    },
  );

  it.each(["pointer", "keyboard"])(
    "downloads directly from the torrent menu using %s without selecting or normally starting the row",
    async (method) => {
      const props = await show({ metadata: { torrentFoundAt: "2026-09-14T01:01:00Z" } });
      const trigger = element("downloader.label.torrentAvailable");

      if (method === "pointer") {
        await click(trigger);
        await click(document.querySelector<HTMLElement>('[role="menuitem"]')!);
      } else {
        await key(trigger, "Enter");
        await key(document.querySelector<HTMLElement>('[role="menuitem"]')!, "Enter");
      }

      expect(props.onDownloadDirectly).toHaveBeenCalledExactlyOnceWith(task.id);
      expect(props.onStart).not.toHaveBeenCalled();
      expect(props.onClick).not.toHaveBeenCalled();
      expect(props.onContextMenu).not.toHaveBeenCalled();
    },
  );

  it.each(["pointer", "keyboard"])(
    "switches a failed ExHentai task to BT from the torrent menu using %s",
    async (method) => {
      const props = await show({
        status: DownloadTaskStatus.Failed,
        metadata: { preferTorrent: false },
      });
      const trigger = element("downloader.label.torrentDisabled");
      if (method === "pointer") await click(trigger);
      else await key(trigger, "Enter");
      const btItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
        (item) => item.textContent?.includes("downloader.action.btDownload"),
      )!;
      expect(btItem).toHaveTextContent("downloader.tip.btDownload");
      if (method === "pointer") await click(btItem);
      else await key(btItem, "Enter");
      expect(props.onDownloadWithBt).toHaveBeenCalledExactlyOnceWith(task.id);
      expect(props.onDownloadDirectly).not.toHaveBeenCalled();
      expect(props.onStart).not.toHaveBeenCalled();
      expect(props.onClick).not.toHaveBeenCalled();
    },
  );

  it("keeps both acquisition choices disabled while switching to BT and surfaces failure", async () => {
    let fail!: (error: Error) => void;
    const pending = new Promise<void>((_, reject) => {
      fail = reject;
    });
    const download = vi.fn(() => pending);
    await show({}, undefined, undefined, download);
    const trigger = element("downloader.label.torrentUnknown");
    await click(trigger);
    const btItem = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(
      (item) => item.textContent?.includes("downloader.action.btDownload"),
    )!;
    await click(btItem);
    expect(trigger).toBeDisabled();
    await click(trigger);
    expect(download).toHaveBeenCalledOnce();
    await act(async () => fail(new Error("No torrent available")));
    expect(dangerToast).toHaveBeenCalledExactlyOnceWith("No torrent available");
    expect(trigger).not.toBeDisabled();
  });

  it("blocks repeated direct downloads while the request or conflict choice is pending", async () => {
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const download = vi.fn(() => pending);

    await show({}, download);
    const trigger = element("downloader.label.torrentUnknown");

    await click(trigger);
    await click(document.querySelector<HTMLElement>('[role="menuitem"]')!);
    expect(trigger).toBeDisabled();
    await click(trigger);
    expect(download).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(trigger).not.toBeDisabled();
  });

  it.each([new Error("Cookie expired"), { code: 400, message: "Cookie expired" }])(
    "surfaces a failed direct download and permits retry (%o)",
    async (error) => {
      const download = vi.fn().mockRejectedValue(error);

      await show({}, download);
      const trigger = element("downloader.label.torrentUnknown");

      await click(trigger);
      await click(document.querySelector<HTMLElement>('[role="menuitem"]')!);

      expect(dangerToast).toHaveBeenCalledExactlyOnceWith("Cookie expired");
      expect(trigger).not.toBeDisabled();
    },
  );
});
