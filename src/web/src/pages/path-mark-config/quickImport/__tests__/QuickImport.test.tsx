import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import QuickImport from "../QuickImport";

import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";

const { preview, ensure, queue, mark, matches, addLibrary, getLibraries, pendingSearch } = vi.hoisted(() => ({
  preview: vi.fn(),
  ensure: vi.fn(),
  queue: vi.fn(),
  mark: vi.fn(),
  matches: vi.fn(),
  addLibrary: vi.fn(),
  getLibraries: vi.fn(),
  pendingSearch: vi.fn(),
}));
const translate = (key: string, values?: { count?: number }) =>
  key + (values?.count == null ? "" : ` ${values.count}`);

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));
vi.mock("@/sdk/BApi", () => ({
  default: {
    mediaLibraryV2: {
      getAllMediaLibraryV2: getLibraries,
      addMediaLibraryV2: addLibrary,
    },
    pathMark: {
      previewPathMarkMatchedPaths: preview,
      ensureQuickImport: ensure,
      startPathMarkSync: queue,
      getPathMark: mark,
      getPathMarkResources: matches,
    },
  },
}));
vi.mock("@/stores/pendingSearch", () => ({
  usePendingSearchStore: (select: any) => select({ setPendingSearch: pendingSearch }),
}));
vi.mock("@/stores/options", () => ({
  useResourceOptionsStore: (select: any) => select({ data: {} }),
}));
vi.mock("@/features/management/mediaLibraryChoiceOrder", () => ({
  useConfiguredMediaLibraryChoices: (choices: unknown[]) => ({ choices }),
}));
vi.mock("@/components/HelpCenter", () => ({ HelpCenterButton: () => null }));
vi.mock("@/components/FileSystemSelector", () => ({ FileSystemSelectorButton: () => null }));
vi.mock("@/components/FileExplorer", () => ({
  FileExplorer: ({ onSelected }: any) => (
    <button onClick={() => onSelected([{ path: "/films/Arrival", isDirectoryOrDrive: true }])}>
      Arrival
    </button>
  ),
}));
vi.mock("@/components/bakaui", () => ({
  Select: ({ selectedKeys }: any) => <span>library {selectedKeys[0]}</span>,
  Card: ({ children }: any) => <section>{children}</section>,
  CardBody: ({ children }: any) => <div>{children}</div>,
  Spinner: () => null,
}));

const Probe = () => {
  const [params] = useSearchParams();
  const { pathname, search } = useLocation();

  return pathname === "/resource" ? <p>{search}</p> : <QuickImport key={search} params={params} />;
};
const open = () =>
  render(
    <MemoryRouter initialEntries={["/path-mark-config?quick=1&path=%2Ffilms&libraryId=7"]}>
      <Probe />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.resetAllMocks();
  getLibraries.mockResolvedValue({ data: [{ id: 7, name: "Movies" }] });
  addLibrary.mockResolvedValue({ code: 0 });
  preview.mockResolvedValue({
    data: Array.from({ length: 8 }, (_, i) => ({ path: `/films/${i}` })),
  });
  ensure.mockResolvedValue({
    data: {
      matchedPathCount: 8,
      alreadyCollectedCount: 8,
      marks: [
        { id: 2, type: PathMarkType.Resource },
        { id: 3, type: PathMarkType.MediaLibrary },
      ],
    },
  });
  queue.mockResolvedValue({ code: 0 });
  mark.mockImplementation(async (id: number) => ({
    data: {
      id,
      type: id === 2 ? PathMarkType.Resource : PathMarkType.MediaLibrary,
      path: "/films",
      syncStatus: PathMarkSyncStatus.Synced,
    },
  }));
  matches.mockResolvedValue({ data: [{ id: 1 }], totalCount: 8 });
});
afterEach(cleanup);

