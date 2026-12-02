import type { ReactNode } from "react";
import type { BakabaseInsideWorldModelsConfigsUIOptionsUIResourceOptions as ResourceOptions } from "@/sdk/Api";

import { createContext, useCallback, useContext, useMemo, useReducer } from "react";
import { create } from "zustand";

import BApi from "@/sdk/BApi";
import { useUiOptionsStore } from "@/stores/options";

type Changes = Partial<ResourceOptions>;
type TrackSave = <T>(operation: Promise<T>) => Promise<T>;
export type SaveStatus = "idle" | "saving" | "saved" | "failed";

const SaveContext = createContext<TrackSave>((operation) => operation);
const StatusContext = createContext<SaveStatus>("idle");

type SaveState = { pending: number; status: SaveStatus; failed: boolean };
function saveReducer(state: SaveState, event: "start" | "success" | "failure"): SaveState {
  if (event === "start") {
    return {
      pending: state.pending + 1,
      status: "saving",
      failed: state.pending > 0 && state.failed,
    };
  }

  const pending = state.pending - 1;
  const failed = state.failed || event === "failure";
  return { pending, failed, status: pending > 0 ? "saving" : failed ? "failed" : "saved" };
}

export function ResourceSettingsProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(saveReducer, { pending: 0, status: "idle", failed: false });
  const trackSave = useCallback<TrackSave>(async (operation) => {
    dispatch("start");
    try {
      const result = await operation;
      dispatch("success");
      return result;
    } catch (error) {
      dispatch("failure");
      throw error;
    }
  }, []);

  return (
    <SaveContext.Provider value={trackSave}>
      <StatusContext.Provider value={state.status}>{children}</StatusContext.Provider>
    </SaveContext.Provider>
  );
}

export const useResourceSettingsFeedback = () => useContext(SaveContext);
export const useResourceSettingsStatus = () => useContext(StatusContext);

// The API replaces Resource as a whole. Serialize modal edits across close/reopen,
// and keep unsaved fields separate from the authoritative options pushed by the server.
const usePendingEdits = create<{ edits: Changes[] }>(() => ({ edits: [] }));
let lastWrite = Promise.resolve();

function saveChanges(changes: Changes): Promise<void> {
  usePendingEdits.setState((state) => ({ edits: [...state.edits, changes] }));
  const write = lastWrite
    .then(async () => {
      let resource = useUiOptionsStore.getState().data.resource;
      if (!resource) {
        const response = await BApi.options.getUiOptions();
        if (response.code || !response.data?.resource) throw new Error(response.message);
        resource = response.data.resource;
      }

      const response = await BApi.options.patchUiOptions({ resource: { ...resource, ...changes } });
      if (response.code) throw new Error(response.message);

      const store = useUiOptionsStore.getState();
      store.update({ resource: { ...(store.data.resource ?? resource), ...changes } });
    })
    .finally(() => {
      usePendingEdits.setState((state) => ({
        edits: state.edits.filter((edit) => edit !== changes),
      }));
    });
  lastWrite = write.catch(() => {});
  return write;
}

export function useResourceSettings() {
  const stored = useUiOptionsStore((state) => state.data.resource);
  const edits = usePendingEdits((state) => state.edits);
  const options = useMemo(
    () =>
      stored && edits.length
        ? edits.reduce<ResourceOptions>((value, edit) => ({ ...value, ...edit }), stored)
        : stored,
    [stored, edits],
  );
  const trackSave = useResourceSettingsFeedback();
  const patch = useCallback(
    (changes: Changes) => trackSave(saveChanges(changes)).catch(() => {}),
    [trackSave],
  );
  return { options, patch };
}
