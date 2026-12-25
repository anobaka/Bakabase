import type { BTask } from "@/core/models/BTask";

import { forwardRef, useMemo, useState } from "react";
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
  QuestionCircleOutlined,
  SettingOutlined,
  StopOutlined,
  CloseOutlined,
} from "@ant-design/icons";
import {
  LuAlertTriangle,
  LuCalendarClock,
  LuChevronDown,
  LuClock,
  LuCopy,
  LuHourglass,
  LuLoader2,
  LuPause,
  LuPin,
  LuPlay,
  LuSearch,
  LuSettings,
  LuSquare,
  LuTimer,
  LuX,
} from "react-icons/lu";

import "./TaskTable.css";

import { TaskAction, ActionsFilter } from "../constants";
import {
  formatClockWithDay,
  formatCountdown,
  formatElapsedDuration,
  formatRemainingDuration,
  useTaskTimingSimulation,
} from "../hooks/useTaskTimingSimulation";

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

type PageTaskFilter = "all" | "running" | "pending" | "completed" | "failed";
type CompactTaskFilter = "all" | "active" | "scheduled" | "failed" | "completed";

const statusLabels: Record<number, string> = {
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

const isRunningGroupStatus = (status: BTaskStatus) =>
  status === BTaskStatus.Running ||
  status === BTaskStatus.Cancelling ||
  status === BTaskStatus.Pausing ||
  status === BTaskStatus.Resuming;

const isScheduledIdleTask = (task: BTask) =>
  Boolean(task.isPersistent) &&
  (task.status === BTaskStatus.NotStarted ||
    task.status === BTaskStatus.Completed ||
    task.status === BTaskStatus.Cancelled);

const isHistoryTask = (task: BTask) =>
  !task.isPersistent &&
  (task.status === BTaskStatus.Completed || task.status === BTaskStatus.Cancelled);

const isFocusTask = (task: BTask) => !isScheduledIdleTask(task) && !isHistoryTask(task);

const focusRank = (task: BTask) => {
  if (isRunningGroupStatus(task.status)) return 0;
  if (task.status === BTaskStatus.WaitingForInput) return 1;
  if (task.status === BTaskStatus.Paused) return 2;
  if (task.status === BTaskStatus.NotStarted) return 3;
  if (task.status === BTaskStatus.Error) return 4;

  return 5;
};

const compactCardTone = (status: BTaskStatus): string => {
  if (isRunningGroupStatus(status)) return "running";
  if (status === BTaskStatus.Paused) return "paused";
  if (status === BTaskStatus.WaitingForInput) return "waiting";
  if (status === BTaskStatus.Error) return "error";

  return "queued";
};

interface TaskIconButtonProps {
  page: boolean;
  "aria-label": string;
  color?: "secondary" | "warning" | "danger" | "success";
  children: React.ReactNode;
  isLoading?: boolean;
  onPress: () => void;
}

// Keep Tooltip's cloned trigger handlers and ref attached to the actual button.
const TaskIconButton = forwardRef<HTMLButtonElement, TaskIconButtonProps>(
  ({ page, color, ...props }, ref) =>
    page ? (
      <Button
        ref={ref}
        isIconOnly
        color={color === "success" ? "secondary" : color}
        size="sm"
        variant="light"
        {...props}
      />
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

const PageTaskStatusIcon = ({ task, onShowError }: { task: BTask; onShowError: () => void }) => {
  const { t } = useTranslation();

  const status = (icon: React.ReactNode, color?: "secondary" | "success" | "warning") => (
    <Chip color={color} size="sm" variant="flat">
      <span className="inline-flex items-center gap-1">
        <span aria-hidden>{icon}</span>
        <span>{t(statusLabels[task.status])}</span>
      </span>
    </Chip>
  );

  switch (task.status) {
    case BTaskStatus.WaitingForInput:
      return (
        <Chip color="warning" size="sm" variant="flat">
          {t<string>("resourceMove.panel.waitingForInput", "Needs attention")}
        </Chip>
      );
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
    case BTaskStatus.Error:
      return (
        <Tooltip
          color="danger"
          content={task.briefError || task.error?.substring(0, 100) || t("common.label.error")}
          placement="top"
        >
          <Button isIconOnly color="danger" size="sm" variant="light" onPress={onShowError}>
            <ExclamationCircleOutlined className="text-base" />
          </Button>
        </Tooltip>
      );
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

const CompactStatusBadge = ({ task, onShowError }: { task: BTask; onShowError: () => void }) => {
  const { t } = useTranslation();
  const label = t(statusLabels[task.status]);

  if (task.status === BTaskStatus.Error) {
    return (
      <Tooltip
        color="danger"
        content={task.briefError || task.error?.substring(0, 100) || t("common.label.error")}
        placement="top"
      >
        <CompactButton
          aria-label={label}
          className="bk-task-error"
          intent="ghost"
          size="sm"
          onPress={onShowError}
        >
          <LuAlertTriangle aria-hidden />
          {label}
        </CompactButton>
      </Tooltip>
    );
  }

  if (task.status === BTaskStatus.Running) {
    return (
      <CompactChip tone="accent">
        <span aria-hidden className="bk-task-status-dot" />
        {label}
      </CompactChip>
    );
  }

  if (
    task.status === BTaskStatus.Pausing ||
    task.status === BTaskStatus.Cancelling ||
    task.status === BTaskStatus.Resuming
  ) {
    const tipKey =
      task.status === BTaskStatus.Pausing
        ? "floatingAssistant.status.pausing"
        : task.status === BTaskStatus.Cancelling
          ? "floatingAssistant.status.cancelling"
          : "floatingAssistant.status.resuming";

    return (
      <Tooltip content={t(tipKey)} placement="top">
        <span>
          <CompactChip tone={task.status === BTaskStatus.Resuming ? "violet" : "warning"}>
            <LuLoader2 aria-hidden className="bk-task-spin" />
            {label}
          </CompactChip>
        </span>
      </Tooltip>
    );
  }

  if (task.status === BTaskStatus.NotStarted) {
    return (
      <Tooltip content={t("floatingAssistant.tip.willRunAutomatically")} placement="top">
        <span>
          <CompactChip tone="warning">
            <LuClock aria-hidden />
            {label}
          </CompactChip>
        </span>
      </Tooltip>
    );
  }

  if (task.status === BTaskStatus.Paused || task.status === BTaskStatus.WaitingForInput) {
    return <CompactChip tone="warning">{label}</CompactChip>;
  }

  return <CompactChip tone="success">{label}</CompactChip>;
};

export function TaskTable({ tasks, renderSchedule, presentation = "default" }: TaskTableProps) {
  const page = presentation === "page";
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const [cleaningTaskId, setCleaningTaskId] = useState<string | undefined>();
  const [loadingTasks, setLoadingTasks] = useState<Map<string, TaskAction>>(new Map());
  const [pageFilter, setPageFilter] = useState<PageTaskFilter>("all");
  const [compactFilter, setCompactFilter] = useState<CompactTaskFilter>("all");
  const [typeFilter, setTypeFilter] = useState<BTaskType | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [scheduledCollapsedOverride, setScheduledCollapsedOverride] = useState<boolean | null>(
    null,
  );
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(() => new Set());

  const { now, computeDisplayElapsedMs, computeDisplayRemainingMs } =
    useTaskTimingSimulation(tasks);

  const typesWithTasks = useMemo(() => {
    const types = new Set<BTaskType>();

    tasks.forEach((item) => types.add(item.type));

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
        return t("floatingAssistant.taskType.download");
      case BTaskType.Any:
        return t("floatingAssistant.taskType.any");
      default:
        return String(type);
    }
  };

  const handleCopyError = (errorText: string) => {
    navigator.clipboard.writeText(errorText).then(() => {
      toast.success({ title: t("common.message.copiedToClipboard") });
    });
  };

  const handleShowError = (task: BTask) => {
    if (!task.error) return;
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
                <LuCopy aria-hidden />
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
  };

  const setTaskLoading = (taskId: string, action: TaskAction) => {
    setLoadingTasks((prev) => {
      const next = new Map(prev);

      next.set(taskId, action);

      return next;
    });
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

  const renderTaskActions = (task: BTask, includeResolveButton = true) => {
    const actions: React.ReactNode[] = [];

    Object.entries(ActionsFilter).forEach(([key, predicate]) => {
      if (!predicate(task)) return;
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
                color={page ? "secondary" : "success"}
                isLoading={isLoading}
                page={page}
                onPress={() => handleTaskAction(task, action)}
              >
                {page ? <CaretRightOutlined className="text-base" /> : <LuPlay aria-hidden />}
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
                {page ? <PauseOutlined className="text-base" /> : <LuPause aria-hidden />}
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
                {page ? <StopOutlined className="text-base" /> : <LuSquare aria-hidden />}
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
                {page ? <ClearOutlined className="text-base" /> : <LuX aria-hidden />}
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
                color={page ? undefined : "secondary"}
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
                {page ? <SettingOutlined className="text-base" /> : <LuSettings aria-hidden />}
              </TaskIconButton>
            </Tooltip>,
          );
          break;
        }
      }
    });

    if (
      includeResolveButton &&
      task.type === BTaskType.MoveResources &&
      task.status === BTaskStatus.WaitingForInput
    ) {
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

  // --- Settings Page presentation ("page") ---
  const pageCounts = useMemo(() => {
    const counts = { all: tasks.length, running: 0, pending: 0, completed: 0, failed: 0 };

    tasks.forEach((task) => {
      if (isRunningGroupStatus(task.status)) counts.running++;
      else if (
        task.status === BTaskStatus.NotStarted ||
        task.status === BTaskStatus.Paused ||
        task.status === BTaskStatus.WaitingForInput
      )
        counts.pending++;
      else if (task.status === BTaskStatus.Completed) counts.completed++;
      else if (task.status === BTaskStatus.Error || task.status === BTaskStatus.Cancelled)
        counts.failed++;
    });

    return counts;
  }, [tasks]);

  const pageFilteredTasks = useMemo(() => {
    let result = tasks;

    if (typeFilter != null) result = result.filter((task) => task.type === typeFilter);
    if (pageFilter !== "all") {
      result = result.filter((task) => {
        switch (pageFilter) {
          case "running":
            return isRunningGroupStatus(task.status);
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

    return [...result].sort(
      (a, b) => focusRank(a) - focusRank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  }, [tasks, pageFilter, typeFilter]);

  const pageColumns = useMemo(
    () => [
      { key: "name", label: t("backgroundTask.column.name") },
      { key: "status", label: t("backgroundTask.column.latestStatus") },
      { key: "progress", label: t("common.label.progress") },
      { key: "time", label: t("common.label.time") },
      { key: "remaining", label: t("common.label.remaining") },
      ...(renderSchedule ? [{ key: "schedule", label: t("backgroundTask.label.schedule") }] : []),
      { key: "operations", label: t("common.label.operations") },
    ],
    [t, renderSchedule],
  );

  // --- Floating Compact presentation ("default") ---
  const compactGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = (task: BTask) =>
      !q ||
      task.name.toLowerCase().includes(q) ||
      Boolean(task.description?.toLowerCase().includes(q)) ||
      Boolean(task.process?.toLowerCase().includes(q));
    const matchesType = (task: BTask) => typeFilter == null || task.type === typeFilter;

    const scoped = tasks.filter((task) => matchesType(task) && matchesSearch(task));

    const focus = scoped
      .filter(isFocusTask)
      .sort((a, b) => focusRank(a) - focusRank(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    const scheduled = scoped.filter(isScheduledIdleTask).sort((a, b) => {
      const ta = a.nextTimeStartAt ? dayjs(a.nextTimeStartAt).valueOf() : Number.MAX_SAFE_INTEGER;
      const tb = b.nextTimeStartAt ? dayjs(b.nextTimeStartAt).valueOf() : Number.MAX_SAFE_INTEGER;

      return ta - tb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });

    const history = scoped.filter(isHistoryTask).sort((a, b) => {
      const ta = a.startedAt ? dayjs(a.startedAt).valueOf() : 0;
      const tb = b.startedAt ? dayjs(b.startedAt).valueOf() : 0;

      return tb - ta || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    });

    return { focus, scheduled, history };
  }, [tasks, typeFilter, searchQuery]);

  const compactCounts = useMemo(() => {
    const all = tasks.length;
    const active = tasks.filter(
      (task) => isFocusTask(task) && task.status !== BTaskStatus.Error,
    ).length;
    const scheduled = tasks.filter(isScheduledIdleTask).length;
    const failed = tasks.filter(
      (task) =>
        task.status === BTaskStatus.Error ||
        (!task.isPersistent && task.status === BTaskStatus.Cancelled),
    ).length;
    const completed = tasks.filter(
      (task) => !task.isPersistent && task.status === BTaskStatus.Completed,
    ).length;

    return { all, active, scheduled, failed, completed };
  }, [tasks]);

  const formatCountdownLabel = (iso: string) => {
    const dueNow = t<string>("floatingAssistant.time.dueNow");
    const raw = formatCountdown(iso, now, dueNow);

    if (!raw || raw === dueNow) return raw;

    return t<string>("floatingAssistant.time.inDuration", { duration: raw });
  };

  if (tasks.length === 0) {
    return (
      <div className={page ? "h-[80px] flex items-center justify-center" : "bk-task-empty"}>
        {t("floatingAssistant.empty.noBackgroundTask")}
      </div>
    );
  }

  if (page) {
    const pageFilterOptions: {
      key: PageTaskFilter;
      label: string;
      color?: "default" | "primary" | "success" | "danger" | "warning";
    }[] = [
      { key: "all", label: t("common.label.all") },
      { key: "running", label: t("floatingAssistant.status.running"), color: "primary" },
      { key: "pending", label: t("floatingAssistant.status.pending"), color: "warning" },
      { key: "completed", label: t("floatingAssistant.status.completed"), color: "success" },
      { key: "failed", label: t("floatingAssistant.status.failed"), color: "danger" },
    ];

    return (
      <div className="flex flex-col gap-2">
        {typesWithTasks.length > 1 && (
          <div aria-label={t("common.label.type")} className="flex flex-wrap gap-1" role="group">
            <Chip
              aria-pressed={typeFilter == null}
              as="button"
              className="cursor-pointer focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              color={typeFilter == null ? "primary" : "default"}
              size="sm"
              variant={typeFilter == null ? "solid" : "flat"}
              onClick={() => setTypeFilter(null)}
            >
              {t("floatingAssistant.taskType.all")}
            </Chip>
            {typesWithTasks.map((type) => (
              <Chip
                key={type}
                aria-pressed={typeFilter === type}
                as="button"
                className="cursor-pointer focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
                color={typeFilter === type ? "primary" : "default"}
                size="sm"
                variant={typeFilter === type ? "solid" : "flat"}
                onClick={() => setTypeFilter(type)}
              >
                {typeLabel(type)}
              </Chip>
            ))}
          </div>
        )}
        <div aria-label={t("common.label.status")} className="flex flex-wrap gap-1" role="group">
          {pageFilterOptions.map((option) => (
            <Chip
              key={option.key}
              aria-pressed={pageFilter === option.key}
              as="button"
              className="cursor-pointer focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-2"
              color={pageFilter === option.key ? (option.color ?? "default") : "default"}
              size="sm"
              variant={pageFilter === option.key ? "solid" : "flat"}
              onClick={() => setPageFilter(option.key)}
            >
              {option.label} ({pageCounts[option.key]})
            </Chip>
          ))}
        </div>

        <div className="background-task-table-scroll">
          <Table isCompact removeWrapper aria-label={t("backgroundTask.page.title")}>
            <TableHeader columns={pageColumns}>
              {(column) => <TableColumn key={column.key}>{column.label}</TableColumn>}
            </TableHeader>
            <TableBody emptyContent={t("floatingAssistant.empty.noTasksMatchFilter")}>
              {pageFilteredTasks.map((task) => {
                const elapsedMs = computeDisplayElapsedMs(task);
                const remainingMs = computeDisplayRemainingMs(task);

                return (
                  <TableRow
                    key={task.id}
                    className={`transition-opacity ${task.id === cleaningTaskId ? "opacity-0" : ""} ${task.status === BTaskStatus.Error ? "task-row-error" : ""}`}
                    onTransitionEnd={(evt) => {
                      if (evt.propertyName === "opacity" && task.id === cleaningTaskId) {
                        BApi.backgroundTask.cleanBackgroundTask(task.id);
                      }
                    }}
                  >
                    {[
                      <TableCell key="name">
                        <div className="flex items-center gap-1">
                          <span className="max-w-[260px] truncate text-sm" title={task.name}>
                            {task.name}
                          </span>
                          {task.description && (
                            <Tooltip color="secondary" content={task.description}>
                              <QuestionCircleOutlined className="text-base opacity-60" />
                            </Tooltip>
                          )}
                        </div>
                        {task.process && (
                          <p
                            className="mt-0.5 max-w-[290px] truncate text-xs text-default-500"
                            title={task.process}
                          >
                            {task.process}
                          </p>
                        )}
                        {task.reasonForUnableToStart && (
                          <p
                            className="mt-0.5 max-w-[290px] truncate text-xs text-warning"
                            title={task.reasonForUnableToStart}
                          >
                            {task.reasonForUnableToStart}
                          </p>
                        )}
                      </TableCell>,
                      <TableCell key="status">
                        <div className="flex items-center gap-1">
                          <PageTaskStatusIcon
                            task={task}
                            onShowError={() => handleShowError(task)}
                          />
                          {task.status !== BTaskStatus.WaitingForInput && (
                            <span
                              className={`whitespace-nowrap text-xs ${task.status === BTaskStatus.Error ? "text-danger" : "text-default-600"}`}
                            >
                              {t(statusLabels[task.status])}
                            </span>
                          )}
                          {task.status === BTaskStatus.Error && task.briefError && (
                            <span
                              className="text-xs text-danger truncate max-w-[100px]"
                              title={task.briefError}
                            >
                              {task.briefError}
                            </span>
                          )}
                        </div>
                      </TableCell>,
                      <TableCell key="progress">
                        {[BTaskStatus.Completed, BTaskStatus.Cancelled, BTaskStatus.Error].includes(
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
                                  task.status === BTaskStatus.Running
                                    ? "progress-bar-indicator"
                                    : "",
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
                      <TableCell key="time">
                        <div className="flex flex-col text-xs whitespace-nowrap h-[2lh] tabular-nums">
                          <span className="text-default-500">
                            {task.startedAt
                              ? formatClockWithDay(task.startedAt, now, true)
                              : "--:--:--"}
                          </span>
                          <span className="font-medium">
                            {elapsedMs != null ? formatElapsedDuration(elapsedMs) : "--:--"}
                          </span>
                        </div>
                      </TableCell>,
                      <TableCell key="remaining">
                        {(() => {
                          if (
                            task.status === BTaskStatus.Completed ||
                            task.status === BTaskStatus.Cancelled ||
                            task.percentage === 100
                          ) {
                            return null;
                          }
                          if (remainingMs == null) {
                            if (task.nextTimeStartAt && !renderSchedule) {
                              return (
                                <Tooltip
                                  content={t("floatingAssistant.label.nextRun")}
                                  placement="top"
                                >
                                  <span className="text-xs text-default-500 tabular-nums">
                                    {formatClockWithDay(task.nextTimeStartAt, now, false)}
                                  </span>
                                </Tooltip>
                              );
                            }

                            return null;
                          }
                          const remaining = formatRemainingDuration(
                            remainingMs,
                            t<string>("floatingAssistant.time.finishing"),
                          );
                          const estimatedEndTime = dayjs(now + remainingMs).format("HH:mm");

                          return (
                            <Tooltip
                              content={`${t("floatingAssistant.tip.estimatedCompletion")}: ${estimatedEndTime}`}
                              placement="top"
                            >
                              <span className="cursor-help text-xs tabular-nums">{remaining}</span>
                            </Tooltip>
                          );
                        })()}
                      </TableCell>,
                      ...(renderSchedule
                        ? [<TableCell key="schedule">{renderSchedule(task)}</TableCell>]
                        : []),
                      <TableCell key="operations">
                        <div className="flex items-center gap-1">{renderTaskActions(task)}</div>
                      </TableCell>,
                    ]}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  }

  // --- Redesigned Floating Compact View ---
  const toggleExpandedRow = (id: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);

      if (next.has(id)) next.delete(id);
      else next.add(id);

      return next;
    });
  };

  const compactTabs: {
    key: CompactTaskFilter;
    label: string;
    count: number;
    tone?: "accent" | "violet" | "danger";
  }[] = [
    { key: "all", label: t("common.label.all"), count: compactCounts.all },
    {
      key: "active",
      label: t("floatingAssistant.filter.active"),
      count: compactCounts.active,
      tone: "accent",
    },
    ...(compactCounts.scheduled > 0
      ? [
          {
            key: "scheduled" as const,
            label: t("floatingAssistant.filter.scheduled"),
            count: compactCounts.scheduled,
            tone: "violet" as const,
          },
        ]
      : []),
    {
      key: "failed",
      label: t("floatingAssistant.status.failed"),
      count: compactCounts.failed,
      tone: "danger",
    },
    {
      key: "completed",
      label: t("floatingAssistant.status.completed"),
      count: compactCounts.completed,
    },
  ];

  const visibleFocus =
    compactFilter === "all"
      ? compactGroups.focus
      : compactFilter === "active"
        ? compactGroups.focus.filter((task) => task.status !== BTaskStatus.Error)
        : compactFilter === "failed"
          ? compactGroups.focus.filter((task) => task.status === BTaskStatus.Error)
          : [];

  const visibleScheduled =
    compactFilter === "all" || compactFilter === "scheduled" ? compactGroups.scheduled : [];

  const visibleHistory =
    compactFilter === "all"
      ? compactGroups.history
      : compactFilter === "completed"
        ? compactGroups.history.filter((task) => task.status === BTaskStatus.Completed)
        : compactFilter === "failed"
          ? compactGroups.history.filter((task) => task.status === BTaskStatus.Cancelled)
          : [];

  const isEmptyAfterFilter =
    visibleFocus.length === 0 && visibleScheduled.length === 0 && visibleHistory.length === 0;

  // Auto-collapse a large idle scheduled list when active focus cards are on screen so
  // 10+ persistent tasks never drown out live running work; users can expand with one click.
  const scheduledCollapsed =
    compactFilter === "all" &&
    (scheduledCollapsedOverride ?? (visibleFocus.length > 0 && visibleScheduled.length > 6));

  const renderFocusCard = (task: BTask) => {
    const tone = compactCardTone(task.status);
    const elapsedMs = computeDisplayElapsedMs(task);
    const remainingMs = computeDisplayRemainingMs(task);
    const showProgress =
      isRunningGroupStatus(task.status) ||
      task.status === BTaskStatus.Paused ||
      task.status === BTaskStatus.WaitingForInput ||
      task.status === BTaskStatus.NotStarted;
    const isMoveWaiting =
      task.type === BTaskType.MoveResources && task.status === BTaskStatus.WaitingForInput;
    const stepText = task.process || task.reasonForUnableToStart;
    const remainingLabel =
      remainingMs != null
        ? formatRemainingDuration(remainingMs, t<string>("floatingAssistant.time.finishing"))
        : undefined;
    const etaClock =
      remainingMs != null && remainingMs > 0 && isRunningGroupStatus(task.status)
        ? dayjs(now + remainingMs).format("HH:mm")
        : undefined;
    const hasTelemetry =
      Boolean(task.startedAt) ||
      elapsedMs != null ||
      remainingLabel != null ||
      Boolean(task.nextTimeStartAt);

    return (
      <article
        key={task.id}
        className={`bk-task-card transition-opacity ${task.id === cleaningTaskId ? "opacity-0" : ""}`}
        data-status={tone}
        data-task-id={task.id}
        onTransitionEnd={(evt) => {
          if (evt.propertyName === "opacity" && task.id === cleaningTaskId) {
            BApi.backgroundTask.cleanBackgroundTask(task.id);
          }
        }}
      >
        <div className="bk-task-card-top">
          <div className="bk-task-identity">
            <div className="bk-task-title-row">
              <span className="bk-task-name" title={task.name}>
                {task.name}
              </span>
              <CompactStatusBadge task={task} onShowError={() => handleShowError(task)} />
              {task.isPersistent && (
                <Tooltip content={t("floatingAssistant.tip.persistentScheduledTask")}>
                  <span className="bk-task-pin-badge">
                    <LuPin aria-hidden />
                    {t("floatingAssistant.badge.persistent")}
                  </span>
                </Tooltip>
              )}
            </div>
            {task.description && (
              <p className="bk-task-desc" title={task.description}>
                {task.description}
              </p>
            )}
          </div>
          <div className="bk-task-row-actions">{renderTaskActions(task, !isMoveWaiting)}</div>
        </div>

        {showProgress && (
          <div className="bk-task-progress-block">
            <div className="bk-task-step-row">
              <span
                className={`bk-task-step-text ${task.reasonForUnableToStart && !task.process ? "is-warning" : ""}`}
                title={stepText}
              >
                {stepText ?? ""}
              </span>
              <span className="bk-task-step-pct">{task.percentage ?? 0}%</span>
            </div>
            <CompactProgress
              aria-label={`${task.name} ${t("common.label.progress")}`}
              className={
                task.status === BTaskStatus.Running
                  ? "bk-task-running"
                  : task.status === BTaskStatus.Paused ||
                      task.status === BTaskStatus.WaitingForInput
                    ? "bk-task-paused-bar"
                    : undefined
              }
              value={task.percentage ?? 0}
            />
          </div>
        )}

        {isMoveWaiting && (
          <div className="bk-task-callout is-warning">
            <span className="bk-task-callout-lead">
              <LuAlertTriangle aria-hidden />
              <span className="bk-task-callout-text" title={task.message}>
                {task.message || t("resourceMove.panel.waitingForInput")}
              </span>
            </span>
            <CompactButton
              className="bk-task-callout-cta"
              size="sm"
              onPress={() => openMovePanel()}
            >
              {t<string>("resourceMove.panel.open", "Move panel")}
            </CompactButton>
          </div>
        )}

        {task.status === BTaskStatus.Error && (task.briefError || task.error) && (
          <div className="bk-task-callout is-danger">
            <span className="bk-task-callout-lead">
              <LuAlertTriangle aria-hidden />
              <span className="bk-task-callout-text" title={task.briefError || task.error}>
                {task.briefError || task.error}
              </span>
            </span>
            {task.error && (
              <CompactButton
                className="bk-task-callout-cta"
                intent="ghost"
                size="sm"
                onPress={() => handleShowError(task)}
              >
                {t("floatingAssistant.action.viewError")}
              </CompactButton>
            )}
          </div>
        )}

        {hasTelemetry && (
          <div className="bk-task-telemetry">
            {task.startedAt && (
              <span className="bk-task-metric">
                <LuClock aria-hidden />
                <span>{t("floatingAssistant.time.started")}</span>
                <span className="bk-task-metric-v">
                  {formatClockWithDay(task.startedAt, now, true)}
                </span>
              </span>
            )}
            {elapsedMs != null && (
              <span className="bk-task-metric">
                <LuTimer aria-hidden />
                <span>{t("floatingAssistant.time.elapsed")}</span>
                <span
                  className={`bk-task-metric-v ${isRunningGroupStatus(task.status) ? "is-live" : ""}`}
                >
                  {formatElapsedDuration(elapsedMs)}
                </span>
              </span>
            )}
            {remainingLabel != null && (
              <Tooltip
                content={
                  etaClock
                    ? `${t("floatingAssistant.tip.estimatedCompletion")}: ${etaClock}`
                    : t("floatingAssistant.tip.estimatedCompletion")
                }
                placement="top"
              >
                <span className="bk-task-metric">
                  <LuHourglass aria-hidden />
                  <span>{t("floatingAssistant.time.remaining")}</span>
                  <span className="bk-task-metric-v is-eta">{remainingLabel}</span>
                  {etaClock && (
                    <span className="bk-task-metric-sub">
                      ({t("floatingAssistant.time.etaAt", { time: etaClock })})
                    </span>
                  )}
                </span>
              </Tooltip>
            )}
            {remainingLabel == null && task.nextTimeStartAt && (
              <span className="bk-task-metric">
                <LuCalendarClock aria-hidden />
                <span>{t("floatingAssistant.label.nextRun")}</span>
                <span className="bk-task-metric-v is-next">
                  {formatClockWithDay(task.nextTimeStartAt, now, false)}
                </span>
                <span className="bk-task-metric-sub">
                  ({formatCountdownLabel(task.nextTimeStartAt)})
                </span>
              </span>
            )}
          </div>
        )}
      </article>
    );
  };

  const renderCompactRow = (task: BTask, kind: "scheduled" | "history") => {
    const expanded = expandedRows.has(task.id);
    const elapsedMs = computeDisplayElapsedMs(task);
    const nextClock = task.nextTimeStartAt
      ? formatClockWithDay(task.nextTimeStartAt, now, false)
      : undefined;
    const nextCountdown = task.nextTimeStartAt
      ? formatCountdownLabel(task.nextTimeStartAt)
      : undefined;
    const hasDetails =
      Boolean(task.description) ||
      Boolean(task.process) ||
      Boolean(task.startedAt) ||
      elapsedMs != null ||
      Boolean(nextClock);

    return (
      <div
        key={task.id}
        className={`bk-task-compact-item transition-opacity ${task.id === cleaningTaskId ? "opacity-0" : ""}`}
        data-task-id={task.id}
        onTransitionEnd={(evt) => {
          if (evt.propertyName === "opacity" && task.id === cleaningTaskId) {
            BApi.backgroundTask.cleanBackgroundTask(task.id);
          }
        }}
      >
        <div className="bk-task-compact-row">
          {hasDetails ? (
            <button
              aria-expanded={expanded}
              className="bk-task-compact-trigger"
              type="button"
              onClick={() => toggleExpandedRow(task.id)}
            >
              <span
                aria-hidden
                className={`bk-task-dot ${
                  kind === "scheduled"
                    ? "is-scheduled"
                    : task.status === BTaskStatus.Cancelled
                      ? "is-cancelled"
                      : "is-done"
                }`}
              />
              <span className="bk-task-compact-name" title={task.name}>
                {task.name}
              </span>
              {kind === "scheduled" && nextClock ? (
                <Tooltip content={t("floatingAssistant.label.nextRun")} placement="top">
                  <span className="bk-task-compact-time">
                    <LuCalendarClock aria-hidden />
                    <strong>{nextClock}</strong>
                    {nextCountdown && <span className="bk-task-compact-cd">({nextCountdown})</span>}
                  </span>
                </Tooltip>
              ) : elapsedMs != null ? (
                <span className="bk-task-compact-time">
                  <LuTimer aria-hidden />
                  <strong>{formatElapsedDuration(elapsedMs)}</strong>
                </span>
              ) : null}
            </button>
          ) : (
            <div className="bk-task-compact-trigger is-static">
              <span
                aria-hidden
                className={`bk-task-dot ${
                  kind === "scheduled"
                    ? "is-scheduled"
                    : task.status === BTaskStatus.Cancelled
                      ? "is-cancelled"
                      : "is-done"
                }`}
              />
              <span className="bk-task-compact-name" title={task.name}>
                {task.name}
              </span>
            </div>
          )}
          <div className="bk-task-row-actions bk-task-compact-ops">{renderTaskActions(task)}</div>
        </div>
        {expanded && hasDetails && (
          <div className="bk-task-compact-detail">
            {task.description && <p className="bk-task-compact-desc">{task.description}</p>}
            {task.process && <p className="bk-task-compact-process">{task.process}</p>}
            <div className="bk-task-compact-meta">
              {task.startedAt && (
                <span>
                  {t("floatingAssistant.time.lastRun")}{" "}
                  {formatClockWithDay(task.startedAt, now, true)}
                </span>
              )}
              {elapsedMs != null && (
                <span>
                  {t("floatingAssistant.time.elapsed")} {formatElapsedDuration(elapsedMs)}
                </span>
              )}
              {nextClock && (
                <span>
                  {t("floatingAssistant.label.nextRun")} {nextClock}
                  {nextCountdown ? ` (${nextCountdown})` : ""}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const nearestScheduled = visibleScheduled.find((item) => item.nextTimeStartAt);

  return (
    <div className="bk-task-table">
      <div className="bk-task-toolbar">
        <div aria-label={t("common.label.status")} className="bk-task-seg-tabs" role="group">
          {compactTabs.map((tab) => (
            <button
              key={tab.key}
              aria-label={`${tab.label} ${tab.count}`}
              aria-pressed={compactFilter === tab.key}
              className="bk-task-seg-tab"
              data-tone={tab.tone}
              type="button"
              onClick={() => setCompactFilter(tab.key)}
            >
              <span>{tab.label}</span>
              <span className="bk-task-seg-count">{tab.count}</span>
            </button>
          ))}
        </div>
        {tasks.length >= 6 && (
          <label className="bk-task-search">
            <LuSearch aria-hidden />
            <input
              aria-label={t("floatingAssistant.search.placeholder")}
              placeholder={t("floatingAssistant.search.placeholder")}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>
        )}
      </div>

      {typesWithTasks.length > 1 && (
        <div aria-label={t("common.label.type")} className="bk-task-filters" role="group">
          <CompactButton
            aria-pressed={typeFilter == null}
            data-task-color="primary"
            intent="ghost"
            size="sm"
            onPress={() => setTypeFilter(null)}
          >
            {t("floatingAssistant.taskType.all")}
          </CompactButton>
          {typesWithTasks.map((type) => (
            <CompactButton
              key={type}
              aria-pressed={typeFilter === type}
              data-task-color="primary"
              intent="ghost"
              size="sm"
              onPress={() => setTypeFilter(type)}
            >
              {typeLabel(type)}
            </CompactButton>
          ))}
        </div>
      )}

      {isEmptyAfterFilter ? (
        <div className="bk-task-empty">{t("floatingAssistant.empty.noTasksMatchFilter")}</div>
      ) : (
        <div className="bk-task-sections">
          {visibleFocus.length > 0 && (
            <section className="bk-task-section">
              {compactFilter === "all" &&
                (visibleScheduled.length > 0 || visibleHistory.length > 0) && (
                  <div className="bk-task-section-head">
                    <span className="bk-task-section-label">
                      <span>{t("floatingAssistant.section.active")}</span>
                      <span className="bk-task-section-badge">{visibleFocus.length}</span>
                    </span>
                  </div>
                )}
              <div className="bk-task-focus-list">{visibleFocus.map(renderFocusCard)}</div>
            </section>
          )}

          {visibleScheduled.length > 0 && (
            <section className="bk-task-section">
              <div className="bk-task-section-head">
                <button
                  aria-expanded={!scheduledCollapsed}
                  className={`bk-task-section-toggle ${scheduledCollapsed ? "is-collapsed" : ""}`}
                  type="button"
                  onClick={() => setScheduledCollapsedOverride(!scheduledCollapsed)}
                >
                  <LuChevronDown aria-hidden className="bk-task-chev" />
                  <span>{t("floatingAssistant.section.scheduled")}</span>
                  <span className="bk-task-section-badge">{visibleScheduled.length}</span>
                </button>
                {nearestScheduled?.nextTimeStartAt && (
                  <span className="bk-task-section-meta">
                    {t("floatingAssistant.time.nextSummary", {
                      name: nearestScheduled.name,
                      countdown: formatCountdownLabel(nearestScheduled.nextTimeStartAt),
                    })}
                  </span>
                )}
              </div>
              {!scheduledCollapsed && (
                <div className="bk-task-compact-list">
                  {visibleScheduled.map((task) => renderCompactRow(task, "scheduled"))}
                </div>
              )}
            </section>
          )}

          {visibleHistory.length > 0 && (
            <section className="bk-task-section">
              <div className="bk-task-section-head">
                <button
                  aria-expanded={!historyCollapsed}
                  className={`bk-task-section-toggle ${historyCollapsed ? "is-collapsed" : ""}`}
                  type="button"
                  onClick={() => setHistoryCollapsed((v) => !v)}
                >
                  <LuChevronDown aria-hidden className="bk-task-chev" />
                  <span>{t("floatingAssistant.section.history")}</span>
                  <span className="bk-task-section-badge">{visibleHistory.length}</span>
                </button>
              </div>
              {!historyCollapsed && (
                <div className="bk-task-compact-list">
                  {visibleHistory.map((task) => renderCompactRow(task, "history"))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