describe("quick import", () => {
  it("keeps both save modes and navigation locked while a rule is being submitted", async () => {
    let rejectSave!: (reason: Error) => void;

    ensure.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        }),
    );
    open();
    fireEvent.click(screen.getByText("Arrival"));
    await screen.findByText("quickImport.previewCount 8");
    const save = screen.getByRole("button", { name: "quickImport.saveSync" });
    const saveOnly = screen.getByRole("button", { name: "quickImport.saveOnly" });
    const back = screen.getByRole("button", { name: "quickImport.fullEditor" });

    fireEvent.click(save);
    expect(save).toHaveAttribute("aria-busy", "true");
    expect(save).toBeDisabled();
    expect(saveOnly).toBeDisabled();
    expect(back).toBeDisabled();
    fireEvent.click(saveOnly);
    expect(ensure).toHaveBeenCalledTimes(1);
    rejectSave(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("offline");
    expect(save).toBeEnabled();
    expect(saveOnly).toBeEnabled();
    expect(back).toBeEnabled();
    expect(queue).not.toHaveBeenCalled();
    expect(screen.getByText("library 7")).toBeTruthy();
  });

  it("keeps the originating library, shows an honest sample, and opens every matched resource", async () => {
    open();
    fireEvent.click(screen.getByText("Arrival"));
    await screen.findByText("quickImport.previewCount 8");
    expect(screen.getByText("quickImport.sampleCount 5")).toBeTruthy();
    expect(screen.getByTitle("/films/0")).toHaveTextContent(/^0$/);
    expect(screen.getByText("library 7")).toBeTruthy();
    fireEvent.click(screen.getByText("quickImport.saveSync"));
    await screen.findByText("quickImport.resultCount 8");
    expect(screen.getByText("quickImport.allAlreadyCollected")).toBeTruthy();
    expect(ensure).toHaveBeenCalledWith(
      { mediaLibraryId: 7, resourceConfigJson: expect.any(String) },
      { path: "/films" },
    );
    expect(queue).toHaveBeenCalledWith([2, 3]);
    fireEvent.click(screen.getByText("quickImport.viewResults"));
    expect(await screen.findByText("?pathMarkId=2")).toBeTruthy();
  });
  it("retries only queueing if both marks were saved and sync failed to start", async () => {
    queue.mockRejectedValueOnce(new Error("offline"));
    let status = PathMarkSyncStatus.Pending;

    mark.mockImplementation(async (id: number) => ({
      data: {
        id,
        type: id === 2 ? PathMarkType.Resource : PathMarkType.MediaLibrary,
        path: "/films",
        syncStatus: status,
      },
    }));
    open();
    fireEvent.click(screen.getByText("Arrival"));
    await screen.findByText("quickImport.previewCount 8");
    fireEvent.click(screen.getByText("quickImport.saveSync"));
    await screen.findByText("quickImport.queueFailed");
    status = PathMarkSyncStatus.Synced;
    fireEvent.click(screen.getByText("pathMarkConfig.action.syncNow"));
    await waitFor(() => expect(queue).toHaveBeenCalledTimes(2));
    await screen.findByText("quickImport.resultCount 8");
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it("allows creating a media library inline and browsing results visually in Resources", async () => {
    getLibraries
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: [{ id: 12, name: "Anime" }] });

    render(
      <MemoryRouter initialEntries={["/path-mark-config?quick=1&path=%2Ffilms"]}>
        <Probe />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText("Arrival"));
    await screen.findByText("quickImport.previewCount 8");

    fireEvent.click(screen.getByRole("button", { name: "quickImport.createLibrary" }));
    fireEvent.change(screen.getByLabelText("quickImport.newLibraryName"), {
      target: { value: "Anime" },
    });
    fireEvent.click(screen.getByRole("button", { name: "quickImport.createAndSelect" }));

    await waitFor(() => expect(addLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Anime", paths: [] }),
      expect.anything(),
    ));
    expect(await screen.findByText("library 12")).toBeTruthy();

    fireEvent.click(screen.getByText("quickImport.saveSync"));
    await screen.findByText("quickImport.resultCount 8");
    fireEvent.click(screen.getByRole("button", { name: "quickImport.browseInLibrary" }));
    expect(pendingSearch).toHaveBeenCalled();
  });
});
