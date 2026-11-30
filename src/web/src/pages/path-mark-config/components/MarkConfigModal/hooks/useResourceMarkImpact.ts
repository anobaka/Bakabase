import type { BakabaseAbstractionsModelsInputResourceMarkChangePreview as Impact } from "@/sdk/Api";

import { useEffect, useState } from "react";

import BApi from "@/sdk/BApi";

export function useResourceMarkImpact(markId?: number, configJson?: string) {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([markId, configJson, attempt]);
  const [state, setState] = useState<{ key: string; data?: Impact; error?: boolean }>();

  useEffect(() => {
    if (!markId) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await BApi.pathMark.previewResourceMarkChange(
          markId,
          { configJson },
          {
            signal: controller.signal,
            showErrorToast: false,
          },
        );

        if (result.code || !result.data?.revision) throw new Error();
        if (!controller.signal.aborted) setState({ key, data: result.data });
      } catch {
        if (!controller.signal.aborted) setState({ key, error: true });
      }
    }, 300);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, markId, configJson]);

  return {
    data: state?.key === key ? state.data : undefined,
    error: state?.key === key && state.error,
    retry: () => setAttempt((value) => value + 1),
  };
}
