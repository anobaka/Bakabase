"use client";

import { accessRestrictionLabel, isFileVerificationStage, type CenterTask } from "../downloadCenter";
import type { BakabaseModulesDownloaderModelsTasksDownloadTaskExecution as DownloadTaskExecution } from "@/sdk/Api";
import type { SyntheticEvent } from "react";
import type { ChipProps, CircularProgressProps } from "@/components/bakaui";
import type { DownloadTask } from "@/core/models/DownloadTask";

import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AiOutlineDelete,
  AiOutlineDownload,
  AiOutlineDown,
  AiOutlineEdit,
  AiOutlineEllipsis,
  AiOutlineFile,
  AiOutlineFolderOpen,
  AiOutlineInfoCircle,
  AiOutlinePlayCircle,
  AiOutlineRedo,
  AiOutlineStop,
  AiOutlineWarning,
} from "react-icons/ai";
import { TbMagnet, TbMagnetOff } from "react-icons/tb";

import { usePluginsStore } from "@/stores/plugins";
import { sitePresentation } from "@/components/PluginHost/contributions";
import { downloadTaskIcon } from "./TaskDetailModal/models";
import { useEstimatedRemainingLabel } from "./EstimatedRemainingTime";
import TaskLinkCopyButton from "./TaskLinkCopyButton";
import { OwnedCloudCopyButton } from "./OwnedCloudCopy";
import { VerifyExistingFilesButton } from "./VerifyExistingDownloadFiles";

import { humanFileSize } from "@/components/utils";
import {
  DownloadTaskAction,
  DownloadTaskStatus,
  ExHentaiDownloadMode,
} from "@/sdk/constants";
import { parseExHentaiDownloadOptions, resolveExHentaiDownloadMode } from "../exHentaiDownloadMode";
import { exHentaiDownloadProblemSummary } from "../exHentaiDownloadProblem";
import {
  Button,
  Chip,
  Dropdown,
  DropdownItem,
  DropdownMenu,
  DropdownTrigger,
  Progress,
  Tooltip,
  toast,
} from "@/components/bakaui";
import ThirdPartyIcon from "@/components/ThirdPartyIcon";

export const DOWNLOAD_TASK_ITEM_HEIGHT = 128;
export const DOWNLOAD_TASK_ROW_HEIGHT = 116;

// React Aria keyboard events already stop by default; native React events need the boundary.
const stopPropagation = (event: SyntheticEvent) => {
  if (!("continuePropagation" in event)) {
    event.stopPropagation();
  }
};

export type TaskRowProps = {
  task: DownloadTask;
  execution?: DownloadTaskExecution;
  centerTask?: CenterTask;
  childCount?: number;
  childrenExpanded?: boolean;
  onToggleChildren?: (id: number) => void;
  statusColor: ChipProps["color"];
  progressColor: CircularProgressProps["color"];
  formatDateTime: (value?: string | Date | null) => string;
  onStart: (id: number) => void;
  onDownloadDirectly: (id: number) => Promise<void>;
  onDownloadWithBt: (id: number) => Promise<void>;
  onDownloadTorrentFile: (id: number) => Promise<void>;
  onStop: (id: number) => void;
  onEdit: (id: number) => void;
  onOpenFolder: (task: DownloadTask) => void;
  openFolderLabel?: string;
  onDelete: (id: number) => void;
  onShowError: (task: DownloadTask) => void;
  onClick: (id: number, e: any) => void;
  onContextMenu: (id: number, e: any) => void;
};

/**
 * One row of the download task list.
 *
 * Split out of the page and memoized on purpose. The list is virtualized, but its children are
 * still built in full on every render — so with several hundred tasks the page was allocating tens
 * of thousands of elements for every pushed progress tick, whether or not anything on screen had
 * changed. As one memoized component per row, an unchanged row costs a single element and no work
 * at all. Every callback prop must therefore be referentially stable, or the memo buys nothing.
 */
