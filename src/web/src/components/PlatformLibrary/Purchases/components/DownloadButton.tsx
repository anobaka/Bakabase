import type { DLsiteWork } from "../types";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, CircularProgress } from "@heroui/react";
import { AiOutlineDownload, AiOutlineStop } from "react-icons/ai";

import { DOWNLOAD_TASK_ID_PREFIX } from "../types";
import { purchases } from "../../api";

import BApi from "@/sdk/BApi";
import Tooltip from "@/components/bakaui/components/Tooltip";
import { useBTasksStore } from "@/stores/bTasks";
import { useDLsiteOptionsStore, useDownloaderGlobalOptionsStore } from "@/stores/options";
import { BTaskStatus } from "@/sdk/constants";

/** Standalone download button - subscribes to stores directly to bypass Table memoization */
export function DownloadButton({
  work,
  onSetWorksLocalPath,
}: {
  work: DLsiteWork;
  onSetWorksLocalPath: (workId: string, localPath: string) => void;
}) {
  const { t } = useTranslation();
  const downloadTask = useBTasksStore((s) =>
    s.tasks.find((task) => task.id === `${DOWNLOAD_TASK_ID_PREFIX}${work.workId}`),
  );
  const sourceDownloadDir = useDLsiteOptionsStore((s) => s.data?.defaultPath);
  const globalDownloadDir = useDownloaderGlobalOptionsStore((s) => s.data?.defaultDownloadPath);
  const hasDownloadDir = !!(sourceDownloadDir?.trim() || globalDownloadDir?.trim());
  const [isStarting, setIsStarting] = useState(false);

  // Clear optimistic state once BTask arrives
  useEffect(() => {
    if (isStarting && downloadTask) {
      setIsStarting(false);
    }
  }, [isStarting, downloadTask]);

  const isDownloading =
    isStarting ||
    downloadTask?.status === BTaskStatus.Running ||
    downloadTask?.status === BTaskStatus.NotStarted;

  const handleDownload = async () => {
    setIsStarting(true);
    try {
      const rsp = await purchases.download(work.workId);

      if (rsp.code) {
        setIsStarting(false);
      } else if (rsp.data) {
        onSetWorksLocalPath(work.workId, rsp.data as string);
      }
    } catch {
      setIsStarting(false);
    }
  };

  const handleStop = async () => {
    const taskId = `${DOWNLOAD_TASK_ID_PREFIX}${work.workId}`;

    await BApi.backgroundTask.stopBackgroundTask(taskId);
  };

  if (isDownloading) {
    return (
      <Tooltip
        content={
          <div className="text-center">
            <div>{downloadTask?.process || t("resourceSource.dlsite.action.downloading")}</div>
            <div className="text-xs mt-1">{t("resourceSource.dlsite.action.stopDownload")}</div>
          </div>
        }
      >
        <div
          className="relative w-8 h-8 flex items-center justify-center cursor-pointer group"
          role="button"
          tabIndex={0}
          onClick={handleStop}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              handleStop();
            }
          }}
        >
          <CircularProgress
            showValueLabel
            className="group-hover:hidden"
            color="primary"
            size="sm"
            value={downloadTask?.percentage ?? 0}
          />
          <AiOutlineStop className="text-lg text-danger hidden group-hover:block" />
        </div>
      </Tooltip>
    );
  }

  if (work.isDownloaded) return null;

  return (
    <Tooltip
      content={
        hasDownloadDir
          ? t("resourceSource.dlsite.action.download")
          : t("resourceSource.dlsite.action.setDownloadDir")
      }
    >
      <span>
        <Button
          isIconOnly
          aria-label={t("resourceSource.dlsite.action.download")}
          color="warning"
          isDisabled={!hasDownloadDir}
          size="sm"
          variant="light"
          onPress={handleDownload}
        >
          <AiOutlineDownload className="text-lg" />
        </Button>
      </span>
    </Tooltip>
  );
}
