import type { BakabaseAbstractionsModelsDomainExtensionGroup as Group } from "@/sdk/Api";

import { useEffect, useState } from "react";

import BApi from "@/sdk/BApi";

export function useMarkExtensionGroups(enabled: boolean) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const cancel = new AbortController();

    setLoading(true);
    BApi.extensionGroup
      .getAllExtensionGroups({ showErrorToast: false, signal: cancel.signal })
      .then((r) => {
        if (cancel.signal.aborted) return;
        if (r.code || !r.data) throw new Error();
        setGroups(r.data);
        setFailed(false);
      })
      .catch(() => {
        if (!cancel.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!cancel.signal.aborted) setLoading(false);
      });
    const refresh = () => setAttempt((n) => n + 1);

    window.addEventListener("focus", refresh);

    return () => {
      cancel.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [attempt, enabled]);

  return { groups, failed, loading, retry: () => setAttempt((n) => n + 1) };
}
