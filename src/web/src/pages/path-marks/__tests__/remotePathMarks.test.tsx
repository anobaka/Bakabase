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
vi.mock("@/components/Chips/BetaChip", () => ({ default: () => null }));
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
const tab = (name: RegExp) => screen.getByRole("button", { name });
const path = "D:/Media/Art";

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
  for (const name of ["clientWidth", "clientHeight", "offsetWidth", "offsetHeight"] as const)
    vi.spyOn(HTMLElement.prototype, name, "get").mockReturnValue(
      name.endsWith("Width") ? 1100 : 500,
    );
  mocks.local.mockReturnValue({
    allMarks: [],
    pathErrorsMap: new Map(),
    getGroupedMarks: () => [],
    loading: false,
  });
  bind(a, b);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("loads only the chosen owner and checks a path by mark ID only after a user request", async () => {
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
  expect(screen.getByText("Local sync")).toBeVisible();
  expect(mocks.fetch).not.toHaveBeenCalled();
  await user.click(tab(/MediaA/));
  const row = await screen.findByText(path);

  expect(screen.queryByText("Local sync")).toBeNull();
  expect(screen.queryByText("Local settings")).toBeNull();
  expect(screen.queryByText("pathMarks.action.configureMarks")).toBeNull();
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  expect(request(0)).toEqual({
    operation: "pathMarks",
    query: { afterId: ["0"], limit: ["100"] },
    libraryEpoch: a.libraryEpoch,
  });
  expect(request(1).query.afterId).toEqual(["1"]);
  expect(mocks.fetch.mock.calls[0][0]).toContain("/management/MediaA/request");
  await user.click(row);
  const inspector = within(screen.getByRole("complementary"));

  expect(inspector.getByText("common.label.resource")).toBeVisible();
  expect(inspector.getByText(/Artist/)).toBeVisible();
  expect(inspector.getByText(/Photos/)).toBeVisible();
  expect(inspector.getByText("Portraits")).toBeVisible();
  expect(inspector.getByText("Sync unavailable")).toBeVisible();
  expect(inspector.queryByText("common.action.edit")).toBeNull();
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  await user.click(inspector.getByText("pathMarks.remote.check"));
  expect(await inspector.findByText("pathMarks.remote.missing")).toBeVisible();
  expect(request(2)).toEqual({ operation: "pathMarkStatus", id: 1, libraryEpoch: a.libraryEpoch });
  fireEvent.drop(row, { dataTransfer: { getData: () => '["/local"]' } });
  fireEvent.doubleClick(row);
  fireEvent.contextMenu(row);
  fireEvent.keyDown(row, { key: "Delete" });
  expect(mocks.filesystem).not.toHaveBeenCalled();
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
  await user.click(tab(/federation.thisDevice/));
  expect(screen.getByText("Local sync")).toBeVisible();
  expect(screen.queryByText(path)).toBeNull();
});

it("aborts superseded pages and does not relaunch a read on a metadata tick", async () => {
  let finish!: (response: Response) => void;

  mocks.fetch
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce(page(b, []));
  const view = render(ui());

  fireEvent.click(tab(/MediaA/));
  await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
  fireEvent.click(tab(/MediaB/));
  expect(await screen.findByText("pathMarks.empty.noPathMarks")).toBeVisible();
  expect(mocks.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish(page(a, [mark(1, path)], 1)));
  expect(screen.queryByText(path)).toBeNull();
  bind(a, { ...b, name: "Renamed" });
  view.rerender(ui());
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
  bind(a, { ...b, libraryEpoch: "replacement" });
  view.rerender(ui());
  expect(screen.getByText("management.error.sourceRemoved")).toBeVisible();
  expect(screen.queryByText("Local sync")).toBeNull();
  expect(mocks.fetch).toHaveBeenCalledTimes(2);
});

it("supports retry and distinguishes offline, incompatible, and empty sources", async () => {
  bind({ ...a, available: false }, b);
  mocks.fetch
    .mockResolvedValueOnce(new Response('{"code":"ManagementUpdateRequired"}', { status: 409 }))
    .mockResolvedValueOnce(page(b, []));
  render(ui());
  fireEvent.click(tab(/MediaA/));
  expect(screen.getByText("federation.error.ManagedSourceUnavailable")).toBeVisible();
  expect(mocks.fetch).not.toHaveBeenCalled();
  fireEvent.click(tab(/MediaB/));
  await screen.findByText("pathMarks.remote.updateRequired");
  fireEvent.click(tab(/common.action.retry/));
  expect(await screen.findByText("pathMarks.empty.noPathMarks")).toBeVisible();
  expect(mocks.refresh).toHaveBeenCalled();
});

it("binds the first reported epoch on reconnect and drops a revoked device's results", async () => {
  bind({ ...a, available: false, libraryEpoch: "" });
  mocks.fetch.mockResolvedValueOnce(page(a, [mark(1, path)]));
  const view = render(ui());

  fireEvent.click(tab(/MediaA/));
  expect(screen.getByRole("alert")).toHaveTextContent("federation.error.ManagedSourceUnavailable");
  expect(mocks.fetch).not.toHaveBeenCalled();
  bind(a);
  view.rerender(ui());
  await screen.findByText(path);
  bind({ ...a, available: false, errorCode: "ManagedSourceDenied" });
  view.rerender(ui());
  expect(screen.queryByText(path)).toBeNull();
  expect(screen.getByRole("alert")).toHaveTextContent("federation.error.ManagedSourceDenied");
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it("searches the entire tree and keeps the filter available when no rule matches", async () => {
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
  const key = "bakabase-file-explorer:virtual:view";

  localStorage.setItem(key, JSON.stringify({ view: "grid", size: 180 }));
  const original = localStorage.getItem(key);

  render(ui());
  await user.click(tab(/MediaA/));
  await screen.findByText("Paris");
  const input = screen.getByLabelText("pathMarks.remote.search");

  fireEvent.change(input, { target: { value: "unknown-name" } });
  await screen.findByText("pathMarks.remote.noMatches");
  expect(input).toBeVisible();
  fireEvent.change(input, { target: { value: "artist" } });
  await screen.findByText(path + "/Paris");
  expect(screen.queryByText("Notes")).toBeNull();
  fireEvent.change(input, { target: { value: "ARCHIVE" } });
  await screen.findByText(path + "/Notes");
  fireEvent.change(input, { target: { value: "" } });
  await screen.findByText("Paris");
  await user.click(tab(/fileExplorer.view.choose/));
  await user.click(
    await screen.findByRole("menuitemradio", { name: "fileExplorer.view.thumbnails" }),
  );
  await user.click(tab(/federation.thisDevice/));
  expect(localStorage.getItem(key)).toBe(original);
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
  expect(mocks.filesystem).not.toHaveBeenCalled();
});

it("renders IDs first, then resolves extension group names only through the selected owner", async () => {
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
  fireEvent.click(tab(/MediaA/));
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
