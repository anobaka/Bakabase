import { useSyncExternalStore } from "react";

import BApi from "@/sdk/BApi";
import { useRemoteAccessStore, useUserSideActionsRunHere } from "@/stores/remoteAccess";
import { isDesktopAppWindow } from "@/utils/clientSurface";

import { DEFAULT_PLAYBACK_PRIORITY, type PlaybackMethod } from "./playbackMethods";

export * from "./playbackMethods";

const browserKey = "bakabase.playback.methodPriority.v1";

type PriorityState = {
  order: readonly PlaybackMethod[];
  ready: boolean;
  error: boolean;
  supportsTransport: boolean;
};
const initialState: PriorityState = {
  order: DEFAULT_PLAYBACK_PRIORITY,
  ready: false,
  error: false,
  supportsTransport: false,
};

function validOrder(value: unknown): value is PlaybackMethod[] {
  return (
    Array.isArray(value) &&
    value.length === DEFAULT_PLAYBACK_PRIORITY.length &&
    DEFAULT_PLAYBACK_PRIORITY.every((method) => value.includes(method))
  );
}

function preferenceStore(desktop: boolean) {
  let state = initialState;
  let pending: Promise<void> | undefined;
  let revision = 0;
  const listeners = new Set<() => void>();
  const update = (next: PriorityState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const load = async () => {
    const read = ++revision;
    try {
      let value: unknown;
      if (desktop) {
        const response = await BApi.player.getDevicePlaybackPreferences({
          showErrorToast: false,
          signal: AbortSignal.timeout(8000),
        });
        if (response.code || !response.data) throw new Error("Playback preferences unavailable");
        value = response.data.methodPriority;
      } else {
        const stored = localStorage.getItem(browserKey);
        if (stored) value = JSON.parse(stored);
      }
      if (value != null && !validOrder(value)) throw new Error("Invalid playback method priority");
      if (read === revision)
        update({
          order: validOrder(value) ? value : DEFAULT_PLAYBACK_PRIORITY,
          ready: true,
          error: false,
          supportsTransport: desktop && validOrder(value),
        });
    } catch {
      if (read === revision) update({ ...state, ready: true, error: true });
    }
  };
  const reload = () => {
    if (!pending)
      pending = load().finally(() => {
        pending = undefined;
      });
    return pending;
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === browserKey || event.key === null) void reload();
  };

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener("focus", reload);
        if (!desktop) window.addEventListener("storage", onStorage);
        void reload();
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          window.removeEventListener("focus", reload);
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    reload,
    async save(order: readonly PlaybackMethod[]) {
      if (!validOrder(order)) throw new Error("Invalid playback method priority");
      if (desktop) {
        const response = await BApi.player.setDevicePlaybackMethodPriority(
          { methodPriority: [...order] },
          { showErrorToast: false, signal: AbortSignal.timeout(8000) },
        );
        if (response.code)
          throw new Error(response.message || "Could not save playback preferences");
      } else {
        localStorage.setItem(browserKey, JSON.stringify(order));
      }
      ++revision;
      update({ order: [...order], ready: true, error: false, supportsTransport: desktop });
    },
  };
}

// All resource cards in a window share one request and one focus/storage listener.
const desktopPrefs = preferenceStore(true);
const browserPrefs = preferenceStore(false);
const waitingForContext = {
  getSnapshot: () => initialState,
  subscribe: () => () => {},
  reload: async () => {},
  save: async () => {
    throw new Error("Playback device is not ready");
  },
};

export function usePlaybackPriority() {
  const bridge = useUserSideActionsRunHere();
  const asking = useRemoteAccessStore((s) => s.context === "asking");
  const store = !isDesktopAppWindow()
    ? browserPrefs
    : asking
      ? waitingForContext
      : bridge
        ? desktopPrefs
        : browserPrefs;
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  return { ...state, reload: store.reload, save: store.save };
}
