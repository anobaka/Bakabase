import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LuRefreshCw } from "react-icons/lu";

import { DATA_SYNC_ROUTE, dataSyncRestoreRoute } from "../routes";
import { useDataSyncWindow } from "../hooks/useDataSyncWindow";
import { useDataSyncStore } from "../stores/dataSync";
import { overallStatus, pendingRequestsLine, sentences, waitingElsewhereLine } from "../viewModels";

import { toneDot } from "./common";

import { Button, Tooltip } from "@/components/bakaui";

/** How often the indicator reads the overview again while nothing pushes it. */
export const INDICATOR_REFRESH_MS = 60_000;

/**
 * Data sync at a glance, next to the notifications: two turning arrows with a dot for how it
 * is going, a bubble with what needs you, and a hollow one while other devices hold decisions
 * nobody has taken there. Its tooltip is the status line; a click opens the page.
 *
 * Hidden while data sync is off — no links, no readers, no requests — and in a window that may
 * not use data sync at all. Requests waiting for an answer here are said in the tooltip too. Driven by the data sync store: the overview, read on mount and
 * every minute, and the hub's status pushes in between. While this device waits for a decision
 * after a restore, a click opens the restore panel.
 */
export function useDataSyncStatusIndicator(withLabel = false, onNavigate?: () => void) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const reachable = useDataSyncWindow();
  const status = useDataSyncStore((state) => state.status);
  // A restore waiting for a decision is what the page opens on (spec §9.5).
  const restorePending = useDataSyncStore((state) => state.overview?.restorePending ?? false);
  const reach = useDataSyncStore((state) => state.reach);
  const load = useDataSyncStore((state) => state.load);
  const usable = (reachable === "allowed" || reachable === "unknown") && reach !== "refused";

  useEffect(() => {
    if (!usable) return;
    void load();
    const timer = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) void load();
    }, INDICATOR_REFRESH_MS);

    return () => clearInterval(timer);
  }, [usable, load]);

  const line = usable ? overallStatus(t, status) : undefined;

  if (!line || !status) return null;
  const more = [waitingElsewhereLine(t, status), pendingRequestsLine(t, status, line)].filter(
    (text): text is string => !!text,
  );
  // Named as what it is — it stands next to the notifications — then how it is.
  const label = t("dataSync.indicator.label", { status: sentences(t, [line.text, ...more]) });

  return (
    <Tooltip
      content={
        <div className="space-y-0.5 text-xs">
          <p>{line.text}</p>
          {more.map((text) => (
            <p key={text} className="text-default-500">
              {text}
            </p>
          ))}
        </div>
      }
    >
      <Button
        aria-label={label}
        className={
          withLabel ? "h-8 w-full justify-start gap-2 px-2 text-xs" : "relative h-8 w-8 min-w-8"
        }
        color="default"
        data-level={status.level}
        data-testid="data-sync-indicator"
        isIconOnly={!withLabel}
        variant="light"
        onPress={() => {
          onNavigate?.();
          navigate(restorePending ? dataSyncRestoreRoute : DATA_SYNC_ROUTE);
        }}
      >
        <span className="relative inline-flex shrink-0 p-0.5">
          <LuRefreshCw aria-hidden size={16} />
          <span
            aria-hidden
            className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-1 ring-background ${toneDot[line.tone]}`}
            data-testid="data-sync-indicator-dot"
            data-tone={line.tone}
          />
          {status.openItems > 0 && (
            <span
              aria-hidden
              className="absolute -right-2 -top-2 min-w-3 rounded-full bg-warning px-0.5 text-[9px] font-semibold leading-3 text-warning-foreground"
              data-testid="data-sync-indicator-count"
            >
              {status.openItems > 99 ? "99+" : status.openItems}
            </span>
          )}
          {status.peersNeedingDecisions > 0 && (
            <span
              aria-hidden
              className="absolute -left-2 -top-2 min-w-3 rounded-full border border-warning bg-background px-0.5 text-[9px] font-semibold leading-3 text-warning-700 dark:text-warning"
              data-testid="data-sync-indicator-elsewhere"
            >
              {status.peersNeedingDecisions > 99 ? "99+" : status.peersNeedingDecisions}
            </span>
          )}
        </span>
        {withLabel && t("menu.dataSync")}
      </Button>
    </Tooltip>
  );
}

export default function DataSyncStatusIndicator() {
  return useDataSyncStatusIndicator();
}
