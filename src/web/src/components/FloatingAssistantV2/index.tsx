import type { DockedEdge, TaskActivity } from "./types";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import "./index.scss";
import { useStateMachine } from "./hooks/useStateMachine";
import { useBakaDraggable } from "./hooks/useDraggable";
import { useAutonomousBehavior } from "./hooks/useAutonomousBehavior";
import BakaCharacter from "./components/BakaCharacter";
import ChatPanel from "./components/ChatPanel";
import TaskPopover from "./components/TaskPopover";
import { BAKA_SIZE, REDOCK_DELAY, WAVING_BYE_DURATION } from "./constants";

import { Popover } from "@/components/bakaui";
import { useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus } from "@/sdk/constants";

const HOVER_HITBOX_EXTRA = 24;
const TASK_PANEL_PLACEMENT = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
} as const;

function useTaskActivity(): TaskActivity {
  // Subscribe to the ID, not every progress tick. Only wink when the last
  // running task actually completes (a pause, removal or reset also stops it).
  const runningId = useBTasksStore(
    (s) => s.tasks.find((t) => t.status === BTaskStatus.Running)?.id,
  );
  const previous = useRef(runningId);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    const last = previous.current;

    previous.current = runningId;
    if (runningId !== undefined) {
      setCompleted(false);

      return;
    }
    if (last === undefined) return;
    const task = useBTasksStore.getState().tasks.find((t) => t.id === last);

    if (task?.status !== BTaskStatus.Completed) return;
    setCompleted(true);
    const timer = setTimeout(() => setCompleted(false), 1600);

    return () => clearTimeout(timer);
  }, [runningId]);

  return runningId !== undefined ? "working" : completed ? "completed" : "idle";
}

