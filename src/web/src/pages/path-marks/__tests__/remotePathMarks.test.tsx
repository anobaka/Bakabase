import type { ManagementSource } from "@/features/management/api";
import type * as BApiModule from "@/sdk/BApi";
import type * as ReactI18next from "react-i18next";

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import PathMarksPage from "..";
import { checkRemotePath, readRemoteMarks } from "../remote";

import { BakaUIProvider } from "@/components/bakaui-next";
import { PathMarkSyncStatus, PathMarkType, PathMatchMode } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  local: vi.fn(),
  filesystem: vi.fn(),
  refresh: vi.fn(),
  management: vi.fn(),
  fetch: vi.fn(),
  sdk: vi.fn(),
}));

vi.mock("@/features/management/useManagementSources", () => ({
  useManagementSources: mocks.management,
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ createPortal: vi.fn() }),
}));
vi.mock("@/sdk/BApi", async (original) => {
  const { default: api } = await original<typeof BApiModule>();
  const reject = new Proxy({}, { get: () => mocks.filesystem });

  return {
    default: {
      ...api,
      constructor: api.constructor,
      request: mocks.sdk,
      file: reject,
      tool: reject,
      pathMark: reject,
    },
  };
});
vi.mock("@/components/HelpCenter", () => ({ HelpCenterButton: () => null }));
vi.mock("@/pages/path-mark-config/hooks/usePathMarks", () => ({ default: mocks.local }));
vi.mock("@/pages/path-mark-config/hooks/usePathMarkExplorer", () => ({
  usePathMarkExplorer: () => ({}),
}));
vi.mock("@/pages/path-mark-config/components/PathMarkSettingsButton", () => ({
  default: () => <span>Local settings</span>,
}));
vi.mock("@/pages/path-mark-config/components/PendingSyncButton", async () => ({
  default: (await import("react")).forwardRef(() => <span>Local sync</span>),
}));
vi.mock("../components/PathConfigModal", () => ({ default: () => null }));
vi.mock("../components/DeleteMarksConfirmationModal", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/ContextMenu", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/WrapModal", () => ({ default: () => null }));
vi.mock("@/components/FileExplorer/components/ExtractModal", () => ({ default: () => null }));
vi.mock("@/components/FolderSelector", () => ({ default: () => null }));
vi.mock("@/components/MediaPlayer", () => ({ default: () => null }));
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof ReactI18next>()),
  useTranslation: () => ({
    t: (
      key: string,
      options?: { type?: string; name?: string; value?: string; labels?: string; what?: string },
    ) =>
      key === "pathMarkConfig.inspector.badge"
        ? options!.type + " · " + options!.name
        : key === "pathMarkSample.fileTypes"
          ? options?.labels
          : key === "pathMarkSample.whereDirect"
            ? options?.what
            : key === "pathMarkCopy.fixed"
              ? options?.value
              : key,
    i18n: { language: "en" },
  }),
}));

const source = (id: string): ManagementSource => ({
  name: id,
  serverId: id,
  libraryEpoch: "epoch-" + id,
  isLocal: false,
  available: true,
  contractVersion: 1,
});
const a = source("MediaA");
const b = source("MediaB");
const local = { ...source("Self"), isLocal: true };
const mark = (id: number, path: string, type = PathMarkType.Resource) => ({
  id,
  path,
  type,
  priority: 0,
  isDeleted: false,
  syncStatus: PathMarkSyncStatus.Synced,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  configJson: JSON.stringify({ matchMode: PathMatchMode.Layer, layer: 0, fixedValue: "Portraits" }),
});
const reply = (data: object) => new Response(JSON.stringify({ data }));
const page = (owner: ManagementSource, marks: object[], nextAfterId?: number) =>
  reply({ libraryEpoch: owner.libraryEpoch, marks, nextAfterId });
const request = (n: number) => JSON.parse(mocks.fetch.mock.calls[n][1].body);
const bind = (...sources: ManagementSource[]) =>
  mocks.management.mockReturnValue({
    sources: [local, ...sources],
    refresh: mocks.refresh,
  });
