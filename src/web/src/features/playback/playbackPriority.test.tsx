import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PLAYBACK_PRIORITY,
  usePlaybackPriority,
  playbackMethodAvailability,
} from "./playbackPriority";

const fixture = vi.hoisted(() => ({ desktop: true, load: vi.fn(), patch: vi.fn() }));
vi.mock("@/sdk/BApi", () => ({
  default: {
    player: {
      getDevicePlaybackPreferences: fixture.load,
      setDevicePlaybackMethodPriority: fixture.patch,
    },
  },
}));
vi.mock("@/stores/remoteAccess", () => ({
  useUserSideActionsRunHere: () => fixture.desktop,
  useRemoteAccessStore: (select: (store: { context: string }) => unknown) =>
    select({ context: "known" }),
}));
vi.mock("@/utils/clientSurface", () => ({ isDesktopAppWindow: () => fixture.desktop }));

beforeEach(() => {
  vi.clearAllMocks();
  fixture.desktop = true;
  localStorage.clear();
  fixture.load.mockResolvedValue({
    code: 0,
    data: { methodPriority: [...DEFAULT_PLAYBACK_PRIORITY] },
  });
  fixture.patch.mockResolvedValue({ code: 0 });
});
afterEach(cleanup);

describe("device playback priority", () => {
  const reordered = ["builtIn", "remoteHttp", "remoteMapped", "localNative"] as const;
  it("shares one device read across resource cards and writes only the priority", async () => {
    const a = renderHook(usePlaybackPriority);
    const b = renderHook(usePlaybackPriority);
    await waitFor(() => expect(a.result.current.ready).toBe(true));
    expect(fixture.load).toHaveBeenCalledOnce();
    await act(async () => a.result.current.save(reordered));
    expect(fixture.patch).toHaveBeenCalledExactlyOnceWith(
      { methodPriority: [...reordered] },
      expect.objectContaining({ showErrorToast: false }),
    );
    expect(b.result.current.order).toEqual(reordered);
    await expect(
      a.result.current.save(["builtIn", "builtIn", "remoteMapped", "localNative"]),
    ).rejects.toThrow();
    expect(fixture.patch).toHaveBeenCalledOnce();
  });
  it("persists ordinary-browser ordering on the viewer without writing to the server", async () => {
    fixture.desktop = false;
    const a = renderHook(usePlaybackPriority);
    await waitFor(() => expect(a.result.current.ready).toBe(true));
    await act(async () => a.result.current.save(reordered));
    a.unmount();
    const b = renderHook(usePlaybackPriority);
    await waitFor(() => expect(b.result.current.order).toEqual(reordered));
    expect(JSON.parse(localStorage.getItem("bakabase.playback.methodPriority.v1")!)).toEqual(
      reordered,
    );
    expect(fixture.load).not.toHaveBeenCalled();
    expect(fixture.patch).not.toHaveBeenCalled();
  });
  it("never replaces a previously confirmed order after a refused save", async () => {
    const a = renderHook(usePlaybackPriority);
    await waitFor(() => expect(a.result.current.order).toEqual(DEFAULT_PLAYBACK_PRIORITY));
    fixture.patch.mockResolvedValue({ code: 400, message: "Refused" });
    await expect(a.result.current.save(reordered)).rejects.toThrow("Refused");
    expect(a.result.current.order).toEqual(DEFAULT_PLAYBACK_PRIORITY);
  });
  it("distinguishes an unmapped remote desktop, a local desktop and an ordinary browser", () => {
    const available = (desktop: boolean, remote: boolean, hasMappings: boolean) =>
      DEFAULT_PLAYBACK_PRIORITY.filter((method) =>
        playbackMethodAvailability(method, { desktop, remote, hasMappings }),
      );
    expect(available(true, true, false)).toEqual(["remoteHttp", "builtIn"]);
    expect(available(true, true, true)).toEqual(["remoteMapped", "remoteHttp", "builtIn"]);
    expect(available(true, false, true)).toEqual(["localNative", "builtIn"]);
    expect(available(false, true, true)).toEqual(["builtIn"]);
  });
});
