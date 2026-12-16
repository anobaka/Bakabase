import type { TFunction } from "i18next";
import type { BakabaseServiceComponentsAppUpdateSourceView } from "@/sdk/Api";

import { create } from "zustand";

import { invalidateVersionCheck } from "./appVersionChecks";

import { toast } from "@/components/bakaui";
import { describeUpdateError } from "@/utils/describeUpdateError";
import BApi from "@/sdk/BApi";
import { UpdaterStatus } from "@/sdk/constants";

interface UpdaterProgress {
  status?: UpdaterStatus;
  percentage?: number;
  error?: string;
}

interface AppUpdaterState extends UpdaterProgress {
  sourceRevision: number;
  changingSource: boolean;
  saveSource: (baseUrl: string) => Promise<BakabaseServiceComponentsAppUpdateSourceView>;
  // Whether the user dismissed the failed-update banner for the current run.
  // In-memory only: a page reload / app restart resets it back to false.
  failureDismissed: boolean;
  update: (payload: UpdaterProgress) => void;
  dismissFailure: () => void;
}

export const useAppUpdaterStateStore = create<AppUpdaterState>((set, get) => ({
  status: undefined,
  percentage: undefined,
  error: undefined,
  failureDismissed: false,
  sourceRevision: 0,
  changingSource: false,
  saveSource: async (baseUrl) => {
    if (get().changingSource) throw new Error("Update source change already in progress.");
    set({ changingSource: true });
    try {
      const response = await BApi.updater.setAppUpdateSource(
        { baseUrl },
        { showErrorToast: false },
      );

      if (response.code || !response.data) throw new Error(response.message || "");
      invalidateVersionCheck();
      set((state) => ({ changingSource: false, sourceRevision: state.sourceRevision + 1 }));

      return response.data;
    } catch (error) {
      set({ changingSource: false });
      throw error;
    }
  },
  update: (payload) =>
    set((state) => {
      // A fresh, non-failed status means a new update cycle started, so a
      // previously dismissed failure should surface again if it fails anew.
      const failureDismissed =
        payload.status !== undefined && payload.status !== UpdaterStatus.Failed
          ? false
          : state.failureDismissed;

      return { ...state, ...payload, failureDismissed };
    }),
  dismissFailure: () => set({ failureDismissed: true }),
}));

// Both manual and automatic downloads use the same sanitized failure notification.
export async function startAppUpdate(t: TFunction) {
  try {
    const response = await BApi.updater.startUpdatingApp({ showErrorToast: false });

    if (response.code) throw new Error(response.message);
  } catch (error) {
    const explanation = describeUpdateError(error);

    toast.danger({
      title: t<string>("configuration.appInfo.failedToUpdateApp"),
      description: explanation ? t<string>(explanation.messageKey) : undefined,
    });
  }
}