const ui = () => (
  <MemoryRouter>
    <BakaUIProvider>
      <PathMarksPage />
    </BakaUIProvider>
  </MemoryRouter>
);
const button = (name: RegExp) => screen.getByRole("button", { name });
const path = "D:/Media/Art";
const localPath = "/Local/Anime";

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  vi.stubGlobal("fetch", mocks.fetch);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
  mocks.local.mockReturnValue({
    allMarks: [mark(99, localPath)],
    pathErrorsMap: new Map(),
    getGroupedMarks: () => [{ path: localPath, marks: [mark(99, localPath)], exists: true }],
    loadAllMarks: vi.fn().mockResolvedValue(undefined),
    loading: false,
  });
  bind(a);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("displays local and remote devices inline without hiding local controls, and checks remote paths on demand", async () => {
  const user = userEvent.setup();

  mocks.fetch
    .mockResolvedValueOnce(page(a, [mark(1, path)], 1))
    .mockResolvedValueOnce(
      page(a, [
        {
          ...mark(2, path, PathMarkType.Property),
          property: { name: "Artist" },
          syncStatus: PathMarkSyncStatus.Failed,
          syncError: "Sync unavailable",
        },
        { ...mark(3, path, PathMarkType.MediaLibrary), mediaLibraries: [{ name: "Photos" }] },
      ]),
    )
    .mockResolvedValueOnce(reply({ libraryEpoch: a.libraryEpoch, id: 1, path, exists: false }));

  render(ui());

  // Both local controls and local path stay visible alongside remote MediaA inline.
  expect(screen.getByText("Local sync")).toBeVisible();
  expect(screen.getByText("Local settings")).toBeVisible();
  expect(screen.getAllByText(localPath).length).toBeGreaterThan(0);

  const remoteRow = await screen.findByText(path);

  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(request(0)).toEqual({
    operation: "pathMarks",
    query: { afterId: ["0"], limit: ["100"] },
    libraryEpoch: a.libraryEpoch,
  });
  expect(request(1).query.afterId).toEqual(["1"]);
  expect(mocks.fetch.mock.calls[0][0]).toContain("/management/MediaA/request");

  await user.click(remoteRow);
  const inspector = within(screen.getByRole("complementary"));

  expect(inspector.getByText("pathMarks.remote.readOnly")).toBeVisible();
  expect(inspector.getByText("common.label.resource")).toBeVisible();
  expect(inspector.getByText(/Artist/)).toBeVisible();
  expect(inspector.getByText(/Photos/)).toBeVisible();
  expect(inspector.getByText("Portraits")).toBeVisible();
  expect(inspector.getByText("Sync unavailable")).toBeVisible();
  expect(inspector.queryByText("pathMarks.tip.deleteAllMarksOnThisPath")).toBeNull();
  expect(mocks.fetch).toHaveBeenCalledTimes(2);

  // Path status check fires only when the user clicks the button.
  await user.click(inspector.getByText("pathMarks.remote.check"));
  expect(await inspector.findByText("pathMarks.remote.missing")).toBeVisible();
  expect(request(2)).toEqual({ operation: "pathMarkStatus", id: 1, libraryEpoch: a.libraryEpoch });

  // File interactions on remote rows remain blocked and never call local filesystem APIs.
  fireEvent.drop(remoteRow, { dataTransfer: { getData: () => '["/local"]' } });
  fireEvent.doubleClick(remoteRow);
  fireEvent.contextMenu(remoteRow);
  fireEvent.keyDown(remoteRow, { key: "Delete" });
  expect(mocks.filesystem).not.toHaveBeenCalled();
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
});

it("does not refetch on device rename, aborts superseded reads on epoch change, and drops revoked devices", async () => {
  let finish!: (response: Response) => void;

  mocks.fetch.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const view = render(ui());

  await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));

  // Renaming the device must not trigger a refetch.
  bind({ ...a, name: "Renamed" });
  view.rerender(ui());
  expect(mocks.fetch).toHaveBeenCalledTimes(1);

  // Replacing library epoch aborts the previous in-flight request and starts a new read for the new epoch.
  mocks.fetch.mockResolvedValueOnce(page({ ...a, libraryEpoch: "replacement" }, [mark(7, path)]));
  bind({ ...a, libraryEpoch: "replacement" });
  view.rerender(ui());
  expect(mocks.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish(page(a, [mark(1, "/Stale")], 1)));
  expect(screen.queryByText("/Stale")).toBeNull();
  expect((await screen.findAllByText(path)).length).toBeGreaterThan(0);

  // Revoking the device immediately drops its rules and displays an inline warning banner.
  bind({ ...a, libraryEpoch: "replacement", available: false, errorCode: "ManagedSourceDenied" });
  view.rerender(ui());
  expect(screen.queryByText(path)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("federation.error.ManagedSourceDenied");
});

