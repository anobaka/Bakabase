"use client";

import type { DLsiteWork } from "./types";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button as LegacyButton,
  Spinner,
  CircularProgress,
  Pagination,
  Select,
  SelectItem,
  Modal,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
} from "@heroui/react";
import {
  AiOutlineSearch,
  AiOutlineSetting,
  AiOutlineSync,
  AiOutlineStop,
  AiOutlineReload,
  AiOutlineFolderOpen,
  AiOutlineScan,
} from "react-icons/ai";

import { purchases } from "../api";

import {
  SYNC_TASK_ID,
  DOWNLOAD_TASK_ID_PREFIX,
  EXTRACT_TASK_ID_PREFIX,
  SCAN_TASK_ID,
} from "./types";
import { DLsiteTable } from "./components/DLsiteTable";

import { openExternalUrl } from "@/utils/openExternalUrl";
import { pluginForSlot, sourcePage } from "@/components/PluginHost/contributions";
import { ProviderSlotKind } from "@/stores/plugins";
import { menuPopover } from "@/components/bakaui/menuSlots";
import BApi from "@/sdk/BApi";
import { toast } from "@/components/bakaui";
import { Button, Checkbox, Chip, Input, NavigationIcon, Switch } from "@/components/bakaui-next";
import Tooltip from "@/components/bakaui/components/Tooltip";
import { useDLsiteOptionsStore } from "@/stores/options";
import { DLsiteConfig } from "@/components/ThirdPartyConfig";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus, ThirdPartyId } from "@/sdk/constants";
import useEffectiveDownloadPath from "@/components/ThirdPartyConfig/base/useEffectiveDownloadPath";

const PAGE_SIZE_OPTIONS = [20, 50];

