import type { BakabaseServiceModelsViewDashboardOverviewViewModel } from "@/sdk/Api";

import { useEffect, useRef, useState } from "react";

import BApi from "@/sdk/BApi";

export function useDashboardOverview(refreshKey: number) {
  const [data, setData] = useState<BakabaseServiceModelsViewDashboardOverviewViewModel>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date>();

  const lastData = useRef(data);
  useEffect(() => {
    let cancelled = false;

    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const response = await BApi.dashboard.getDashboardOverview({ signal: controller.signal });
        if (response.code || !response.data) throw new Error("Dashboard overview unavailable");
        if (cancelled) return;
        lastData.current = response.data;
        setData(response.data);
        setError(false);
        setUpdatedAt(new Date());
      } catch {
        if (!cancelled) setError(true);
      } finally {
        if (!cancelled) {
          setLoading(false);
          // Complete a first sync and retire revoked libraries while the dashboard stays open.
          const peers = lastData.current?.sources?.filter(({ source }) => !source.isLocal);
          if (peers?.length) {
            const delay = peers.some(
              ({ overview, source }) =>
                !overview &&
                source.available &&
                !source.metadata?.denied &&
                !source.metadata?.sync.paused,
            )
              ? 10_000
              : 30_000;
            const poll = () => {
              if (document.hidden) timer = setTimeout(poll, delay);
              else void refresh();
            };
            timer = setTimeout(poll, delay);
          }
        }
      }
    };
    setLoading(true);
    setError(false);
    void refresh();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [refreshKey]);

  return { data, loading, error, updatedAt };
}