const FloatingAssistantV2: React.FC = () => {
  const { t } = useTranslation();
  const { machine, send } = useStateMachine();
  const mouseOverRef = useRef(false);
  const redockTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const wavingTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const [popoverVisible, setPopoverVisible] = useState(false);
  const taskActivity = useTaskActivity();
  const isDocked = machine.state === "docked" || machine.state === "peeking";

  const machineRef = useRef(machine);

  machineRef.current = machine;

  const onDragStart = useCallback(() => {
    send({ type: "DRAG_START" });
  }, [send]);

  const onDragEnd = useCallback(
    (nearEdge: DockedEdge | null) => {
      send({ type: "DRAG_END", nearEdge });
    },
    [send],
  );

  const { position, handleMouseDown, isDragging, isDraggingState, undockFromEdge, redockToEdge } =
    useBakaDraggable(onDragStart, onDragEnd, isDocked ? machine.dockedEdge : null);

  useAutonomousBehavior(machine.state, machine.idlePose, send);

  // ---- Auto-redock logic ----

  const cancelRedock = useCallback(() => {
    clearTimeout(redockTimerRef.current);
    clearTimeout(wavingTimerRef.current);
  }, []);

  const scheduleRedock = useCallback(() => {
    clearTimeout(redockTimerRef.current);
    clearTimeout(wavingTimerRef.current);
    redockTimerRef.current = setTimeout(() => {
      const m = machineRef.current;

      if (mouseOverRef.current) return;
      if (!m.undockedByHover) return;
      if (m.state === "clicked" || m.state === "chatting" || m.state === "dragging") return;

      send({ type: "UNDOCK" });

      wavingTimerRef.current = setTimeout(() => {
        if (mouseOverRef.current) {
          send({ type: "HOVER_ENTER" });

          return;
        }
        const m2 = machineRef.current;

        redockToEdge(m2.dockedEdge);
        send({ type: "REDOCK" });
      }, WAVING_BYE_DURATION);
    }, REDOCK_DELAY);
  }, [redockToEdge, send]);

  useEffect(() => {
    if (popoverVisible) {
      cancelRedock();
    } else if (machine.state === "hovered" && machine.undockedByHover && !mouseOverRef.current) {
      scheduleRedock();
    }
  }, [popoverVisible, machine.state, machine.undockedByHover, cancelRedock, scheduleRedock]);

  useEffect(() => {
    return () => {
      clearTimeout(redockTimerRef.current);
      clearTimeout(wavingTimerRef.current);
    };
  }, []);

  // ---- Event handlers ----

  const handleTaskPanelChange = useCallback(
    (open: boolean) => {
      if (!open) {
        setPopoverVisible(false);

        return;
      }
      if (isDragging()) return;

      if (machine.state === "chatting") {
        send({ type: "CLOSE_CHAT" });

        return;
      }
      cancelRedock();
      if (machine.state === "waving-bye") {
        send({ type: "HOVER_ENTER" });
      }
      setPopoverVisible(true);
    },
    [isDragging, machine.state, send, cancelRedock],
  );

  const handleDoubleClick = useCallback(() => {
    if (isDragging()) return;
    cancelRedock();
    setPopoverVisible(false); // close popover if open
    send({ type: "OPEN_CHAT" });
  }, [isDragging, send, cancelRedock]);

  const handleOpenChatFromPopover = useCallback(() => {
    setPopoverVisible(false);
    cancelRedock();
    send({ type: "OPEN_CHAT" });
  }, [send, cancelRedock]);

  const handleMouseEnter = useCallback(() => {
    mouseOverRef.current = true;
    cancelRedock();
    if (isDragging()) return;
    if (machine.state === "waving-bye") {
      send({ type: "HOVER_ENTER" });

      return;
    }
    const wasDocked = machine.state === "docked" || machine.state === "peeking";

    send({ type: "HOVER_ENTER" });
    if (wasDocked) {
      undockFromEdge(machine.dockedEdge);
    }
  }, [isDragging, machine.state, machine.dockedEdge, send, undockFromEdge, cancelRedock]);

  const handleMouseLeave = useCallback(() => {
    mouseOverRef.current = false;
    if (
      popoverVisible ||
      machine.state === "clicked" ||
      machine.state === "chatting" ||
      machine.state === "waving-bye"
    )
      return;
    if (machine.undockedByHover) {
      scheduleRedock();
    } else {
      send({ type: "HOVER_LEAVE" });
    }
  }, [popoverVisible, machine.state, machine.undockedByHover, send, scheduleRedock]);

  const handleCloseChat = useCallback(() => {
    send({ type: "CLOSE_CHAT" });
  }, [send]);

  const cursorClass = isDraggingState ? "cursor-grabbing" : "cursor-grab";

  return (
    <>
      {isDocked && (
        <div
          className="baka-dock-hitbox"
          data-edge={machine.dockedEdge}
          style={getDockHitboxStyle(machine.dockedEdge, position)}
          onMouseEnter={handleMouseEnter}
        />
      )}
      <Popover
        disableAnimation
        classNames={{ content: "bk-task-surface" }}
        data-bk-density="compact"
        placement={TASK_PANEL_PLACEMENT[machine.dockedEdge]}
        trigger={
          <div
            aria-label={t("floatingAssistant.label.taskList")}
            className={`baka-assistant-v2 baka-state-${machine.state} ${cursorClass}`}
            role="button"
            style={{
              left: position.x,
              top: position.y,
              width: BAKA_SIZE,
              height: BAKA_SIZE,
            }}
            tabIndex={0}
            onDoubleClick={handleDoubleClick}
            onMouseDown={handleMouseDown}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
          >
            <BakaCharacter
              clickPose={machine.clickPose}
              dockedEdge={machine.dockedEdge}
              hoverPose={machine.hoverPose}
              idlePose={machine.idlePose}
              peekPose={machine.peekPose}
              state={machine.state}
              taskActivity={taskActivity}
            />
          </div>
        }
        updatePositionDeps={[position.x, position.y]}
        visible={popoverVisible}
        onOpenChange={handleTaskPanelChange}
      >
        <TaskPopover onOpenChat={handleOpenChatFromPopover} />
      </Popover>
      <ChatPanel
        dockedEdge={machine.dockedEdge}
        position={position}
        visible={machine.state === "chatting"}
        onClose={handleCloseChat}
      />
    </>
  );
};

function getDockHitboxStyle(
  edge: DockedEdge,
  position: { x: number; y: number },
): React.CSSProperties {
  const size = BAKA_SIZE + HOVER_HITBOX_EXTRA * 2;
  const base: React.CSSProperties = {
    position: "fixed",
    zIndex: 48,
  };

  switch (edge) {
    case "left":
      return {
        ...base,
        left: 0,
        top: position.y - HOVER_HITBOX_EXTRA,
        width: BAKA_SIZE + HOVER_HITBOX_EXTRA,
        height: size,
      };
    case "right":
      return {
        ...base,
        right: 0,
        top: position.y - HOVER_HITBOX_EXTRA,
        width: BAKA_SIZE + HOVER_HITBOX_EXTRA,
        height: size,
      };
    case "top":
      return {
        ...base,
        top: 0,
        left: position.x - HOVER_HITBOX_EXTRA,
        width: size,
        height: BAKA_SIZE + HOVER_HITBOX_EXTRA,
      };
    case "bottom":
      return {
        ...base,
        bottom: 0,
        left: position.x - HOVER_HITBOX_EXTRA,
        width: size,
        height: BAKA_SIZE + HOVER_HITBOX_EXTRA,
      };
  }
}

export default FloatingAssistantV2;
