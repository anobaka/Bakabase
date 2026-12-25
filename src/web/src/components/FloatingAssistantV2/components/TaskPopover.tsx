import React from "react";
import { useTranslation } from "react-i18next";
import { LuEraser, LuListChecks, LuMessageCircle, LuPause, LuPlay } from "react-icons/lu";

import "./taskPopover.css";

import { BTaskStatus } from "@/sdk/constants";
import { Tooltip } from "@/components/bakaui";
import { Button, Switch } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { useBTasksStore, selectTasks } from "@/stores/bTasks";
import { useUiOptionsStore } from "@/stores/options";
import { TaskTable } from "@/components/FloatingAssistant/components/TaskTable";

interface Props {
  onOpenChat: () => void;
}

const TaskPopover: React.FC<Props> = ({ onOpenChat }) => {
  const { t } = useTranslation();
  const bTasks = useBTasksStore(selectTasks);
  const hideResourceCovers = useUiOptionsStore((s) => s.data?.hideResourceCovers ?? false);
  const patchUiOptions = useUiOptionsStore((s) => s.patch);

  const clearableTasks = bTasks.filter(
    (task) =>
      !task.isPersistent &&
      (task.status === BTaskStatus.Completed ||
        task.status === BTaskStatus.Error ||
        task.status === BTaskStatus.Cancelled),
  );

  const runningTasks = bTasks.filter((task) => task.status === BTaskStatus.Running);
  const pausedTasks = bTasks.filter((task) => task.status === BTaskStatus.Paused);

  return (
    <section aria-label={t("floatingAssistant.label.taskList")} className="bk-task-popover">
      <header className="bk-task-heading">
        <h2>
          <span aria-hidden className="bk-task-title-icon">
            <LuListChecks />
          </span>
          <span>{t("menu.backgroundTask")}</span>
          {runningTasks.length > 0 && (
            <span className="bk-task-live-badge">
              <span aria-hidden className="bk-task-pulse-dot" />
              {t("floatingAssistant.badge.runningCount", { count: runningTasks.length })}
            </span>
          )}
        </h2>
        {(runningTasks.length > 0 || pausedTasks.length > 0 || clearableTasks.length > 0) && (
          <div className="bk-task-actions">
            {runningTasks.length > 0 && (
              <Tooltip content={t("floatingAssistant.tip.pauseAllRunningTasks")}>
                <Button
                  className="bk-pause-all"
                  intent="ghost"
                  size="sm"
                  onPress={async () => {
                    for (const task of runningTasks) {
                      await BApi.backgroundTask.pauseBackgroundTask(task.id);
                    }
                  }}
                >
                  <LuPause aria-hidden />
                  {t("common.action.pauseAll")}
                </Button>
              </Tooltip>
            )}
            {pausedTasks.length > 0 && (
              <Tooltip content={t("floatingAssistant.tip.resumeAllPausedTasks")}>
                <Button
                  className="bk-resume-all"
                  intent="ghost"
                  size="sm"
                  onPress={async () => {
                    for (const task of pausedTasks) {
                      await BApi.backgroundTask.resumeBackgroundTask(task.id);
                    }
                  }}
                >
                  <LuPlay aria-hidden />
                  {t("common.action.resumeAll")}
                </Button>
              </Tooltip>
            )}
            {clearableTasks.length > 0 && (
              <Tooltip content={t("floatingAssistant.tip.clearInactiveTasks")}>
                <Button
                  intent="ghost"
                  size="sm"
                  onPress={() => BApi.backgroundTask.cleanInactiveBackgroundTasks()}
                >
                  <LuEraser aria-hidden />
                  {t("floatingAssistant.action.clearInactiveTasks")}
                </Button>
              </Tooltip>
            )}
          </div>
        )}
      </header>
      <div className="bk-task-scroll">
        <TaskTable tasks={bTasks} />
      </div>
      <footer className="bk-task-footer">
        <Switch
          isSelected={hideResourceCovers}
          onValueChange={(v) => patchUiOptions({ hideResourceCovers: v })}
        >
          {t("floatingAssistant.label.hideResourceCovers")}
        </Switch>
        <Tooltip content={t("bakaChat.hint.doubleClickToChat")}>
          <Button
            className="bk-open-chat"
            intent="ghost"
            size="sm"
            startContent={<LuMessageCircle aria-hidden />}
            onPress={onOpenChat}
          >
            {t("bakaChat.action.openChat")}
          </Button>
        </Tooltip>
      </footer>
    </section>
  );
};

export default React.memo(TaskPopover);
