import type { BTask } from "@/core/models/BTask";

import { forwardRef, useState, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import dayjs from "dayjs";
import {
  CaretRightOutlined,
  CheckCircleOutlined,
  ClearOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  ExclamationCircleOutlined,
  LoadingOutlined,
  PauseCircleOutlined,
  PauseOutlined,
  PushpinOutlined,
  QuestionCircleOutlined,
  SettingOutlined,
  StopOutlined,
  CloseOutlined,
} from "@ant-design/icons";

import "./TaskTable.css";

import { TaskAction, ActionsFilter } from "../constants";
import { useTaskTimingSimulation } from "../hooks/useTaskTimingSimulation";

import {
  Button,
  Chip,
  Modal,
  Progress,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
  Tooltip,
  toast,
} from "@/components/bakaui";
import {
  Button as CompactButton,
  Chip as CompactChip,
  Progress as CompactProgress,
} from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import { BTaskStatus, BTaskType } from "@/sdk/constants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { cancelResourceMoveBatch } from "@/components/ResourceMovePanel/api";
import { openMovePanel, refreshMovePanel } from "@/stores/resourceMovePanel";

interface TaskTableProps {
  tasks: BTask[];
  /** The settings page keeps scheduling beside each task; the floating view stays compact. */
  renderSchedule?: (task: BTask) => React.ReactNode;
  presentation?: "default" | "page";
}

type TaskFilter = "all" | "running" | "pending" | "completed" | "failed";

const statusLabels = {
  [BTaskStatus.NotStarted]: "backgroundTask.status.notStarted",
  [BTaskStatus.Running]: "backgroundTask.status.running",
  [BTaskStatus.Paused]: "backgroundTask.status.paused",
  [BTaskStatus.Error]: "backgroundTask.status.error",
  [BTaskStatus.Completed]: "backgroundTask.status.completed",
  [BTaskStatus.Cancelled]: "backgroundTask.status.cancelled",
  [BTaskStatus.Cancelling]: "backgroundTask.status.cancelling",
  [BTaskStatus.Pausing]: "backgroundTask.status.pausing",
  [BTaskStatus.Resuming]: "backgroundTask.status.resuming",
  [BTaskStatus.WaitingForInput]: "resourceMove.panel.waitingForInput",
};

interface TaskIconButtonProps {
  page: boolean;
  "aria-label": string;
  color?: "secondary" | "warning" | "danger";
  children: React.ReactNode;
  isLoading?: boolean;
  onPress: () => void;
}

// Keep Tooltip's cloned trigger handlers and ref attached to the actual button.
const TaskIconButton = forwardRef<HTMLButtonElement, TaskIconButtonProps>(
  ({ page, color, ...props }, ref) =>
    page ? (
      <Button ref={ref} isIconOnly color={color} size="sm" variant="light" {...props} />
    ) : (
      <CompactButton
        ref={ref}
        iconOnly
        data-task-color={color}
        intent="ghost"
        size="sm"
        {...props}
      />
    ),
);

TaskIconButton.displayName = "TaskIconButton";

const TaskStatusIcon = ({
  page,
  task,
  onShowError,
}: {
  page: boolean;
  task: BTask;
  onShowError: () => void;
}) => {
  const { t } = useTranslation();

  const status = (icon: React.ReactNode, color?: "secondary" | "success" | "warning") =>
    page ? (
      <Chip color={color} size="sm" variant="flat">
        <span className="inline-flex items-center gap-1">
          <span aria-hidden>{icon}</span>
          <span>{t(statusLabels[task.status])}</span>
        </span>
      </Chip>
    ) : (
      <span>
        <CompactChip tone={color === "secondary" ? "violet" : (color ?? "accent")}>
          <span aria-hidden>{icon}</span>
          {t(statusLabels[task.status])}
        </CompactChip>
      </span>
    );

  switch (task.status) {
    case BTaskStatus.WaitingForInput: {
      const label = t<string>("resourceMove.panel.waitingForInput", "Needs attention");

      return page ? (
        <Chip color="warning" size="sm" variant="flat">
          {label}
        </Chip>
      ) : (
        <CompactChip tone="warning">{label}</CompactChip>
      );
    }
    case BTaskStatus.NotStarted:
      return (
        <Tooltip content={t("floatingAssistant.tip.willRunAutomatically")} placement="top">
          {status(<ClockCircleOutlined className="text-base" />, "warning")}
        </Tooltip>
      );
    case BTaskStatus.Cancelled:
      return status(<CloseOutlined className="text-base" />, "warning");
    case BTaskStatus.Paused:
      return status(<PauseCircleOutlined className="text-base" />, "warning");
    case BTaskStatus.Error: {
      const error = <ExclamationCircleOutlined className="text-base" />;

      return (
        <Tooltip
          color="danger"
          content={task.briefError || task.error?.substring(0, 100) || t("common.label.error")}
          placement="top"
        >
          {page ? (
            <Button isIconOnly color="danger" size="sm" variant="light" onPress={onShowError}>
              {error}
            </Button>
          ) : (
            <CompactButton
              aria-label={t(statusLabels[task.status])}
              className="bk-task-error"
              intent="ghost"
              size="sm"
              onPress={onShowError}
            >
              {error}
              {t(statusLabels[task.status])}
            </CompactButton>
          )}
        </Tooltip>
      );
    }
    case BTaskStatus.Running:
      return status(<LoadingOutlined className="text-base" />);
    case BTaskStatus.Cancelling:
      return (
        <Tooltip content={t("floatingAssistant.status.cancelling")} placement="top">
          {status(<LoadingOutlined className="text-base" />, "warning")}
        </Tooltip>
      );
    case BTaskStatus.Pausing:
      return (
        <Tooltip content={t("floatingAssistant.status.pausing")} placement="top">
          {status(<LoadingOutlined className="text-base" />, "warning")}
        </Tooltip>
      );
    case BTaskStatus.Resuming:
      return (
        <Tooltip content={t("floatingAssistant.status.resuming")} placement="top">
          {status(<LoadingOutlined className="text-base" />, "secondary")}
        </Tooltip>
      );
    case BTaskStatus.Completed:
      return status(<CheckCircleOutlined className="text-base" />, "success");
    default:
      return null;
  }
};

function TaskFilterButton({
  active,
  children,
  color,
  page,
  onPress,
}: {
  active: boolean;
  children: React.ReactNode;
  color?: "default" | "primary" | "success" | "danger" | "warning";
  page: boolean;
  onPress: () => void;
}) {
  return page ? (
    <Chip
      aria-pressed={active}
      as="button"
      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
      color={active ? (color ?? "default") : "default"}
      size="sm"
      variant={active ? "solid" : "flat"}
      onClick={onPress}
    >
      {children}
    </Chip>
  ) : (
    <CompactButton
      aria-pressed={active}
      data-task-color={color}
      intent="ghost"
      size="sm"
      onPress={onPress}
    >
      {children}
    </CompactButton>
  );
}

export function TaskTable({ tasks, renderSchedule, presentation = "default" }: TaskTableProps) {
  const page = presentation === "page";
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const [cleaningTaskId, setCleaningTaskId] = useState<string | undefined>();
  const [loadingTasks, setLoadingTasks] = useState<Map<string, TaskAction>>(new Map());
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [typeFilter, setTypeFilter] = useState<BTaskType | null>(null);
  const { computeDisplayElapsedMs, computeDisplayRemainingMs } = useTaskTimingSimulation(tasks);

  // Types that have at least one task
  const typesWithTasks = useMemo(() => {
    const types = new Set<BTaskType>();

    tasks.forEach((t) => types.add(t.type));

    return Array.from(types);
  }, [tasks]);

  const typeLabel = (type: BTaskType): string => {
    switch (type) {
      case BTaskType.Decompress:
        return t("floatingAssistant.taskType.decompress");
      case BTaskType.MoveFiles:
        return t("floatingAssistant.taskType.moveFiles");
      case BTaskType.MoveResources:
        return t("floatingAssistant.taskType.moveResources");
      case BTaskType.CopyFiles:
        return t("floatingAssistant.taskType.copyFiles");
      case 5:
        return t("floatingAssistant.taskType.download"); // BTaskType.Download (pending SDK regen)
      case BTaskType.Any:
        return t("floatingAssistant.taskType.any");
      default:
        return String(type);
    }
  };

  // Task counts by status
  const taskCounts = useMemo(() => {
    const counts = {
      all: tasks.length,
      running: 0,
      pending: 0,
      completed: 0,
      failed: 0,
    };

    tasks.forEach((task) => {
      switch (task.status) {
        case BTaskStatus.Running:
        case BTaskStatus.Cancelling:
        case BTaskStatus.Pausing:
        case BTaskStatus.Resuming:
          counts.running++;
          break;
        case BTaskStatus.NotStarted:
        case BTaskStatus.Paused:
        case BTaskStatus.WaitingForInput:
          counts.pending++;
          break;
        case BTaskStatus.Completed:
          counts.completed++;
          break;
        case BTaskStatus.Error:
        case BTaskStatus.Cancelled:
          counts.failed++;
          break;
      }
    });

    return counts;
  }, [tasks]);

  // Filter and sort tasks (running first, then by status)
  const filteredTasks = useMemo(() => {
    let result = tasks;

    // Apply type filter
    if (typeFilter != null) {
      result = result.filter((task) => task.type === typeFilter);
    }

    // Apply status filter
    if (filter !== "all") {
      result = result.filter((task) => {
        switch (filter) {
          case "running":
            return (
              task.status === BTaskStatus.Running ||
              task.status === BTaskStatus.Cancelling ||
              task.status === BTaskStatus.Pausing ||
              task.status === BTaskStatus.Resuming
            );
          case "pending":
            return (
              task.status === BTaskStatus.NotStarted ||
              task.status === BTaskStatus.Paused ||
              task.status === BTaskStatus.WaitingForInput
            );
          case "completed":
            return task.status === BTaskStatus.Completed;
          case "failed":
            return task.status === BTaskStatus.Error || task.status === BTaskStatus.Cancelled;
          default:
            return true;
        }
      });
    }

    const rank = (task: BTask) => {
      if (
        [
          BTaskStatus.Running,
          BTaskStatus.Cancelling,
          BTaskStatus.Pausing,
          BTaskStatus.Resuming,
        ].includes(task.status)
      )
        return 0;
      if (
        [BTaskStatus.Paused, BTaskStatus.WaitingForInput, BTaskStatus.NotStarted].includes(
          task.status,
        )
      )
        return 1;
      if (task.status === BTaskStatus.Error) return 2;

      return 3;
    };

    return [...result].sort(
      (a, b) => (page ? rank(a) - rank(b) : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  }, [tasks, filter, typeFilter, page]);

  // React Aria uses cell keys across the grid when moving focus between actions.
  // A repeated column key can redirect the first row's actions to the last task.
  const cellKey = (task: BTask, column: string) => (page ? column : `${task.id}:${column}`);

  const columns = useMemo(
    () => [
      {
        key: "name",
        label: t(page ? "backgroundTask.column.name" : "floatingAssistant.label.taskList"),
      },
      {
        key: "status",
        label: t(page ? "backgroundTask.column.latestStatus" : "common.label.status"),
      },
      { key: "progress", label: t("common.label.progress") },
      { key: "time", label: t("common.label.time") },
      { key: "remaining", label: t("common.label.remaining") },
      ...(renderSchedule ? [{ key: "schedule", label: t("backgroundTask.label.schedule") }] : []),
      { key: "operations", label: t("common.label.operations") },
    ],
    [t, page, renderSchedule],
  );

  const handleCopyError = (errorText: string) => {
    navigator.clipboard.writeText(errorText).then(() => {
      toast.success({ title: t("common.message.copiedToClipboard") });
    });
  };

  const handleShowError = (task: BTask) => {
    if (task.error) {
      createPortal(Modal, {
        defaultVisible: true,
        size: "xl",
        classNames: { wrapper: "floating-assistant-modal" },
        title: t("common.label.error"),
        children: (
          <div className="relative">
            <Tooltip content={t("common.action.copy")} placement="top">
              {page ? (
                <Button
                  isIconOnly
                  className="absolute top-1 right-1 z-10"
                  size="sm"
                  variant="light"
                  onPress={() => handleCopyError(task.error!)}
                >
                  <CopyOutlined className="text-base" />
                </Button>
              ) : (
                <CompactButton
                  iconOnly
                  aria-label={t("common.action.copy")}
                  className="bk-task-copy-error"
                  intent="ghost"
                  size="sm"
                  onPress={() => handleCopyError(task.error!)}
                >
                  <CopyOutlined className="text-base" />
                </CompactButton>
              )}
            </Tooltip>
            <pre className={page ? "pr-8" : "whitespace-pre-wrap break-all pr-10 text-xs"}>
              {task.error}
            </pre>
          </div>
        ),
        footer: { actions: ["cancel"] },
      });
    }
  };

  const setTaskLoading = (taskId: string, action: TaskAction) => {
    setLoadingTasks(new Map(loadingTasks.set(taskId, action)));
  };

  const clearTaskLoading = (taskId: string) => {
    setLoadingTasks((prev) => {
      const next = new Map(prev);

      next.delete(taskId);

      return next;
    });
  };

  const getActionLabel = (action: TaskAction): string => {
    switch (action) {
      case TaskAction.Start:
        return t("floatingAssistant.status.started");
      case TaskAction.Pause:
        return t("floatingAssistant.status.paused");
      case TaskAction.Resume:
        return t("floatingAssistant.status.resumed");
      // The API call only requests cancellation; the task may still be running
      // when the toast fires. The status chip updates to "Cancelling" until
      // the task actually exits.
      case TaskAction.Stop:
        return t("floatingAssistant.status.stopRequested");
      default:
        return "";
    }
  };

  const handleTaskAction = async (task: BTask, action: TaskAction) => {
    setTaskLoading(task.id, action);
    try {
      switch (action) {
        case TaskAction.Start:
          await BApi.backgroundTask.startBackgroundTask(task.id);
          break;
        case TaskAction.Pause:
          await BApi.backgroundTask.pauseBackgroundTask(task.id);
          break;
        case TaskAction.Resume:
          await BApi.backgroundTask.resumeBackgroundTask(task.id);
          break;
        case TaskAction.Stop:
          if (task.type === BTaskType.MoveResources) {
            await cancelResourceMoveBatch(task.id.replace(/^MoveResources:/, ""));
            await refreshMovePanel();
          } else {
            await BApi.backgroundTask.stopBackgroundTask(task.id);
          }
          break;
      }
      toast.success({ title: `${task.name}: ${getActionLabel(action)}` });
    } catch (error) {
      const message = error instanceof Error ? error.message : t("common.error.unknownError");

      toast.danger({ title: `${task.name}: ${message}` });
    } finally {
      clearTaskLoading(task.id);
    }
  };

  const renderTaskActions = (task: BTask) => {
    const actions: React.ReactNode[] = [];

    Object.entries(ActionsFilter).forEach(([key, filter]) => {
      if (!filter(task)) return;
      const action = parseInt(key, 10) as TaskAction;
      const isLoading = loadingTasks.get(task.id) === action;

      switch (action) {
        case TaskAction.Start:
        case TaskAction.Resume: {
          const label =
            action === TaskAction.Start ? t("common.action.start") : t("common.action.resume");

          actions.push(
            <Tooltip key={`${action}-${task.id}`} content={label} placement="top">
              <TaskIconButton
                aria-label={label}
                color="secondary"
                isLoading={isLoading}
                page={page}
                onPress={() => handleTaskAction(task, action)}
              >
                <CaretRightOutlined className="text-base" />
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
        case TaskAction.Pause: {
          const label = t("common.action.pause");

          actions.push(
            <Tooltip key={`pause-${task.id}`} content={label} placement="top">
              <TaskIconButton
                aria-label={label}
                color="warning"
                isLoading={isLoading}
                page={page}
                onPress={() => handleTaskAction(task, action)}
              >
                <PauseOutlined className="text-base" />
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
        case TaskAction.Stop: {
          const label =
            task.type === BTaskType.MoveResources
              ? t<string>(
                  "resourceMove.panel.stopAtBoundary",
                  "Finish the current resource, then stop",
                )
              : t("common.action.stop");

          actions.push(
            <Tooltip key={`stop-${task.id}`} color="danger" content={label} placement="top">
              <TaskIconButton
                aria-label={label}
                color="danger"
                isLoading={isLoading}
                page={page}
                onPress={() => {
                  if (task.type === BTaskType.MoveResources) {
                    void handleTaskAction(task, TaskAction.Stop);

                    return;
                  }
                  createPortal(Modal, {
                    defaultVisible: true,
                    title: t("floatingAssistant.modal.stoppingTaskTitle", { taskName: task.name }),
                    children: task.messageOnInterruption ?? t("common.confirm.stopTask"),
                    onOk: () => handleTaskAction(task, TaskAction.Stop),
                    classNames: { wrapper: "floating-assistant-modal" },
                  });
                }}
              >
                <StopOutlined className="text-base" />
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
        case TaskAction.Clean: {
          const label = t("floatingAssistant.tip.removeFromList");

          actions.push(
            <Tooltip key={`clean-${task.id}`} content={label} placement="top">
              <TaskIconButton
                aria-label={label}
                page={page}
                onPress={() => setCleaningTaskId(task.id)}
              >
                <ClearOutlined className="text-base" />
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
        case TaskAction.Config: {
          if (renderSchedule) break;
          const label = t("common.action.configure");

          actions.push(
            <Tooltip key={`config-${task.id}`} content={label} placement="top">
              <TaskIconButton
                aria-label={label}
                page={page}
                onPress={() => {
                  createPortal(Modal, {
                    defaultVisible: true,
                    title: t("common.tip.leavePageWarning"),
                    children: t("common.confirm.short"),
                    onOk: () => navigate("/background-task"),
                    classNames: { wrapper: "floating-assistant-modal" },
                  });
                }}
              >
                <SettingOutlined className="text-base" />
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
      }
    });

    if (task.type === BTaskType.MoveResources && task.status === BTaskStatus.WaitingForInput) {
      actions.push(
        page ? (
          <Button
            key={`resolve-${task.id}`}
            size="sm"
            variant="flat"
            onPress={() => openMovePanel()}
          >
            {t<string>("resourceMove.panel.open", "Move panel")}
          </Button>
        ) : (
          <CompactButton key={`resolve-${task.id}`} size="sm" onPress={() => openMovePanel()}>
            {t<string>("resourceMove.panel.open", "Move panel")}
          </CompactButton>
        ),
      );
    }

    return actions;
  };

  const filterOptions: {
    key: TaskFilter;
    label: string;
    color?: "default" | "primary" | "success" | "danger" | "warning";
  }[] = [
    { key: "all", label: t("common.label.all") },
    { key: "running", label: t("floatingAssistant.status.running"), color: "primary" },
    { key: "pending", label: t("floatingAssistant.status.pending"), color: "warning" },
    { key: "completed", label: t("floatingAssistant.status.completed"), color: "success" },
    { key: "failed", label: t("floatingAssistant.status.failed"), color: "danger" },
  ];

  if (tasks.length === 0) {
    return (
      <div className={page ? "h-[80px] flex items-center justify-center" : "bk-task-empty"}>
        {t("floatingAssistant.empty.noBackgroundTask")}
      </div>
    );
  }

  return (
    <div className={page ? "flex flex-col gap-2" : "bk-task-table"}>
      {typesWithTasks.length > 1 && (
        <div
          aria-label={t("common.label.type")}
          className={page ? "flex flex-wrap gap-1" : "bk-task-filters"}
          role="group"
        >
          <TaskFilterButton
            active={typeFilter == null}
            color="primary"
            page={page}
            onPress={() => setTypeFilter(null)}
          >
            {t("floatingAssistant.taskType.all")}
          </TaskFilterButton>
          {typesWithTasks.map((type) => (
            <TaskFilterButton
              key={type}
              active={typeFilter === type}
              color="primary"
              page={page}
              onPress={() => setTypeFilter(type)}
            >
              {typeLabel(type)}
            </TaskFilterButton>
          ))}
        </div>
      )}
      <div
        aria-label={t("common.label.status")}
        className={page ? "flex flex-wrap gap-1" : "bk-task-filters"}
        role="group"
      >
        {filterOptions.map((option) => (
          <TaskFilterButton
            key={option.key}
            active={filter === option.key}
            color={option.color}
            page={page}
            onPress={() => setFilter(option.key)}
          >
            {option.label} ({taskCounts[option.key]})
          </TaskFilterButton>
        ))}
      </div>

      <div className={page ? "background-task-table-scroll" : "bk-task-grid"}>
        <Table
          isCompact
          removeWrapper
          aria-label={t("backgroundTask.page.title")}
          layout={page ? undefined : "fixed"}
        >
          <TableHeader columns={columns}>
            {(column) => <TableColumn key={column.key}>{column.label}</TableColumn>}
          </TableHeader>
          <TableBody emptyContent={t("floatingAssistant.empty.noTasksMatchFilter")}>
            {filteredTasks.map((task) => (
              <TableRow
                key={task.id}
                className={`transition-opacity ${task.id === cleaningTaskId ? "opacity-0" : ""} ${task.status === BTaskStatus.Error ? (page ? "task-row-error" : "bk-task-failed") : ""}`}
                onTransitionEnd={(evt) => {
                  if (evt.propertyName === "opacity" && task.id === cleaningTaskId) {
                    BApi.backgroundTask.cleanBackgroundTask(task.id);
                  }
                }}
              >
                {[
                  <TableCell key={cellKey(task, "name")} data-task-cell={page ? undefined : "name"}>
                    <div className="flex items-center gap-1">
                      <span
                        className={page ? "max-w-[260px] truncate text-sm" : "bk-task-name"}
                        title={task.name}
                      >
                        {task.name}
                      </span>
                      {task.isPersistent && !page && (
                        <Tooltip
                          color="secondary"
                          content={t("floatingAssistant.tip.persistentScheduledTask")}
                        >
                          <PushpinOutlined className="text-base opacity-40" />
                        </Tooltip>
                      )}
                      {task.description && (
                        <Tooltip color="secondary" content={task.description}>
                          <QuestionCircleOutlined className="text-base opacity-60" />
                        </Tooltip>
                      )}
                    </div>
                    {task.process && !page && (
                      <div className="bk-task-operation" title={task.process}>
                        {task.process}
                      </div>
                    )}
                    {page && task.process && (
                      <p
                        className="mt-0.5 max-w-[290px] truncate text-xs text-default-500"
                        title={task.process}
                      >
                        {task.process}
                      </p>
                    )}
                    {page && task.reasonForUnableToStart && (
                      <p
                        className="mt-0.5 max-w-[290px] truncate text-xs text-warning"
                        title={task.reasonForUnableToStart}
                      >
                        {task.reasonForUnableToStart}
                      </p>
                    )}
                  </TableCell>,
                  <TableCell
                    key={cellKey(task, "status")}
                    data-task-cell={page ? undefined : "status"}
                  >
                    <div className={page ? "flex items-center gap-1" : "bk-task-state"}>
                      <TaskStatusIcon
                        page={page}
                        task={task}
                        onShowError={() => handleShowError(task)}
                      />
                      {page && task.status !== BTaskStatus.WaitingForInput && (
                        <span
                          className={`whitespace-nowrap text-xs ${task.status === BTaskStatus.Error ? "text-danger" : "text-default-600"}`}
                        >
                          {t(statusLabels[task.status])}
                        </span>
                      )}
                      {task.status === BTaskStatus.Error && task.briefError && (
                        <span
                          className={
                            page ? "text-xs text-danger truncate max-w-[100px]" : "bk-task-brief"
                          }
                          title={task.briefError}
                        >
                          {task.briefError}
                        </span>
                      )}
                    </div>
                  </TableCell>,
                  <TableCell
                    key={cellKey(task, "progress")}
                    data-task-cell={page ? undefined : "progress"}
                  >
                    {!page ? (
                      <div className="bk-task-meter">
                        <span>{task.percentage ?? 0}%</span>
                        <CompactProgress
                          aria-label={`${task.name} ${t("common.label.progress")}`}
                          className={
                            task.status === BTaskStatus.Running ? "bk-task-running" : undefined
                          }
                          value={task.percentage ?? 0}
                        />
                      </div>
                    ) : [BTaskStatus.Completed, BTaskStatus.Cancelled, BTaskStatus.Error].includes(
                        task.status,
                      ) ? (
                      <span className="text-default-300">—</span>
                    ) : (
                      <div className="relative min-w-[60px]">
                        <Progress
                          aria-label={`${task.name} ${t("common.label.progress")}`}
                          className={
                            task.status === BTaskStatus.Running ? "task-progress-animated" : ""
                          }
                          classNames={{
                            indicator:
                              task.status === BTaskStatus.Running ? "progress-bar-indicator" : "",
                          }}
                          color="primary"
                          size="sm"
                          value={task.percentage}
                        />
                        <div className="absolute top-0 left-0 flex items-center justify-center w-full h-full text-xs">
                          {task.percentage ?? 0}%
                        </div>
                      </div>
                    )}
                  </TableCell>,
                  <TableCell key={cellKey(task, "time")} data-task-cell={page ? undefined : "time"}>
                    {!page && (
                      <span aria-hidden className="bk-task-inline-label">
                        {t("common.label.time")}
                      </span>
                    )}
                    <div className="flex flex-col text-xs whitespace-nowrap h-[2lh]">
                      <span
                        className="text-default-500"
                        title={page ? undefined : t("backgroundTask.column.startedAt")}
                      >
                        {task.startedAt ? dayjs(task.startedAt).format("HH:mm:ss") : "--:--:--"}
                      </span>
                      <span
                        className="font-medium"
                        title={page ? undefined : t("backgroundTask.column.elapsed")}
                      >
                        {(() => {
                          const ms = computeDisplayElapsedMs(task);

                          return ms != null ? dayjs.duration(ms).format("HH:mm:ss") : "--:--:--";
                        })()}
                      </span>
                    </div>
                  </TableCell>,
                  <TableCell
                    key={cellKey(task, "remaining")}
                    data-task-cell={page ? undefined : "remaining"}
                  >
                    {(() => {
                      // Show nothing for completed/cancelled tasks
                      if (
                        task.status === BTaskStatus.Completed ||
                        task.status === BTaskStatus.Cancelled ||
                        task.percentage === 100
                      ) {
                        return null;
                      }
                      const ms = computeDisplayRemainingMs(task);

                      if (ms == null) {
                        // Show next run time for persistent tasks
                        if (task.nextTimeStartAt && !renderSchedule) {
                          return (
                            <Tooltip content={t("floatingAssistant.label.nextRun")} placement="top">
                              <span className="text-xs text-default-500">
                                {!page && (
                                  <span aria-hidden className="bk-task-inline-label">
                                    {t("floatingAssistant.label.nextRun")}
                                  </span>
                                )}
                                {dayjs(task.nextTimeStartAt).format("HH:mm")}
                              </span>
                            </Tooltip>
                          );
                        }

                        return null;
                      }
                      const totalSeconds = Math.floor(ms / 1000);
                      const hours = Math.floor(totalSeconds / 3600);
                      const minutes = Math.floor((totalSeconds % 3600) / 60);
                      const seconds = totalSeconds % 60;
                      let remaining: string;

                      if (totalSeconds < 60) {
                        remaining = "< 1m";
                      } else if (hours > 0) {
                        remaining = `${hours}h ${minutes}m`;
                      } else {
                        remaining = `${minutes}m ${seconds}s`;
                      }
                      const estimatedEndTime = dayjs().add(ms, "millisecond").format("HH:mm");

                      return (
                        <Tooltip
                          content={`${t("floatingAssistant.tip.estimatedCompletion")}: ${estimatedEndTime}`}
                          placement="top"
                        >
                          <span className="cursor-help text-xs">
                            {!page && (
                              <span aria-hidden className="bk-task-inline-label">
                                {t("common.label.remaining")}
                              </span>
                            )}
                            {remaining}
                          </span>
                        </Tooltip>
                      );
                    })()}
                  </TableCell>,
                  ...(renderSchedule
                    ? [
                        <TableCell
                          key={cellKey(task, "schedule")}
                          data-task-cell={page ? undefined : "schedule"}
                        >
                          {renderSchedule(task)}
                        </TableCell>,
                      ]
                    : []),
                  <TableCell
                    key={cellKey(task, "operations")}
                    data-task-cell={page ? undefined : "operations"}
                  >
                    <div className={page ? "flex items-center gap-1" : "bk-task-row-actions"}>
                      {renderTaskActions(task)}
                    </div>
                  </TableCell>,
                ]}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
