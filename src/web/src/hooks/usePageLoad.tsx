import type { DependencyList } from "react";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import PageLoading from "@/components/PageLoading";
import { Button } from "@/components/bakaui-next/base";

export function PageLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();

  return (
    <div className="flex h-full items-center justify-center gap-3 text-sm">
      <span role="alert">{t("common.error.failedToLoadData")}</span>
      <Button size="sm" onPress={onRetry}>
        {t("common.action.retry")}
      </Button>
    </div>
  );
}

/**
 * Run the page's read effect and provide a fallback only until it first succeeds.
 * A rejected request or an explicit false (SDK error code) permits retry.
 * Later reads (filters, pagination) leave the controls and existing content mounted.
 */
export function usePageLoad(
  load: (signal: AbortSignal) => Promise<boolean | void>,
  deps: DependencyList = [],
) {
  const [state, setState] = useState<"loading" | "failed" | "ready">("loading");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    const run = async () => {
      let loaded = false;

      try {
        loaded = (await load(signal)) !== false;
      } catch {
        // The SDK reports the request failure. Keep any already loaded content in place.
      }
      if (!signal.aborted)
        setState((current) => (loaded || current === "ready" ? "ready" : "failed"));
    };

    void run();

    return () => controller.abort();
  }, [attempt, ...deps]);

  if (state === "ready") return null;
  if (state === "loading") return <PageLoading />;

  return (
    <PageLoadError
      onRetry={() => {
        setState("loading");
        setAttempt((current) => current + 1);
      }}
    />
  );
}
