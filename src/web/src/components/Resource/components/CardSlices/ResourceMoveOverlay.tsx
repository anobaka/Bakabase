import React from "react";
import { useTranslation } from "react-i18next";

import { BTaskStopButton } from "@/components/BTask";
import { Button, Spinner } from "@/components/bakaui";
import { BTaskStatus } from "@/sdk/constants";
import { selectResourceMovingTask, useBTasksStore } from "@/stores/bTasks";
import {
  openMovePanel,
  selectPanelResourceReservation,
  useResourceMovePanelStore,
} from "@/stores/resourceMovePanel";

type Props = {
  resourceId: number;
  resourcePath?: string;
  sourceTabId?: string;
  sourceTabName?: string;
};

/**
 * Mounted ONLY while a resource is actively locked by a MoveResources task or draft reservation.
 * Isolating progress percentage & status text here avoids running move-overlay logic on idle cards.
 */
const ResourceMoveOverlay = React.memo(function ResourceMoveOverlay({
  resourceId,
  resourcePath,
  sourceTabId,
  sourceTabName,
}: Props) {
  const { t } = useTranslation();

  const movingTask = useBTasksStore((state) => selectResourceMovingTask(resourceId)(state));
  const moveReservation = useResourceMovePanelStore((state) =>
    selectPanelResourceReservation(resourceId, resourcePath)(state),
  );

  const moveStatus =
    moveReservation?.phase === "preview"
      ? t<string>("resourceMove.panel.preparing", "Preparing move")
      : movingTask?.status === BTaskStatus.WaitingForInput
        ? t<string>("resourceMove.panel.waitingForInput", "Needs attention")
        : movingTask?.status === BTaskStatus.Cancelling
          ? t<string>("resourceMove.panel.stopping", "Finishing current resource before stopping")
          : movingTask?.status === BTaskStatus.NotStarted
            ? t<string>("resourceMove.panel.queued", "Queued")
            : t<string>("resourceMove.status.moving");

  return (
    <div
      data-moving-overlay
      className="absolute inset-0 z-30 rounded bg-white/30 backdrop-blur-[2px] cursor-not-allowed group/moving"
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="absolute left-0 top-0 h-full transition-[width] duration-300 ease-out"
        style={{
          width: `${movingTask?.percentage ?? 0}%`,
          background:
            "linear-gradient(90deg, rgba(105, 226, 248, 0.15), rgba(105, 226, 248, 0.3))",
        }}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
        <div className="flex items-center gap-1 bg-[var(--theme-body-background)] px-3 py-1 rounded-md text-xs font-medium shadow-md">
          <Spinner size="sm" />
          {moveStatus}
          &nbsp;
          {movingTask?.percentage != null && `${movingTask.percentage}%`}
        </div>
        <div className="opacity-0 group-hover/moving:opacity-100 transition-opacity">
          {movingTask && movingTask.status !== BTaskStatus.Cancelling && (
            <BTaskStopButton color={"warning"} id={movingTask.id} size={"small"} />
          )}
          {!movingTask && moveReservation?.phase === "task" && (
            <Button
              size="sm"
              onPress={() => openMovePanel({ resources: [], sourceTabId, sourceTabName })}
            >
              {t<string>("resourceMove.panel.open", "Move panel")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
});

ResourceMoveOverlay.displayName = "ResourceMoveOverlay";

export default ResourceMoveOverlay;