it("shows inline banners for offline or incompatible devices without blocking local paths and supports retry", async () => {
  bind({ ...a, available: false }, b);
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"code":"ManagementUpdateRequired"}', { status: 409 }))
    .mockResolvedValueOnce(page(b, [mark(10, path)]));

  render(ui());

  expect(screen.getAllByText(localPath).length).toBeGreaterThan(0);
  expect(screen.getByText("federation.error.ManagedSourceUnavailable")).toBeVisible();
  expect(await screen.findByText("pathMarks.remote.updateRequired")).toBeVisible();

  const retryButtons = screen.getAllByRole("button", { name: "common.action.retry" });

  fireEvent.click(retryButtons[0]);
  expect((await screen.findAllByText(path)).length).toBeGreaterThan(0);
  expect(mocks.refresh).toHaveBeenCalled();
});

it("searches across local and remote devices inline and filters by device", async () => {
  const user = userEvent.setup();

  mocks.fetch.mockResolvedValueOnce(
    page(a, [
      mark(1, path),
      { ...mark(2, path + "/Paris", PathMarkType.Property), property: { name: "Artist" } },
      {
        ...mark(3, path + "/Notes", PathMarkType.MediaLibrary),
        mediaLibraries: [{ name: "Archive" }],
      },
    ]),
  );

  render(ui());
  await screen.findByText(path + "/Paris");

  const input = screen.getByLabelText("pathMarks.remote.search");

  fireEvent.change(input, { target: { value: "artist" } });
  expect(screen.getAllByText(path + "/Paris").length).toBeGreaterThan(0);
  expect(screen.queryByText(localPath)).toBeNull();
  expect(screen.queryByText(path + "/Notes")).toBeNull();

  fireEvent.change(input, { target: { value: "ARCHIVE" } });
  expect(screen.getAllByText(path + "/Notes").length).toBeGreaterThan(0);

  fireEvent.change(input, { target: { value: "unknown-name" } });
  expect(await screen.findByText("pathMarks.inline.noMatchesAll")).toBeVisible();

  fireEvent.change(input, { target: { value: "" } });
  await screen.findByText(path + "/Paris");

  // Filter strictly to local device hides remote entries without clearing remote cache.
  const deviceFilterBar = within(screen.getByRole("group", { name: "management.deviceFilter" }));

  await user.click(deviceFilterBar.getByRole("button", { name: /federation\.thisDevice/ }));
  expect(screen.queryByText(path + "/Paris")).toBeNull();
  expect(screen.getAllByText(localPath).length).toBeGreaterThan(0);
  expect(mocks.filesystem).not.toHaveBeenCalled();
});

it("resolves extension group names lazily only through the selected remote owner", async () => {
  const feature = {
    ...mark(1, path),
    configJson: JSON.stringify({
      matchMode: PathMatchMode.Layer,
      layer: 1,
      extensionGroupIds: [123],
      fsTypeFilter: 1,
    }),
  };
  let finish!: (payload: unknown) => void;

  mocks.fetch.mockResolvedValueOnce(page(a, [feature]));
  mocks.sdk.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );

  render(ui());
  fireEvent.click(await screen.findByText(path));
  await screen.findByText("#123");
  expect(mocks.sdk).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "/federation/local/management/MediaA/request",
      body: { operation: "extensionGroups", libraryEpoch: a.libraryEpoch },
      showErrorToast: false,
    }),
  );
  await act(async () => finish({ code: 0, data: [{ id: 123, name: "Remote Video" }] }));
  await screen.findByText("Remote Video");
  expect(mocks.filesystem).not.toHaveBeenCalled();
});

it("rejects mismatched epochs, non-advancing cursors and stale path IDs", async () => {
  const signal = new AbortController().signal;

  mocks.fetch
    .mockResolvedValueOnce(page(b, []))
    .mockResolvedValueOnce(page(a, [mark(1, path)], 1))
    .mockResolvedValueOnce(page(a, [], 1))
    .mockResolvedValueOnce(
      reply({ libraryEpoch: a.libraryEpoch, path: "/renamed", id: 1, exists: true }),
    );
  await expect(readRemoteMarks(a, signal)).rejects.toThrow();
  await expect(readRemoteMarks(a, signal)).rejects.toThrow();
  await expect(checkRemotePath(a, mark(1, path), signal)).resolves.toBe("pathMarks.remote.changed");
  await expect(readRemoteMarks(local, signal)).rejects.toThrow("remote owner");
  expect(mocks.fetch).toHaveBeenCalledTimes(4);
});
