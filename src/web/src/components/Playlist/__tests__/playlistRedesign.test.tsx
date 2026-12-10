import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import PlaylistCollection from "../Collection";
import BatchPlayButton from "../components/BatchPlayButton";
import PlaylistManagerModal from "../Manager";
import { extractErrorMessage, normalizeInterval } from "../utils";
import { PlaylistItemType } from "@/sdk/constants";

const mocks = vi.hoisted(() => ({
  nativeActions: false,
  getAllPlaylists: vi.fn(),
  getPlaylist: vi.fn(),
  addPlaylist: vi.fn(),
  putPlaylist: vi.fn(),
  patchPlaylist: vi.fn(),
  deletePlaylist: vi.fn(),
  getPlaylistFiles: vi.fn(),
  getResourcesByKeys: vi.fn(),
  searchResources: vi.fn(),
  getAllMediaLibraryV2: vi.fn(),
  localCandidates: vi.fn(),
  createPortal: vi.fn(),
  createWindow: vi.fn(),
  openFolder: vi.fn(),
  toastSuccess: vi.fn(),
  toastDanger: vi.fn(),
}));

const api = {
  playlist: {
    getAllPlaylists: mocks.getAllPlaylists,
    getPlaylist: mocks.getPlaylist,
    addPlaylist: mocks.addPlaylist,
    putPlaylist: mocks.putPlaylist,
    patchPlaylist: mocks.patchPlaylist,
    deletePlaylist: mocks.deletePlaylist,
    getPlaylistFiles: mocks.getPlaylistFiles,
  },
  resource: {
    getResourcesByKeys: mocks.getResourcesByKeys,
    searchResources: mocks.searchResources,
  },
  mediaLibraryV2: {
    getAllMediaLibraryV2: mocks.getAllMediaLibraryV2,
  },
  player: {
    getPlaylistBatchPlayCandidates: mocks.localCandidates,
    batchPlayPlaylist: vi.fn(),
    getBatchPlayCandidates: vi.fn(),
    batchPlayResources: vi.fn(),
  },
};

vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: () => {} },
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));
vi.mock("@/features/management/resourceContext", () => ({
  useResourceApi: () => api,
  useResourceOwner: () => undefined,
}));
vi.mock("@/stores/remoteAccess", () => ({
  useUserSideActionsRunHere: () => mocks.nativeActions,
}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({
    createPortal: mocks.createPortal,
    createWindow: mocks.createWindow,
  }),
}));
vi.mock("@/hooks/useOpenResourceDirectory", () => ({
  useOpenResourceDirectory: () => ({
    open: mocks.openFolder,
    label: "Open folder",
  }),
}));
vi.mock("@/components/bakaui", () => {
  const React = require("react");

  return {
    Button: ({ children, onPress, isDisabled, isLoading, startContent, ...rest }: any) => (
      <button
        disabled={Boolean(isDisabled || isLoading)}
        type="button"
        onClick={() => onPress?.()}
        {...rest}
      >
        {startContent}
        {children}
      </button>
    ),
    Divider: () => <hr />,
    Input: React.forwardRef(
      ({ value, onValueChange, errorMessage, label, placeholder, onKeyDown, ...rest }: any, ref: any) => (
        <div>
          {label && <label>{label}</label>}
          <input
            ref={ref}
            aria-label={rest["aria-label"] ?? label ?? placeholder}
            placeholder={placeholder}
            value={value ?? ""}
            onChange={(e) => onValueChange?.(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {errorMessage && <span role="alert">{errorMessage}</span>}
        </div>
      ),
    ),
    NumberInput: ({ value, onValueChange, label }: any) => (
      <div>
        {label && <label>{label}</label>}
        <input
          aria-label={label}
          type="number"
          value={Number.isFinite(value) ? value : ""}
          onChange={(e) =>
            onValueChange?.(e.target.value === "" ? Number.NaN : Number(e.target.value))
          }
        />
      </div>
    ),
    Modal: ({ visible, children, title }: any) =>
      visible ? (
        <div role="dialog">
          <div>{title}</div>
          {children}
        </div>
      ) : null,
    Spinner: () => <span>loading</span>,
    Tooltip: ({ children }: any) => children,
    Dropdown: ({ children, onOpenChange }: any) => (
      <div>
        <button type="button" onClick={() => onOpenChange?.(true)}>
          open-dropdown
        </button>
        {children}
      </div>
    ),
    DropdownTrigger: ({ children }: any) => children,
    DropdownMenu: ({ children }: any) => <div>{children}</div>,
    DropdownItem: ({ children }: any) => <div role="menuitem">{children}</div>,
    toast: {
      success: mocks.toastSuccess,
      danger: mocks.toastDanger,
    },
  };
});

const basePlaylists = [
  {
    id: 1,
    name: "Favorites",
    interval: 3000,
    order: 0,
    items: [{ type: PlaylistItemType.Resource, resourceId: 101 }],
  },
  {
    id: 2,
    name: "Empty List",
    interval: 5000,
    order: 1,
    items: [],
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.nativeActions = false;
  mocks.getAllPlaylists.mockResolvedValue({ code: 0, data: structuredClone(basePlaylists) });
  mocks.getPlaylist.mockImplementation(async (id: number) => ({
    code: 0,
    data: structuredClone(basePlaylists.find((p) => p.id === id)),
  }));
  mocks.getResourcesByKeys.mockResolvedValue({
    code: 0,
    data: [{ id: 101, displayName: "Movie Alpha", mediaLibraryName: "Movies", path: "/media/a.mkv" }],
  });
  mocks.getAllMediaLibraryV2.mockResolvedValue({
    code: 0,
    data: [{ id: 10, name: "Movies" }],
  });
  mocks.searchResources.mockResolvedValue({
    code: 0,
    totalCount: 2,
    data: [
      { id: 101, displayName: "Movie Alpha", mediaLibraryName: "Movies", path: "/media/a.mkv" },
      { id: 202, displayName: "Movie Beta", mediaLibraryName: "Movies", path: "/media/b.mkv" },
    ],
  });
  mocks.addPlaylist.mockResolvedValue({ code: 0, data: { id: 3, interval: 3000, order: 2 } });
  mocks.putPlaylist.mockResolvedValue({ code: 0 });
  mocks.deletePlaylist.mockResolvedValue({ code: 0 });
});

afterEach(cleanup);

describe("playlist utilities & error extraction", () => {
  it("normalizes NaN, empty, and negative intervals safely to non-negative integers", () => {
    expect(normalizeInterval(Number.NaN, 0)).toBe(0);
    expect(normalizeInterval(undefined, 0)).toBe(0);
    expect(normalizeInterval(-500, 0)).toBe(0);
    expect(normalizeInterval(2500.8, 0)).toBe(2500);
  });

  it("extracts readable server messages from Response rejections instead of [object Response]", async () => {
    const response = new Response(JSON.stringify({ message: "This server has no desktop." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });

    await expect(extractErrorMessage(response, "fallback")).resolves.toBe(
      "This server has no desktop.",
    );
  });

  it("displays parsed server error message in BatchPlayButton instead of [object Response]", async () => {
    mocks.localCandidates.mockRejectedValue(
      new Response(JSON.stringify({ message: "This server has no desktop." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    render(<BatchPlayButton playlistId={1} />);
    fireEvent.click(screen.getByText("open-dropdown"));
    expect(await screen.findByText("This server has no desktop.")).toBeInTheDocument();
    expect(screen.queryByText("[object Response]")).toBeNull();
  });
});

describe("PlaylistCollection popover", () => {
  it("hides external player action on headless/web servers and shows it on desktop", async () => {
    mocks.nativeActions = false;
    const { rerender } = render(<PlaylistCollection />);

    expect(await screen.findByText("Favorites")).toBeInTheDocument();
    expect(screen.queryByText("open-dropdown")).toBeNull();

    mocks.nativeActions = true;
    rerender(<PlaylistCollection />);
    expect(await screen.findByText("open-dropdown")).toBeInTheDocument();
  });

  it("validates empty and duplicate names inline and auto-adds resource in addingResourceId mode", async () => {
    render(<PlaylistCollection addingResourceId={303} />);
    expect(await screen.findByText("Favorites")).toBeInTheDocument();

    fireEvent.click(screen.getByText("playlist.action.create"));
    const input = screen.getByLabelText("playlist.label.name");
    const submitButtons = screen.getAllByText("playlist.action.create");
    const submitBtn = submitButtons[submitButtons.length - 1];

    fireEvent.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("playlist.label.nameRequired");
    expect(mocks.addPlaylist).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Favorites" } });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent("playlist.label.duplicateName");
    expect(mocks.addPlaylist).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "Weekend Watch" } });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(mocks.addPlaylist).toHaveBeenCalledWith({ name: "Weekend Watch" });
    expect(mocks.putPlaylist).toHaveBeenCalledWith(
      3,
      expect.objectContaining({
        id: 3,
        name: "Weekend Watch",
        items: [{ resourceId: 303, type: PlaylistItemType.Resource }],
      }),
    );
  });

  it("opens PlaylistManagerModal and closes popover when clicking Manage", async () => {
    const onRequestClose = vi.fn();

    render(<PlaylistCollection onRequestClose={onRequestClose} />);
    expect(await screen.findByText("Favorites")).toBeInTheDocument();
    fireEvent.click(screen.getByText("playlist.action.manage"));

    expect(onRequestClose).toHaveBeenCalledOnce();
    expect(mocks.createPortal).toHaveBeenCalledWith(
      PlaylistManagerModal,
      expect.objectContaining({ initialPlaylistId: 1 }),
    );
  });
});

describe("PlaylistManagerModal & ResourcePickerDrawer", () => {
  it("isolates draft edits, sanitizes cleared interval to 0, and supports batch-adding resources via search drawer", async () => {
    const onPlaylistsChange = vi.fn();

    render(<PlaylistManagerModal initialPlaylistId={1} onPlaylistsChange={onPlaylistsChange} />);
    expect(await screen.findByText("Movie Alpha")).toBeInTheDocument();

    // Clear interval input (simulates HeroUI NumberInput emitting NaN)
    const intervalInput = screen.getByLabelText("playlist.label.interval");

    fireEvent.change(intervalInput, { target: { value: "" } });

    // Open search & add resources drawer
    fireEvent.click(screen.getByText("playlist.action.addResources"));
    expect(await screen.findByText("Movie Beta")).toBeInTheDocument();
    expect(mocks.searchResources).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 20 }),
      expect.objectContaining({ saveSearch: false }),
      expect.anything(),
    );

    // Add Movie Beta into draft
    fireEvent.click(screen.getByText("playlist.label.addItHere"));
    fireEvent.click(screen.getByText("playlist.action.done"));
    expect(screen.getByText("Movie Beta")).toBeInTheDocument();

    // Save changes -> interval must be integer 0, never NaN/null, and include Movie Beta
    await act(async () => {
      fireEvent.click(screen.getByText("playlist.action.saveChanges"));
    });

    await waitFor(() => {
      expect(mocks.putPlaylist).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          id: 1,
          name: "Favorites",
          interval: 0,
          items: [
            { type: PlaylistItemType.Resource, resourceId: 101 },
            { type: PlaylistItemType.Resource, resourceId: 202 },
          ],
        }),
      );
    });
    expect(onPlaylistsChange).toHaveBeenCalledOnce();
  });
});