const TaskRow = memo(function TaskRow({
  task,
  execution,
  centerTask,
  childCount = 0,
  childrenExpanded = false,
  onToggleChildren,
  statusColor,
  progressColor,
  formatDateTime,
  onStart,
  onDownloadDirectly,
  onDownloadWithBt,
  onDownloadTorrentFile,
  onStop,
  onEdit,
  onOpenFolder,
  openFolderLabel,
  onDelete,
  onShowError,
  onClick,
  onContextMenu,
}: TaskRowProps) {
  const { t } = useTranslation();
  const verificationStage = task.fileVerification?.stage ??
    (isFileVerificationStage(centerTask?.stage) ? centerTask?.stage : undefined);
  const restriction = accessRestrictionLabel(centerTask, t);
  const hasErrorMessage = task.status === DownloadTaskStatus.Failed && !!task.message;
  const errorSummary = exHentaiDownloadProblemSummary(task.message, t) ?? task.message;
  // A task can complete and still leave notes behind (e.g. items it skipped). The message is a
  // plain-text block whose first line is the summary; the full block opens in the same dialog.
  const hasNotices = task.status === DownloadTaskStatus.Complete && !!task.message;
  const noticeSummary = task.message?.split("\n", 1)[0];
  const descriptors = usePluginsStore((s) => s.descriptors);
  const Icon = downloadTaskIcon(task.thirdPartyId, task.type, descriptors);
  const progressValue = centerTask
    ? centerTask.progress
    : execution
      ? execution.progress
      : task.progress;
  const progress =
    progressValue != null && Number.isFinite(progressValue)
      ? Math.min(100, Math.max(0, progressValue))
      : undefined;
  const executionActive =
    execution &&
    ["running", "queued", "waiting", "processing", "preparing"].includes(execution.status);
  const actions = verificationStage ? [] : centerTask
    ? (centerTask.availableActions ?? []).flatMap((action) =>
        action === "start"
          ? [DownloadTaskAction.StartManually]
          : action === "retry"
            ? [DownloadTaskAction.Restart]
            : action === "stop"
              ? [DownloadTaskAction.Disable]
              : [],
      )
    : executionActive
      ? [DownloadTaskAction.Disable]
      : execution && ["stopped", "failed", "processingFailed"].includes(execution.status)
        ? [DownloadTaskAction.StartManually]
        : task.availableActions;
  const executionSummary = execution
    ? t("downloader.execution.summary", {
        completed: execution.completedCount,
        total: execution.totalCount,
        running: execution.runningCount,
        queued: execution.queuedCount,
        waiting: execution.waitingCount,
        failed: execution.failedCount,
        stopped: execution.stoppedCount,
      })
    : undefined;
  const downloadedSize =
    !execution &&
    task.downloadedBytes != null &&
    Number.isFinite(task.downloadedBytes) &&
    task.downloadedBytes >= 0
      ? humanFileSize(task.downloadedBytes, false, 1)
      : undefined;
  const executionSpeed = execution?.speedBytesPerSecond;
  const downloadSpeed =
    executionSpeed != null && executionSpeed > 0
      ? `${humanFileSize(executionSpeed, false, 1)}/s`
      : task.status === DownloadTaskStatus.Downloading &&
          task.downloadSpeedBytesPerSecond != null &&
          Number.isFinite(task.downloadSpeedBytesPerSecond) &&
          task.downloadSpeedBytesPerSecond > 0
        ? `${humanFileSize(task.downloadSpeedBytesPerSecond, false, 1)}/s`
        : undefined;
  const name = task.name || task.key;
  const createdAt = `${t<string>("downloader.label.createdAt")} ${formatDateTime(task.createdAt)}`;
  const completedAt =
    task.completedAt && !execution && !restriction
      ? `${t<string>("downloader.label.completedAt")} ${formatDateTime(task.completedAt)}`
      : undefined;
  const nextStart = task.nextStartDt && !restriction
    ? `${t<string>("downloader.label.nextStartTime")} ${formatDateTime(task.nextStartDt)}`
    : undefined;
  const errorLabel =
    task.failureTimes > 0
      ? t<string>("downloader.action.showError", { count: task.failureTimes })
      : t<string>("downloader.action.viewError");
  const noticesLabel = t<string>("downloader.action.viewNotices");
  const estimatedRemaining = useEstimatedRemainingLabel(task);

  return (
    <div
      aria-label={name}
      className="flex w-full min-w-0 flex-col justify-between gap-1 py-1 text-left outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-primary"
      role="button"
      style={{ height: DOWNLOAD_TASK_ROW_HEIGHT }}
      tabIndex={0}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest("[data-task-action]")) {
          onClick(task.id, e);
        }
      }}
      onContextMenu={(e) => onContextMenu(task.id, e)}
      onKeyDown={(e) => {
        // Buttons and portalled menu items have their own keyboard interaction. Only a focused
        // row may translate Enter/Space into selection; bubbling presses must never select it.
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          stopPropagation(e);
          onClick(task.id, e);
        }
      }}
    >
      <div className="flex h-10 min-w-0 shrink-0 items-center gap-2.5">
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-default-100">
          <ThirdPartyIcon size="md" thirdPartyId={task.thirdPartyId} />
          {Icon && (
            <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-content1 p-0.5 text-default-500">
              <Icon aria-hidden className="text-xs" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="truncate text-sm font-semibold leading-5 text-foreground" title={name}>
              {name}
            </div>
            <TorrentIndicator
              formatDateTime={formatDateTime}
              task={task}
              onDownloadDirectly={onDownloadDirectly}
              onDownloadWithBt={onDownloadWithBt}
              onDownloadTorrentFile={onDownloadTorrentFile}
            />
          </div>
          <div className="flex min-w-0 items-center gap-1 text-xs leading-4 text-default-400">
            <span className="truncate" title={task.key}>
              {task.name ? task.key : `#${task.id}`}
            </span>
            <TaskLinkCopyButton value={task.key} />
          </div>
        </div>
        {centerTask?.ownedCopy && centerTask.ownedCopy.status !== "notApplicable" && (
          <OwnedCloudCopyButton copy={centerTask.ownedCopy} thirdPartyId={centerTask.thirdPartyId} />
        )}
        <Chip className="h-6 shrink-0" color={verificationStage ? "primary" : statusColor} size="sm" variant="flat">
          {verificationStage
            ? t("downloadCenter.status.running")
            : centerTask
            ? t(`downloadCenter.status.${centerTask.status}`)
            : execution
              ? t(`downloader.execution.status.${execution.status}`)
              : t<string>(DownloadTaskStatus[task.status])}
        </Chip>
      </div>
      <div className="flex h-8 min-w-0 shrink-0 items-center gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2 text-xs leading-4">
            {verificationStage ? (
              <span className="min-w-0 flex-1 truncate text-default-500">
                {t(`downloadCenter.stage.${verificationStage}`, { defaultValue: verificationStage })}
              </span>
            ) : restriction ? (
              <span className="min-w-0 flex-1 truncate text-default-600" title={restriction}>
                {restriction}
              </span>
            ) : executionSummary ? (
              <span
                data-task-action
                className="min-w-0 flex-1"
                role="presentation"
                onClick={stopPropagation}
                onContextMenu={stopPropagation}
                onKeyDown={stopPropagation}
              >
                <Button
                  className="h-4 min-h-0 w-full min-w-0 justify-start truncate px-0 text-xs"
                  size="sm"
                  variant="light"
                  title={executionSummary}
                  onPress={() => onEdit(task.id)}
                >
                  {executionSummary}
                </Button>
              </span>
            ) : hasErrorMessage ? (
              <span
                data-task-action
                className="min-w-0 flex-1"
                role="presentation"
                onClick={stopPropagation}
                onContextMenu={stopPropagation}
                onKeyDown={stopPropagation}
              >
                <Button
                  aria-label={errorLabel}
                  className="flex h-4 min-h-0 w-full min-w-0 justify-start gap-1 rounded-sm px-0 text-xs"
                  color="danger"
                  size="sm"
                  title={`${errorLabel}: ${errorSummary}`}
                  variant="light"
                  onPress={() => onShowError(task)}
                >
                  <AiOutlineWarning aria-hidden className="shrink-0 text-sm" />
                  <span className="truncate">{errorSummary}</span>
                </Button>
              </span>
            ) : hasNotices ? (
              <span
                data-task-action
                className="min-w-0 flex-1"
                role="presentation"
                onClick={stopPropagation}
                onContextMenu={stopPropagation}
                onKeyDown={stopPropagation}
              >
                <Button
                  aria-label={noticesLabel}
                  className="flex h-4 min-h-0 w-full min-w-0 justify-start gap-1 rounded-sm px-0 text-xs"
                  color="warning"
                  size="sm"
                  title={`${noticesLabel}: ${noticeSummary}`}
                  variant="light"
                  onPress={() => onShowError(task)}
                >
                  <AiOutlineInfoCircle aria-hidden className="shrink-0 text-sm" />
                  <span className="truncate">{noticeSummary}</span>
                </Button>
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate text-default-500" title={task.current}>
                {task.current
                  ? t(`downloadCenter.stage.${task.current}`, { defaultValue: task.current })
                  : t<string>("common.label.progress")}
              </span>
            )}
            {/* Keep the percentage last so it aligns across rows. Each optional value owns the
                separator before the next value, leaving no orphan when a value is unavailable. */}
            {!verificationStage && downloadedSize && (
              <>
                <span
                  aria-label={`${t<string>("downloader.label.downloadedFileSize")}: ${downloadedSize}`}
                  className="shrink-0 tabular-nums text-default-500"
                  title={`${t<string>("downloader.label.downloadedFileSize")}: ${downloadedSize}`}
                >
                  {downloadedSize}
                </span>
                <span aria-hidden className="shrink-0 text-default-300">
                  ·
                </span>
              </>
            )}
            {!verificationStage && !restriction && downloadSpeed && (
              <>
                <span
                  aria-label={`${t<string>("downloader.label.downloadSpeed")}: ${downloadSpeed}`}
                  className="shrink-0 tabular-nums text-default-500"
                  title={`${t<string>("downloader.label.downloadSpeed")}: ${downloadSpeed}`}
                >
                  {downloadSpeed}
                </span>
                <span aria-hidden className="shrink-0 text-default-300">
                  ·
                </span>
              </>
            )}
            {!verificationStage && !restriction && !execution && estimatedRemaining && (
              <>
                <span className="shrink-0 tabular-nums text-default-500" title={estimatedRemaining}>
                  {estimatedRemaining}
                </span>
                <span aria-hidden className="shrink-0 text-default-300">
                  ·
                </span>
              </>
            )}
            {!verificationStage && (
              <span className="shrink-0 tabular-nums text-default-500">
                {progress == null ? "—" : `${Math.round(progress)}%`}
              </span>
            )}
          </div>
          <Progress
            disableAnimation
            aria-label={t<string>("common.label.progress")}
            classNames={{ track: "h-1 bg-default-100" }}
            color={progressColor}
            size="sm"
            isIndeterminate={
              !!verificationStage || (progress == null && !!executionActive && execution?.status !== "waiting")
            }
            value={verificationStage ? undefined : progress ?? 0}
          />
        </div>
        <div
          data-task-action
          className="flex shrink-0 items-center gap-0.5"
          role="presentation"
          onClick={stopPropagation}
          onContextMenu={stopPropagation}
          onKeyDown={stopPropagation}
        >
          {!verificationStage && centerTask?.availableActions?.includes("verifyExistingFiles") && (
            <VerifyExistingFilesButton task={centerTask} />
          )}
          {actions?.map((action) => {
            switch (action) {
              case DownloadTaskAction.StartManually:
              case DownloadTaskAction.Restart: {
                const restarting = action === DownloadTaskAction.Restart;
                const label = t<string>(
                  execution?.status === "stopped"
                    ? "bt.action.resume"
                    : execution && ["failed", "processingFailed"].includes(execution.status)
                      ? "bt.action.retry"
                      : restarting
                        ? "downloader.action.restart"
                        : "downloader.action.start",
                );

                return (
                  <Tooltip key={`start-${task.id}-${action}`} content={label}>
                    <Button
                      isIconOnly
                      aria-label={label}
                      color="primary"
                      size="sm"
                      variant="flat"
                      onPress={() => onStart(task.id)}
                    >
                      {restarting ? (
                        <AiOutlineRedo aria-hidden className="text-lg" />
                      ) : (
                        <AiOutlinePlayCircle aria-hidden className="text-lg" />
                      )}
                    </Button>
                  </Tooltip>
                );
              }
              case DownloadTaskAction.Disable:
                return (
                  <Tooltip
                    key={`stop-${task.id}-${action}`}
                    content={t<string>("downloader.action.stop")}
                  >
                    <Button
                      isIconOnly
                      aria-label={t<string>("downloader.action.stop")}
                      color="warning"
                      size="sm"
                      variant="flat"
                      onPress={() => onStop(task.id)}
                    >
                      <AiOutlineStop aria-hidden className="text-lg" />
                    </Button>
                  </Tooltip>
                );
              default:
                return null;
            }
          })}
          <Tooltip content={t<string>("downloader.action.edit")}>
            <Button
              isIconOnly
              aria-label={t<string>("downloader.action.edit")}
              size="sm"
              variant="light"
              onPress={() => onEdit(task.id)}
            >
              <AiOutlineEdit aria-hidden className="text-lg" />
            </Button>
          </Tooltip>
          <Tooltip content={openFolderLabel ?? t<string>("common.action.openFolder")}>
            <Button
              isIconOnly
              aria-label={openFolderLabel ?? t<string>("common.action.openFolder")}
              isDisabled={!sitePresentation(task.thirdPartyId,descriptors).openTarget && !task.downloadPath}
              size="sm"
              variant="light"
              onPress={() => onOpenFolder(task)}
            >
              <AiOutlineFolderOpen aria-hidden className="text-lg" />
            </Button>
          </Tooltip>
          <Dropdown>
            <DropdownTrigger>
              <Button
                isIconOnly
                aria-label={t<string>("common.action.more")}
                size="sm"
                variant="light"
              >
                <AiOutlineEllipsis aria-hidden className="text-lg" />
              </Button>
            </DropdownTrigger>
            <DropdownMenu
              aria-label={t<string>("common.action.more")}
              onAction={(key) => {
                if (key === "delete") {
                  onDelete(task.id);
                }
              }}
            >
              <DropdownItem
                key="delete"
                color="danger"
                startContent={<AiOutlineDelete aria-hidden className="text-lg" />}
              >
                {t<string>("common.action.delete")}
              </DropdownItem>
            </DropdownMenu>
          </Dropdown>
        </div>
      </div>
      <div className="flex h-6 min-w-0 shrink-0 items-center gap-2">
        {childCount > 0 && (
          <Button
            data-task-action
            aria-expanded={childrenExpanded}
            className="h-6 min-h-0 shrink-0 px-1 text-xs"
            size="sm"
            variant="light"
            onPress={() => onToggleChildren?.(task.id)}
          >
            {t(
              childrenExpanded
                ? "downloadCenter.children.collapse"
                : "downloadCenter.children.expand",
              { count: childCount },
            )}
          </Button>
        )}
        <span
          aria-label={[createdAt, completedAt, nextStart].filter(Boolean).join(" · ")}
          className="min-w-0 flex-1 truncate text-xs text-default-400"
          title={[createdAt, completedAt, nextStart].filter(Boolean).join(" · ")}
        >
          {[completedAt, nextStart || createdAt].filter(Boolean).join(" · ")}
        </span>
      </div>
    </div>
  );
});

