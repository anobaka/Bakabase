"use client";

import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import type { DestroyableProps } from "@/components/bakaui/types";
import type { PathMarkSyncStatus as PathMarkSyncStatusType } from "@/sdk/constants";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  AiOutlineSync,
  AiOutlineClockCircle,
  AiOutlineWarning,
  AiOutlineCheck,
  AiOutlineDelete,
} from "react-icons/ai";

import SyncProgressModal from "./SyncProgressModal";
import {
  getPathMarkSyncProgress,
  getSyncTaskForMark,
  isPathMarkSyncTaskActive,
  usePathMarkSyncCompletion,
} from "./pathMarkSyncTask";

import { libraryDialog } from "../libraryDialog";

import { Modal, Button, Chip, Spinner, Tooltip, CircularProgress } from "@/components/bakaui";
import { HelpCenterButton } from "@/components/HelpCenter";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";
import { useBTasksStore } from "@/stores/bTasks";
import { usePathMarksStore } from "@/stores/pathMarks";

export interface PendingSyncListModalProps extends DestroyableProps {
  librarySetup?: boolean;
  visible?: boolean;
  onClose?: () => void;
  onSyncComplete?: () => void;
}

// Group marks by path
interface PathGroup {
  path: string;
  marks: BakabaseAbstractionsModelsDomainPathMark[];
}

const getSyncStatusIcon = (status?: PathMarkSyncStatusType) => {
  switch (status) {
    case PathMarkSyncStatus.Pending:
      return <AiOutlineClockCircle className="text-warning" />;
    case PathMarkSyncStatus.Syncing:
      return <Spinner className="w-3 h-3" size="sm" />;
    case PathMarkSyncStatus.Synced:
      return <AiOutlineCheck className="text-success" />;
    case PathMarkSyncStatus.Failed:
      return <AiOutlineWarning className="text-danger" />;
    case PathMarkSyncStatus.PendingDelete:
      return <AiOutlineDelete className="text-danger" />;
    default:
      return <AiOutlineClockCircle className="text-default-400" />;
  }
};

const getSyncStatusLabel = (status?: PathMarkSyncStatusType, t?: (key: string) => string) => {
  const translate = t || ((key: string) => key);

  switch (status) {
    case PathMarkSyncStatus.Pending:
      return translate("pathMarkConfig.status.pending");
    case PathMarkSyncStatus.Syncing:
      return translate("pathMarkConfig.status.syncing");
    case PathMarkSyncStatus.Synced:
      return translate("pathMarkConfig.status.synced");
    case PathMarkSyncStatus.Failed:
      return translate("pathMarkConfig.status.failed");
    case PathMarkSyncStatus.PendingDelete:
      return translate("pathMarkConfig.status.pendingDelete");
    default:
      return translate("pathMarkConfig.status.unknown");
  }
};

const getMarkTypeLabel = (type?: number, t?: (key: string) => string) => {
  const translate = t || ((key: string) => key);

  switch (type) {
    case PathMarkType.Resource:
      return translate("Resource");
    case PathMarkType.Property:
      return translate("Property");
    case PathMarkType.MediaLibrary:
      return translate("Media Library");
    default:
      return translate("Unknown");
  }
};

const getMarkTypeColor = (type?: number) => {
  switch (type) {
    case PathMarkType.Resource:
      return "success";
    case PathMarkType.Property:
      return "primary";
    case PathMarkType.MediaLibrary:
      return "secondary";
    default:
      return "default";
  }
};

