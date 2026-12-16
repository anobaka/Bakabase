import type {
  BakabaseAbstractionsModelsInputPathMarkCopyItem as CopyItem,
  BakabaseAbstractionsModelsViewPathMarkCopyResult as CopyResult,
} from "@/sdk/Api";

import { useEffect, useState } from "react";

import { setStorageKey } from "./model";

import BApi from "@/sdk/BApi";
import { getManagementSources } from "@/features/management/api";

export async function currentLibrary(signal?: AbortSignal) {
  const owner = (await getManagementSources(signal)).find((s) => s.isLocal && s.available);

  return setStorageKey(owner?.serverId, owner?.libraryEpoch);
}

export interface Plan {
  items: CopyItem[];
  targetRoot: string;
  // A saved set contains owner-local references. Never use another server's IDs.
  savedIn?: string;
}

export async function requestCopy(
  plan: Plan,
  review?: CopyResult,
  confirmConflicts = false,
  signal?: AbortSignal,
) {
  const { items, targetRoot, savedIn } = plan;

  if (savedIn && (await currentLibrary(signal)) !== savedIn) throw new Error("Library changed");
  if (signal?.aborted) return;

  const response = await BApi.pathMark.copyPathMarks(
    {
      items,
      previewOnly: !review,
      revision: review?.revision,
      confirmConflicts,
    },
    { targetRoot },
    { signal, showErrorToast: false },
  );

  if (
    response.code ||
    !response.data ||
    response.data.rows.length !== items.length ||
    !response.data.revision
  )
    throw new Error("Failed to verify copy");

  return response.data;
}

export function useCopyPreview(plan: Plan) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ plan: Plan; attempt: number; data?: CopyResult }>();

  useEffect(() => {
    if (!plan.items.length) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await requestCopy(plan, undefined, false, controller.signal);

        if (!controller.signal.aborted) setState({ plan, attempt, data });
      } catch {
        if (!controller.signal.aborted) setState({ plan, attempt });
      }
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [plan, attempt]);

  // Drop an old preview immediately, even during the debounce or a retry.
  const current = state?.plan === plan && state.attempt === attempt ? state : undefined;

  return {
    data: current?.data,
    failed: !!current && !current.data,
    refresh: () => setAttempt((v) => v + 1),
  };
}