/**
 * What running the task has taught us about its torrent, if anything, as a small icon right after
 * the task name.
 *
 * The app already knew all of this — whether the task prefers torrents, and whether the last probe
 * found one — but only ever used it internally to order the queue, so from the list it was
 * impossible to tell a task that will download a small .torrent from one that is about to fetch a
 * few hundred images. These used to be text chips at the end of the row; most galleries have no
 * torrent, so a column of "No torrent" chips became the loudest thing in the list. An icon next to
 * the name keeps the fact visible where the eye already is, and the tooltip still carries the
 * detail. The icon also offers the other acquisition modes for a compatible task.
 */
const TorrentIndicator = ({
  task,
  formatDateTime,
  onDownloadDirectly,
  onDownloadWithBt,
  onDownloadTorrentFile,
}: {
  task: DownloadTask;
  formatDateTime: (value?: string | Date | null) => string;
  onDownloadDirectly: (id: number) => Promise<void>;
  onDownloadWithBt: (id: number) => Promise<void>;
  onDownloadTorrentFile: (id: number) => Promise<void>;
}) => {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const pendingRef = useRef(false);
  const metadata = task.metadata ?? {};
  const currentMode = resolveExHentaiDownloadMode({
    ...metadata,
    ...parseExHentaiDownloadOptions(task.options),
  });

  if (!sitePresentation(task.thirdPartyId).torrent) {
    return null;
  }

  let indicator: { Icon: typeof TbMagnet; className: string; label: string; tip: string };

  if (metadata.torrentFoundAt) {
    indicator = {
      Icon: TbMagnet,
      className: "text-success",
      label: t<string>("downloader.label.torrentAvailable"),
      tip: t<string>("downloader.tip.torrentFoundAt", {
        time: formatDateTime(metadata.torrentFoundAt),
      }),
    };
  } else if (metadata.noTorrentCheckedAt) {
    indicator = {
      Icon: TbMagnetOff,
      className: "text-warning",
      label: t<string>("downloader.label.torrentUnavailable"),
      tip: t<string>("downloader.tip.noTorrentCheckedAt", {
        time: formatDateTime(metadata.noTorrentCheckedAt),
      }),
    };
  } else if (metadata.preferTorrent === false) {
    // A deliberate opt-out is muted; no availability verdict was learned from this choice.
    indicator = {
      Icon: TbMagnetOff,
      className: "text-default-400",
      label: t<string>("downloader.label.torrentDisabled"),
      tip: t<string>("downloader.tip.torrentDisabled"),
    };
  } else {
    indicator = {
      Icon: TbMagnet,
      className: "text-default-400",
      label: t<string>("downloader.label.torrentUnknown"),
      tip: t<string>("downloader.tip.torrentUnknown"),
    };
  }

  const { Icon, className, label, tip } = indicator;
  const actions = [
    {
      key: "direct-download",
      mode: ExHentaiDownloadMode.Direct,
      label: "directDownload",
      Icon: AiOutlineDownload,
      run: onDownloadDirectly,
    },
    {
      key: "bt-download",
      mode: ExHentaiDownloadMode.Torrent,
      label: "btDownload",
      Icon: TbMagnet,
      run: onDownloadWithBt,
    },
    {
      key: "torrent-file-download",
      mode: ExHentaiDownloadMode.TorrentFile,
      label: "torrentFileDownload",
      Icon: AiOutlineFile,
      run: onDownloadTorrentFile,
    },
  ].filter((action) => action.mode !== currentMode);
  const download = async (action: (typeof actions)[number]) => {
    if (pendingRef.current) return;

    pendingRef.current = true;
    setPending(true);
    try {
      await action.run(task.id);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : error !== null &&
              typeof error === "object" &&
              "message" in error &&
              typeof error.message === "string"
            ? error.message
            : undefined;

      toast.danger(message || t<string>(`downloader.toast.${action.label}Failed`));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <span
      data-task-action
      className="inline-flex shrink-0"
      role="presentation"
      onClick={stopPropagation}
      onContextMenu={stopPropagation}
      onKeyDown={stopPropagation}
    >
      <Tooltip content={tip} isOpen={tooltipOpen} onOpenChange={setTooltipOpen}>
        <span className="inline-flex" tabIndex={-1}>
          <Dropdown isDisabled={pending}>
            <DropdownTrigger>
              <Button
                isIconOnly
                aria-description={tip}
                aria-label={label}
                className={`h-5 min-h-0 w-7 min-w-0 gap-0 rounded-sm p-0 ${className}`}
                isDisabled={pending}
                isLoading={pending}
                size="sm"
                variant="light"
                onBlur={() => setTooltipOpen(false)}
                onFocus={() => setTooltipOpen(true)}
              >
                <Icon aria-hidden className="text-base" />
                <AiOutlineDown aria-hidden className="text-[8px]" />
              </Button>
            </DropdownTrigger>
            <DropdownMenu
              aria-label={t<string>("downloader.action.torrentActions")}
              disabledKeys={pending ? actions.map((action) => action.key) : []}
              onAction={(key) => {
                const action = actions.find((action) => action.key === key);
                if (action) void download(action);
              }}
            >
              {actions.map(({ key, label, Icon }) => (
                <DropdownItem
                  key={key}
                  description={t<string>(`downloader.tip.${label}`)}
                  startContent={<Icon aria-hidden className="text-lg" />}
                >
                  {t<string>(`downloader.action.${label}`)}
                </DropdownItem>
              ))}
            </DropdownMenu>
          </Dropdown>
        </span>
      </Tooltip>
    </span>
  );
};

TaskRow.displayName = "TaskRow";

export default TaskRow;