const PendingSyncListModal = ({
  librarySetup,
  visible = true,
  onClose,
  onSyncComplete,
  onDestroyed,
}: PendingSyncListModalProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [isOpen, setIsOpen] = useState(visible);
  const [loading, setLoading] = useState(false);
  const [pendingMarks, setPendingMarks] = useState<BakabaseAbstractionsModelsDomainPathMark[]>([]);
  const requestSequence = useRef(0);
  const storeAtLoad = useRef(usePathMarksStore.getState().marks);

  // Resource marks and property/library marks are handled by separate global tasks.
  const bTasks = useBTasksStore((state) => state.tasks);

  // Watch PathMarks store for real-time status updates via SignalR
  const pathMarksStore = usePathMarksStore((state) => state.marks);
  const deletedMarkIds = usePathMarksStore((state) => state.deletedMarkIds);

  const loadPendingMarks = useCallback(async () => {
    const request = ++requestSequence.current;
    const snapshot = usePathMarksStore.getState().marks;

    setLoading(true);
    try {
      const response = await BApi.pathMark.getPendingPathMarks();

      if (request !== requestSequence.current || response?.code) return;
      storeAtLoad.current = snapshot;
      setPendingMarks(response?.data || []);
    } catch (error) {
      console.error("Failed to load pending marks", error);
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadPendingMarks();
    }

    return () => {
      ++requestSequence.current;
    };
  }, [visible, loadPendingMarks, deletedMarkIds]);

  usePathMarkSyncCompletion(() => {
    if (visible) loadPendingMarks();
  });

  useEffect(() => {
    setIsOpen(visible);
  }, [visible]);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    onClose?.();
  }, [onClose]);

  // API membership is authoritative; only pushes newer than that request override its status.
  const currentPendingMarks = React.useMemo(
    () =>
      pendingMarks.flatMap((propMark) => {
        if (propMark.id != null && deletedMarkIds.has(propMark.id)) return [];
        const storeMark = propMark.id != null ? pathMarksStore.get(propMark.id) : undefined;
        const baseline = propMark.id != null ? storeAtLoad.current.get(propMark.id) : undefined;
        const mark = storeMark && storeMark !== baseline ? storeMark : propMark;

        return mark.syncStatus === PathMarkSyncStatus.Synced ? [] : [mark];
      }),
    [pendingMarks, pathMarksStore, deletedMarkIds],
  );

  // Group marks by path, using store marks for latest status
  const groupedMarks: PathGroup[] = React.useMemo(() => {
    const groups: Map<string, BakabaseAbstractionsModelsDomainPathMark[]> = new Map();

    for (const mark of currentPendingMarks) {
      const path = mark.path || "Unknown";

      if (!groups.has(path)) {
        groups.set(path, []);
      }
      groups.get(path)!.push(mark);
    }

    return Array.from(groups.entries()).map(([path, marks]) => ({
      path,
      marks: marks.sort((a, b) => (a.priority || 0) - (b.priority || 0)),
    }));
  }, [currentPendingMarks]);

  // Sync a single mark using BTask
  const handleSyncMark = useCallback(async (mark: BakabaseAbstractionsModelsDomainPathMark) => {
    if (!mark.id) return;

    try {
      // Call the new API to start syncing specific marks
      await BApi.pathMark.startPathMarkSync([mark.id]);
    } catch (error) {
      console.error("Failed to start sync for mark", mark.id, error);
    }
  }, []);

  const startSync = useCallback(
    (forceResync: boolean) => {
      createPortal(SyncProgressModal, {
        visible: true,
        forceResync,
        onComplete: () => {
          loadPendingMarks();
          onSyncComplete?.();
        },
      });
    },
    [createPortal, loadPendingMarks, onSyncComplete],
  );

  const handleSyncPending = useCallback(() => startSync(false), [startSync]);

  const handleForceResyncAll = useCallback(() => {
    const modal = createPortal(Modal, {
      defaultVisible: true,
      title: t("pathMarkConfig.confirm.forceResyncAllTitle"),
      children: (
        <p className="whitespace-pre-line text-sm">
          {t("pathMarkConfig.confirm.forceResyncAllBody")}
        </p>
      ),
      footer: {
        actions: ["cancel", "ok"],
        okProps: {
          color: "warning",
          children: t("pathMarkConfig.action.forceResyncAll"),
        },
      },
      onOk: () => {
        modal.destroy();
        startSync(true);
      },
    });
  }, [createPortal, startSync, t]);

  // Calculate total pending using store marks for latest status
  const totalPending = React.useMemo(() => {
    return currentPendingMarks.filter((mark) => {
      return (
        mark.syncStatus === PathMarkSyncStatus.Pending ||
        mark.syncStatus === PathMarkSyncStatus.PendingDelete
      );
    }).length;
  }, [currentPendingMarks]);

  return (
    <Modal
      {...(librarySetup && libraryDialog)}
      footer={
        <div className="flex items-center justify-between w-full gap-2">
          <div className="flex items-center gap-2">
            <Button
              color="primary"
              className="bk-rule-save"
              isDisabled={loading || totalPending === 0}
              startContent={<AiOutlineSync />}
              onPress={handleSyncPending}
            >
              {t("pathMarkConfig.action.syncPending")}
              {totalPending > 0 && <span className="ml-1 opacity-70">({totalPending})</span>}
            </Button>
            <Button
              color="warning"
              isDisabled={loading}
              startContent={<AiOutlineSync />}
              variant="flat"
              onPress={handleForceResyncAll}
            >
              {t("pathMarkConfig.action.forceResyncAll")}
            </Button>
          </div>
          <Button color="default" variant="light" onPress={handleClose}>
            {t("common.action.close")}
          </Button>
        </div>
      }
      size="lg"
      title={
        <div className="flex items-center gap-2">
          <span>{t("pathMarkConfig.modal.syncMarksTitle")}</span>
          {totalPending > 0 && (
            <Chip color="warning" size="sm" variant="flat">
              {totalPending}
            </Chip>
          )}
          <HelpCenterButton concept="sync" topic="pathMark" />
        </div>
      }
      visible={isOpen}
      onClose={handleClose}
      onDestroyed={onDestroyed}
    >
      <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Spinner size="lg" />
          </div>
        ) : currentPendingMarks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-default-500">
            <AiOutlineCheck className="text-4xl text-success mb-2" />
            <span>{t("pathMarkConfig.status.allSynced")}</span>
          </div>
        ) : (
          groupedMarks.map((group) => (
            <div key={group.path} className="flex flex-col gap-2">
              {/* Path header */}
              <div className="bk-sync-group flex items-center gap-2 px-2 py-1 bg-default-100 rounded-lg">
                <span className="text-sm font-medium truncate flex-1" title={group.path}>
                  {group.path}
                </span>
                <Chip size="sm" variant="flat">
                  {group.marks.length}
                </Chip>
              </div>

              {/* Marks under this path */}
              <div className="flex flex-col gap-1 pl-4">
                {group.marks.map((mark) => {
                  const pathMarkSyncTask = getSyncTaskForMark(bTasks, mark.type);
                  const isPathMarkSyncTaskRunning = isPathMarkSyncTaskActive(pathMarkSyncTask);
                  const pathMarkSyncProgress = getPathMarkSyncProgress(pathMarkSyncTask);
                  const isMarkSyncing = mark.syncStatus === PathMarkSyncStatus.Syncing;
                  const showOverallProgress = isMarkSyncing && isPathMarkSyncTaskRunning;
                  const isPendingDelete = mark.syncStatus === PathMarkSyncStatus.PendingDelete;

                  return (
                    <div
                      key={mark.id}
                      className={`bk-sync-rule flex items-center gap-2 p-2 rounded-lg border border-default-200 ${
                        isPendingDelete ? "opacity-50 line-through" : ""
                      }`}
                    >
                      {/* Sync status icon */}
                      <Tooltip content={getSyncStatusLabel(mark.syncStatus, t)}>
                        <span className="flex items-center">
                          {getSyncStatusIcon(mark.syncStatus)}
                        </span>
                      </Tooltip>

                      {/* Mark type chip */}
                      <Chip color={getMarkTypeColor(mark.type) as any} size="sm" variant="flat">
                        {getMarkTypeLabel(mark.type, t)}
                      </Chip>

                      {/* Priority */}
                      <span className="text-xs text-default-500">#{mark.priority}</span>

                      {/* Task progress if running */}
                      {showOverallProgress && (
                        <Tooltip
                          content={
                            pathMarkSyncProgress == null
                              ? t("pathMarkConfig.status.syncing")
                              : t("pathMarkConfig.status.overallSyncProgress", {
                                  progress: Math.round(pathMarkSyncProgress),
                                })
                          }
                        >
                          <CircularProgress
                            showValueLabel
                            className="w-8"
                            isIndeterminate={pathMarkSyncProgress == null}
                            size="sm"
                            value={pathMarkSyncProgress}
                          />
                        </Tooltip>
                      )}

                      {/* Error message */}
                      {mark.syncError && (
                        <Tooltip content={mark.syncError}>
                          <span className="text-danger text-xs truncate max-w-[150px]">
                            {mark.syncError}
                          </span>
                        </Tooltip>
                      )}

                      {/* Spacer */}
                      <div className="flex-1" />

                      {/* Sync button */}
                      <Button
                        isIconOnly
                        color="primary"
                        isDisabled={isPendingDelete || isMarkSyncing}
                        isLoading={isMarkSyncing}
                        size="sm"
                        variant="light"
                        onPress={() => handleSyncMark(mark)}
                      >
                        <AiOutlineSync />
                      </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
};

PendingSyncListModal.displayName = "PendingSyncListModal";

export default PendingSyncListModal;
