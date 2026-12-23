"use client";

import type { BTask } from "@/core/models/BTask";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SettingOutlined } from "@ant-design/icons";
import { LuEraser, LuPause, LuPlay } from "react-icons/lu";
import dayjs from "dayjs";
import moment from "moment";

import ScheduleModal from "./ScheduleModal";
import "./index.scss";

import BApi from "@/sdk/BApi";
import { BTaskStatus } from "@/sdk/constants";
import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button } from "@/components/bakaui-next/base";
import { formatDuration } from "@/components/bakaui/components/DurationInput";
import { TaskTable } from "@/components/FloatingAssistant/components/TaskTable";
import { useBTasksStore } from "@/stores/bTasks";

export default function BackgroundTaskPage() {
  const { t } = useTranslation();
  const tasks = useBTasksStore((state) => state.tasks);
  const [editing, setEditing] = useState<BTask>();
  const runningTasks = tasks.filter((task) => task.status === BTaskStatus.Running);
  const pausedTasks = tasks.filter((task) => task.status === BTaskStatus.Paused);
  const clearableTasks = tasks.filter(
    (task) =>
      !task.isPersistent &&
      (task.status === BTaskStatus.Completed ||
        task.status === BTaskStatus.Error ||
        task.status === BTaskStatus.Cancelled),
  );

  return (
    <div className="background-task-page bk-page flex min-w-0 flex-col gap-4">
      <PageHeader
        actions={
          (runningTasks.length > 0 || pausedTasks.length > 0 || clearableTasks.length > 0) && (
            <div className="flex flex-wrap items-center gap-2">
              {runningTasks.length > 0 && (
                <Button
                  intent="ghost"
                  size="sm"
                  startContent={<LuPause aria-hidden />}
                  onPress={async () => {
                    for (const task of runningTasks) {
                      await BApi.backgroundTask.pauseBackgroundTask(task.id);
                    }
                  }}
                >
                  {t("common.action.pauseAll")}
                </Button>
              )}
              {pausedTasks.length > 0 && (
                <Button
                  intent="ghost"
                  size="sm"
                  startContent={<LuPlay aria-hidden />}
                  onPress={async () => {
                    for (const task of pausedTasks) {
                      await BApi.backgroundTask.resumeBackgroundTask(task.id);
                    }
                  }}
                >
                  {t("common.action.resumeAll")}
                </Button>
              )}
              {clearableTasks.length > 0 && (
                <Button
                  intent="ghost"
                  size="sm"
                  startContent={<LuEraser aria-hidden />}
                  onPress={() => void BApi.backgroundTask.cleanInactiveBackgroundTasks()}
                >
                  {t("floatingAssistant.action.clearInactiveTasks")}
                </Button>
              )}
            </div>
          )
        }
        description={t("backgroundTask.page.description")}
        icon="settings"
        title={t("backgroundTask.page.title")}
      />
      <TaskTable
        presentation="page"
        renderSchedule={(task) => {
          if (!task.isPersistent)
            return (
              <span className="text-xs text-default-400">
                {t("backgroundTask.schedule.oneOff")}
              </span>
            );
          const next = task.nextTimeStartAt;
          const at =
            next && task.enableAfter && dayjs(task.enableAfter).isAfter(next)
              ? task.enableAfter
              : next;

          return (
            <Button
              aria-label={t("backgroundTask.label.scheduleFor", { taskName: task.name })}
              className="task-schedule"
              intent="ghost"
              size="sm"
              onPress={() => setEditing(task)}
            >
              <span className="min-w-0 text-xs">
                <span className="block text-default-600">
                  {task.interval
                    ? t("backgroundTask.schedule.every", {
                        interval: formatDuration(moment.duration(task.interval).asSeconds(), t),
                      })
                    : t("backgroundTask.schedule.notRecurring")}
                </span>
                {at ? (
                  <span
                    className="block tabular-nums text-default-400"
                    title={dayjs(at).format("YYYY-MM-DD HH:mm:ss")}
                  >
                    {t("backgroundTask.schedule.next", {
                      time: dayjs(at).format("MM-DD HH:mm:ss"),
                    })}
                  </span>
                ) : task.enableAfter ? (
                  <span className="block tabular-nums text-default-400">
                    {t("backgroundTask.schedule.after", {
                      time: dayjs(task.enableAfter).format("MM-DD HH:mm"),
                    })}
                  </span>
                ) : null}
              </span>
              <SettingOutlined aria-hidden className="shrink-0 text-default-400" />
            </Button>
          );
        }}
        tasks={tasks}
      />
      {editing && (
        <ScheduleModal key={editing.id} task={editing} onClose={() => setEditing(undefined)} />
      )}
    </div>
  );
}