export default function DLsiteWorksPage() {
  const { t } = useTranslation();
  const [works, setWorks] = useState<DLsiteWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const { createPortal } = useBakabaseContext();
  const [showHidden, setShowHidden] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const dlsiteOptions = useDLsiteOptionsStore((s) => s.data);
  const patchOptions = useDLsiteOptionsStore((s) => s.patch);
  const showCover = dlsiteOptions?.showCover ?? false;
  const dlsiteOptionsInitialized = useDLsiteOptionsStore((s) => s.initialized);
  const syncTask = useBTasksStore((s) => s.tasks.find((t) => t.id === SYNC_TASK_ID));
  const scanTask = useBTasksStore((s) => s.tasks.find((t) => t.id === SCAN_TASK_ID));
  const allTasks = useBTasksStore((s) => s.tasks);
  const prevWorkTasksRef = useRef(new Map(allTasks.map((task) => [task.id, task])));
  const isSyncing = syncTask?.status === BTaskStatus.Running;
  const isScanning = scanTask?.status === BTaskStatus.Running;
  const prevSyncStatusRef = useRef(syncTask?.status);
  const prevScanStatusRef = useRef(scanTask?.status);

  const isConfigured = !dlsiteOptionsInitialized || (dlsiteOptions?.accounts?.length ?? 0) > 0;
  const downloadDir = useEffectiveDownloadPath(ThirdPartyId.DLsite, dlsiteOptions?.defaultPath);
  const hasDownloadDir = !dlsiteOptionsInitialized || !!downloadDir;
  const scanFolders = dlsiteOptions?.scanFolders || [];
  const hasScanFolders = scanFolders.length > 0;

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const loadWorks = useCallback(async (pageNum: number, ps: number, kw: string, sh: boolean) => {
    setLoading(true);
    try {
      const rsp = await purchases.list({
        keyword: kw || undefined,
        showHidden: sh,
        pageIndex: pageNum,
        pageSize: ps,
      });

      if (!rsp.code) {
        setWorks(rsp.data || []);
        setTotalCount(rsp.totalCount ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadWorks(page, pageSize, searchKeyword, showHidden);
  }, [page, pageSize, searchKeyword, showHidden]);

  useEffect(() => {
    if (
      prevSyncStatusRef.current === BTaskStatus.Running &&
      syncTask?.status === BTaskStatus.Completed
    ) {
      loadWorks(page, pageSize, searchKeyword, showHidden);
    }
    prevSyncStatusRef.current = syncTask?.status;
  }, [syncTask?.status]);

  useEffect(() => {
    if (
      prevScanStatusRef.current === BTaskStatus.Running &&
      scanTask?.status === BTaskStatus.Completed
    ) {
      loadWorks(page, pageSize, searchKeyword, showHidden);
    }
    prevScanStatusRef.current = scanTask?.status;
  }, [scanTask?.status]);

  useEffect(() => {
    const workTasks = allTasks.filter(
      (task) =>
        task.id.startsWith(DOWNLOAD_TASK_ID_PREFIX) || task.id.startsWith(EXTRACT_TASK_ID_PREFIX),
    );
    const justCompleted = workTasks.some((task) => {
      const previousTask = prevWorkTasksRef.current.get(task.id);

      // A retained completion is not a new event. Timestamps also identify fast reruns
      // whose Running update was coalesced before reaching the client.
      return (
        task.status === BTaskStatus.Completed &&
        (previousTask?.status !== BTaskStatus.Completed ||
          previousTask.createdAt !== task.createdAt ||
          previousTask.startedAt !== task.startedAt)
      );
    });

    prevWorkTasksRef.current = new Map(workTasks.map((task) => [task.id, task]));

    if (justCompleted) {
      loadWorks(page, pageSize, searchKeyword, showHidden);
    }
  }, [allTasks, loadWorks, page, pageSize, searchKeyword, showHidden]);

  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [refetchMetadata, setRefetchMetadata] = useState(false);

  const handleSync = async () => {
    setShowSyncConfirm(true);
  };

  const handleSyncConfirmed = async () => {
    setShowSyncConfirm(false);
    await purchases.sync({ refetchMetadata });
    setRefetchMetadata(false);
  };

  const handleStopSync = async () => {
    await BApi.backgroundTask.stopBackgroundTask(SYNC_TASK_ID);
  };

  const handleScanFolders = async () => {
    if (!hasScanFolders) {
      createPortal(DLsiteConfig, {});

      return;
    }
    const rsp = await purchases.scanFolders();

    if (!rsp.code) {
      toast.success(t("resourceSource.dlsite.action.scanning"));
    }
  };

  const handleSearch = () => {
    setPage(1);
    setSearchKeyword(keyword);
  };

  const handleOpenDLsitePage = (workId: string) => {
    const url = sourcePage(pluginForSlot(ProviderSlotKind.ThirdParty, ThirdPartyId.DLsite), workId);

    if (url) openExternalUrl(url);
  };

  const handleOpenLocal = async (localPath: string) => {
    await BApi.tool.openFileOrDirectory({ path: localPath, openInDirectory: false });
  };

  const handleOpenDownloadDir = async () => {
    if (downloadDir) {
      await BApi.tool.openFileOrDirectory({ path: downloadDir, openInDirectory: false });
    }
  };

  const handleLaunch = async (workId: string) => {
    const rsp = await purchases.launch(workId);

    if (rsp.code) {
      toast.danger(rsp.message!);
    }
  };

  const handleWorkUpdate = useCallback((workId: string, patch: Partial<DLsiteWork>) => {
    setWorks((prev) => prev.map((w) => (w.workId === workId ? { ...w, ...patch } : w)));
  }, []);

  const handleSetWorksLocalPath = useCallback((workId: string, localPath: string) => {
    setWorks((prev) => prev.map((w) => (w.workId === workId ? { ...w, localPath } : w)));
  }, []);

  const handleReExtract = async (workId: string) => {
    const rsp = await purchases.extract(workId);

    if (!rsp.code) {
      toast.success(t("resourceSource.dlsite.action.reExtract"));
    }
  };

  const handleDeleteLocal = (workId: string) => {
    createPortal(ConfirmModal, {
      title: t<string>("common.action.delete"),
      message: t<string>("resourceSource.dlsite.action.deleteLocalConfirm"),
      destructive: true,
      onConfirm: async () => {
        const rsp = await purchases.removeFiles(workId);

        if (!rsp.code) {
          setWorks((prev) =>
            prev.map((w) =>
              w.workId === workId ? { ...w, isDownloaded: false, localPath: undefined } : w,
            ),
          );
          toast.success(t<string>("common.state.saved"));
        } else if (rsp.message) {
          toast.danger(rsp.message);
        }
      },
    });
  };

  const handleToggleHidden = async (workId: string, isHidden: boolean) => {
    const rsp = await purchases.setHidden(workId, isHidden);

    if (!rsp.code) {
      setWorks((prev) => prev.map((w) => (w.workId === workId ? { ...w, isHidden } : w)));
    }
  };

  const handleToggleUseLocaleEmulator = async (workId: string, useLocaleEmulator: boolean) => {
    const rsp = await purchases.setLocaleEmulator(workId, useLocaleEmulator);

    if (!rsp.code) {
      setWorks((prev) => prev.map((w) => (w.workId === workId ? { ...w, useLocaleEmulator } : w)));
    }
  };

  return (
    <div className="bk-page flex w-full min-w-0 flex-col gap-4">
      <header className="bk-page-header">
        <div className="bk-page-identity">
          <h1 className="bk-page-heading">
            <NavigationIcon name="world" />
            {t("resourceSource.dlsite.title")}
          </h1>
          <p className="bk-page-description">{t("resourceSource.dlsite.description")}</p>
        </div>
        <div className="bk-page-toolbar min-w-0 max-w-full">
          {isSyncing ? (
            <div className="flex flex-wrap items-center gap-2">
              <CircularProgress
                showValueLabel
                color="primary"
                size="sm"
                value={syncTask?.percentage ?? 0}
              />
              <LegacyButton
                color="danger"
                size="sm"
                startContent={<AiOutlineStop className="text-lg" />}
                variant="flat"
                onPress={handleStopSync}
              >
                {t("resourceSource.action.stopSync")}
              </LegacyButton>
            </div>
          ) : (
            <Tooltip content={!isConfigured ? t("resourceSource.notConfigured.title") : undefined}>
              <span>
                <Button
                  isDisabled={!isConfigured}
                  size="sm"
                  startContent={<AiOutlineSync className="text-lg" />}
                  onPress={handleSync}
                >
                  {t("resourceSource.action.sync")}
                </Button>
              </span>
            </Tooltip>
          )}
          {isScanning ? (
            <div className="flex flex-wrap items-center gap-2">
              <CircularProgress
                showValueLabel
                color="secondary"
                size="sm"
                value={scanTask?.percentage ?? 0}
              />
              <span className="text-xs text-default-400">
                {t("resourceSource.dlsite.action.scanning")}
              </span>
            </div>
          ) : (
            <Button
              size="sm"
              startContent={<AiOutlineScan className="text-lg" />}
              onPress={handleScanFolders}
            >
              {t("resourceSource.dlsite.action.scanFolder")}
            </Button>
          )}
          <Button
            isDisabled={!hasDownloadDir}
            size="sm"
            startContent={<AiOutlineFolderOpen className="text-lg" />}
            onPress={handleOpenDownloadDir}
          >
            {t("resourceSource.dlsite.action.openDownloadDir")}
          </Button>
          <Button
            size="sm"
            startContent={<AiOutlineReload className="text-lg" />}
            onPress={() => loadWorks(page, pageSize, searchKeyword, showHidden)}
          >
            {t("resourceSource.action.refresh")}
          </Button>
          <Button
            size="sm"
            startContent={<AiOutlineSetting className="text-lg" />}
            onPress={() => createPortal(DLsiteConfig, {})}
          >
            {t("resourceSource.action.configure")}
          </Button>
        </div>
      </header>

      {!isConfigured && works.length === 0 && !loading && (
        <div className="bk-page-surface flex min-h-72 flex-col items-center justify-center gap-4 p-5 text-center">
          <p className="text-lg font-medium">{t("resourceSource.notConfigured.title")}</p>
          <p>{t("resourceSource.notConfigured.description", { platform: "DLsite" })}</p>
          <Button intent="primary" size="sm" onPress={() => createPortal(DLsiteConfig, {})}>
            {t("resourceSource.notConfigured.goToConfigure")}
          </Button>
        </div>
      )}

      {(isConfigured || works.length > 0 || loading) && (
        <>
          <div className="bk-page-header min-w-0">
            <div className="bk-page-toolbar min-w-0 max-w-full">
              <Input
                aria-label={t("resourceSource.filter.keyword")}
                className="min-w-0 max-w-sm flex-1 basis-48"
                placeholder={t("resourceSource.filter.keyword")}
                startContent={<AiOutlineSearch />}
                value={keyword}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                onValueChange={setKeyword}
              />
              <Chip>{t("resourceSource.pagination.total", { total: totalCount })}</Chip>
            </div>
            <div className="bk-page-toolbar min-w-0 max-w-full">
              <Switch isSelected={showCover} onValueChange={(v) => patchOptions({ showCover: v })}>
                <span className="text-sm text-default-500">
                  {t("resourceSource.action.showCover")}
                </span>
              </Switch>
              <Switch
                isSelected={showHidden}
                onValueChange={(v) => {
                  setShowHidden(v);
                  setPage(1);
                }}
              >
                <span className="text-sm text-default-500">
                  {t("resourceSource.dlsite.action.showHidden")}
                </span>
              </Switch>
              <div className="flex items-center gap-2">
                <span className="text-sm text-default-500">
                  {t("resourceSource.pagination.pageSize")}
                </span>
                <Select
                  aria-label={t("resourceSource.pagination.pageSize")}
                  className="w-20"
                  popoverProps={menuPopover()}
                  selectedKeys={[String(pageSize)]}
                  size="sm"
                  onSelectionChange={(keys) => {
                    const val = Number(Array.from(keys)[0]);

                    if (val) {
                      setPageSize(val);
                      setPage(1);
                    }
                  }}
                >
                  {PAGE_SIZE_OPTIONS.map((s) => (
                    <SelectItem key={String(s)}>{String(s)}</SelectItem>
                  ))}
                </Select>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex justify-center py-12">
              <Spinner size="lg" />
            </div>
          ) : (
            <DLsiteTable
              hasDownloadDir={hasDownloadDir}
              showCover={showCover}
              works={works}
              onDeleteLocal={handleDeleteLocal}
              onLaunch={handleLaunch}
              onOpenLocal={handleOpenLocal}
              onOpenPage={handleOpenDLsitePage}
              onReExtract={handleReExtract}
              onSetWorksLocalPath={handleSetWorksLocalPath}
              onToggleHidden={handleToggleHidden}
              onToggleUseLocaleEmulator={handleToggleUseLocaleEmulator}
              onWorkUpdate={handleWorkUpdate}
            />
          )}

          {totalPages > 1 && (
            <div className="flex max-w-full justify-start overflow-x-auto py-1 sm:justify-center">
              <Pagination page={page} total={totalPages} onChange={setPage} />
            </div>
          )}
        </>
      )}
      <Modal
        className="bk-root bk-workspace bk-dialog"
        data-bk-density="standard"
        data-bk-theme="app"
        isOpen={showSyncConfirm}
        onClose={() => setShowSyncConfirm(false)}
      >
        <ModalContent>
          <ModalHeader>{t("resourceSource.confirm.sync.title")}</ModalHeader>
          <ModalBody>
            <p>{t("resourceSource.confirm.sync.description")}</p>
            <div>
              <Checkbox isSelected={refetchMetadata} onValueChange={setRefetchMetadata}>
                {t("resourceSource.confirm.sync.refetchMetadata")}
              </Checkbox>
              <p className="text-xs text-default-400 ml-7 mt-1">
                {t("resourceSource.confirm.sync.refetchMetadata.description")}
              </p>
            </div>
          </ModalBody>
          <ModalFooter>
            <Button intent="ghost" onPress={() => setShowSyncConfirm(false)}>
              {t("common.action.cancel")}
            </Button>
            <Button intent="primary" onPress={handleSyncConfirmed}>
              {t("resourceSource.action.sync")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
