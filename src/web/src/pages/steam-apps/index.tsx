"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button as LegacyButton,
  Spinner,
  Progress,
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
} from "react-icons/ai";

import SteamTable from "./components/SteamTable";

import { menuPopover } from "@/components/bakaui/menuSlots";
import { Button, Checkbox, Chip, Input, NavigationIcon, Switch } from "@/components/bakaui-next";
import BApi from "@/sdk/BApi";
import { useSteamOptionsStore } from "@/stores/options";
import { SteamConfig } from "@/components/ThirdPartyConfig";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useBTasksStore } from "@/stores/bTasks";
import { useIsPureClient } from "@/stores/remoteAccess";
import { BTaskStatus } from "@/sdk/constants";

export interface SteamApp {
  id: number;
  appId: number;
  name?: string;
  playtimeForever: number;
  rtimeLastPlayed: number;
  imgIconUrl?: string;
  hasCommunitVisibleStats: boolean;
  metadataJson?: string;
  metadataFetchedAt?: string;
  isInstalled: boolean;
  installPath?: string;
  resourceId?: number;
  account?: string;
  createdAt: string;
  updatedAt: string;
}

const SYNC_TASK_ID = "SyncSteam";
const PAGE_SIZE_OPTIONS = [20, 50];

export default function SteamAppsPage() {
  const isPureClient = useIsPureClient();
  const { t } = useTranslation();
  const [apps, setApps] = useState<SteamApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const { createPortal } = useBakabaseContext();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const steamOptions = useSteamOptionsStore((s) => s.data);
  const patchOptions = useSteamOptionsStore((s) => s.patch);
  const showCover = steamOptions?.showCover ?? false;
  const syncTask = useBTasksStore((s) => s.tasks.find((t) => t.id === SYNC_TASK_ID));
  const isSyncing = syncTask?.status === BTaskStatus.Running;
  const prevSyncStatusRef = useRef(syncTask?.status);

  const isConfigured = (steamOptions?.accounts?.length ?? 0) > 0;

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const loadApps = useCallback(async (pageNum: number, ps: number, kw: string) => {
    setLoading(true);
    try {
      const rsp = await BApi.steamApp.getAllSteamApps({
        keyword: kw || undefined,
        pageIndex: pageNum,
        pageSize: ps,
      });

      if (!rsp.code) {
        setApps(rsp.data || []);
        setTotalCount(rsp.totalCount ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApps(page, pageSize, searchKeyword);
  }, [page, pageSize, searchKeyword]);

  useEffect(() => {
    if (
      prevSyncStatusRef.current === BTaskStatus.Running &&
      syncTask?.status === BTaskStatus.Completed
    ) {
      loadApps(page, pageSize, searchKeyword);
    }
    prevSyncStatusRef.current = syncTask?.status;
  }, [syncTask?.status]);

  const [showSyncConfirm, setShowSyncConfirm] = useState(false);
  const [refetchMetadata, setRefetchMetadata] = useState(false);

  const handleSync = async () => {
    setShowSyncConfirm(true);
  };

  const handleSyncConfirmed = async () => {
    setShowSyncConfirm(false);
    await BApi.steamApp.syncSteamApps({ refetchMetadata });
    setRefetchMetadata(false);
  };

  const handleStopSync = async () => {
    await BApi.backgroundTask.stopBackgroundTask(SYNC_TASK_ID);
  };

  const handleSearch = () => {
    setPage(1);
    setSearchKeyword(keyword);
  };

  const handleOpenLocal = async (installPath: string) => {
    await BApi.tool.openFileOrDirectory({ path: installPath, openInDirectory: false });
  };

  const handleLaunch = (appId: number) => {
    window.open(`steam://rungameid/${appId}`);
  };

  const formatPlaytime = (minutes: number) => {
    const hours = Math.round((minutes / 60) * 10) / 10;

    return t("resourceSource.steam.playtimeHours", { hours });
  };

  const formatDate = (unixTs: number) => {
    if (!unixTs) return "-";

    return new Date(unixTs * 1000).toLocaleDateString();
  };

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <header className="bk-page-header">
        <div className="bk-page-identity">
          <h1 className="bk-page-heading">
            <NavigationIcon name="world" />
            {t("resourceSource.steam.title")}
          </h1>
          {/* Whose Steam. The scan reads the Steam installed beside the library, so
              from a client it is not the games on this computer — a distinction worth
              one word before somebody wonders why their own library is missing. */}
          <p className="bk-page-description">
            {t(
              isPureClient
                ? "resourceSource.steam.description.server"
                : "resourceSource.steam.description",
            )}
          </p>
        </div>
        <div className="bk-page-toolbar min-w-0 max-w-full">
          {isSyncing ? (
            <div className="flex flex-wrap items-center gap-2">
              <Progress
                className="w-28"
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
            <Button
              isDisabled={!isConfigured}
              size="sm"
              startContent={<AiOutlineSync className="text-lg" />}
              onPress={handleSync}
            >
              {t("resourceSource.action.sync")}
            </Button>
          )}
          <Button
            size="sm"
            startContent={<AiOutlineReload className="text-lg" />}
            onPress={() => loadApps(page, pageSize, searchKeyword)}
          >
            {t("resourceSource.action.refresh")}
          </Button>
          <Button
            size="sm"
            startContent={<AiOutlineSetting className="text-lg" />}
            onPress={() => createPortal(SteamConfig, {})}
          >
            {t("resourceSource.action.configure")}
          </Button>
        </div>
      </header>

      {!isConfigured && apps.length === 0 && !loading && (
        <div className="bk-page-surface flex min-h-72 flex-col items-center justify-center gap-4 p-5 text-center">
          <p className="text-lg font-medium">{t("resourceSource.notConfigured.title")}</p>
          <p>{t("resourceSource.notConfigured.description", { platform: "Steam" })}</p>
          <Button intent="primary" size="sm" onPress={() => createPortal(SteamConfig, {})}>
            {t("resourceSource.notConfigured.goToConfigure")}
          </Button>
        </div>
      )}

      {(isConfigured || apps.length > 0 || loading) && (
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
              <div className="flex items-center gap-2">
                <span className="text-sm text-default-500">
                  {t("resourceSource.pagination.pageSize")}
                </span>
                <Select
                  popoverProps={menuPopover()}
                  aria-label={t("resourceSource.pagination.pageSize")}
                  className="w-20"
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
            <SteamTable
              apps={apps}
              formatDate={formatDate}
              formatPlaytime={formatPlaytime}
              showCover={showCover}
              onLaunch={handleLaunch}
              onOpenLocal={handleOpenLocal}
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
