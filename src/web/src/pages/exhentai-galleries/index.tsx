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

import ExHentaiTable from "./components/ExHentaiTable";

import { menuPopover } from "@/components/bakaui/menuSlots";
import BApi from "@/sdk/BApi";
import { toast } from "@/components/bakaui";
import { Button, Checkbox, Chip, Input, NavigationIcon, Switch } from "@/components/bakaui-next";
import { useExHentaiOptionsStore } from "@/stores/options";
import { ExHentaiConfig } from "@/components/ThirdPartyConfig";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus } from "@/sdk/constants";

export interface ExHentaiGallery {
  id: number;
  galleryId: number;
  galleryToken: string;
  title?: string;
  titleJpn?: string;
  category?: string;
  coverUrl?: string;
  metadataJson?: string;
  metadataFetchedAt?: string;
  isDownloaded: boolean;
  localPath?: string;
  resourceId?: number;
  account?: string;
  createdAt: string;
  updatedAt: string;
}

const SYNC_TASK_ID = "SyncExHentai";
const PAGE_SIZE_OPTIONS = [20, 50];

export default function ExHentaiGalleriesPage() {
  const { t } = useTranslation();
  const [galleries, setGalleries] = useState<ExHentaiGallery[]>([]);
  const [loading, setLoading] = useState(true);
  const [keyword, setKeyword] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const { createPortal } = useBakabaseContext();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalCount, setTotalCount] = useState(0);
  const exhentaiOptions = useExHentaiOptionsStore((s) => s.data);
  const patchOptions = useExHentaiOptionsStore((s) => s.patch);
  const showCover = exhentaiOptions?.showCover ?? false;
  const syncTask = useBTasksStore((s) => s.tasks.find((t) => t.id === SYNC_TASK_ID));
  const isSyncing = syncTask?.status === BTaskStatus.Running;
  const prevSyncStatusRef = useRef(syncTask?.status);

  const isConfigured = (exhentaiOptions?.accounts?.length ?? 0) > 0;

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const loadGalleries = useCallback(async (pageNum: number, ps: number, kw: string) => {
    setLoading(true);
    try {
      const rsp = await BApi.exhentaiGallery.getAllExHentaiGalleries({
        keyword: kw || undefined,
        pageIndex: pageNum,
        pageSize: ps,
      });

      if (!rsp.code) {
        setGalleries(rsp.data || []);
        setTotalCount(rsp.totalCount ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGalleries(page, pageSize, searchKeyword);
  }, [page, pageSize, searchKeyword]);

  useEffect(() => {
    if (
      prevSyncStatusRef.current === BTaskStatus.Running &&
      syncTask?.status === BTaskStatus.Completed
    ) {
      loadGalleries(page, pageSize, searchKeyword);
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
    await BApi.exhentaiGallery.syncExHentaiGalleries({ refetchMetadata });
    setRefetchMetadata(false);
  };

  const handleStopSync = async () => {
    await BApi.backgroundTask.stopBackgroundTask(SYNC_TASK_ID);
  };

  const handleSearch = () => {
    setPage(1);
    setSearchKeyword(keyword);
  };

  const handleOpenLocal = async (localPath: string) => {
    await BApi.tool.openFileOrDirectory({ path: localPath, openInDirectory: false });
  };

  const handleDeleteLocal = (galleryId: number, galleryToken: string) => {
    createPortal(ConfirmModal, {
      title: t<string>("common.action.delete"),
      message: t<string>("resourceSource.exhentai.action.deleteLocalConfirm"),
      destructive: true,
      onConfirm: async () => {
        const rsp = await BApi.exhentaiGallery.deleteExHentaiGalleryLocalFiles(
          galleryId,
          galleryToken,
        );

        if (!rsp.code) {
          setGalleries((prev) =>
            prev.map((g) =>
              g.galleryId === galleryId && g.galleryToken === galleryToken
                ? { ...g, isDownloaded: false, localPath: undefined }
                : g,
            ),
          );
          toast.success(t<string>("common.state.saved"));
        } else if (rsp.message) {
          toast.danger(rsp.message);
        }
      },
    });
  };

  const handleDelete = async (id: number) => {
    const rsp = await BApi.exhentaiGallery.deleteExHentaiGallery(id);

    if (!rsp.code) {
      toast.success(t("common.state.saved"));
      loadGalleries(page, pageSize, searchKeyword);
    }
  };

  const categoryColorMap: Record<
    string,
    "primary" | "secondary" | "success" | "warning" | "danger" | "default"
  > = {
    Doujinshi: "primary",
    Manga: "secondary",
    "Artist CG": "success",
    "Game CG": "warning",
    "Non-H": "default",
    Cosplay: "danger",
  };

  return (
    <div className="bk-page flex max-w-[1600px] flex-col gap-4">
      <header className="bk-page-header">
        <div className="bk-page-identity">
          <h1 className="bk-page-heading">
            <NavigationIcon name="world" />
            {t("resourceSource.exhentai.title")}
          </h1>
          <p className="bk-page-description">{t("resourceSource.exhentai.description")}</p>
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
            onPress={() => loadGalleries(page, pageSize, searchKeyword)}
          >
            {t("resourceSource.action.refresh")}
          </Button>
          <Button
            size="sm"
            startContent={<AiOutlineSetting className="text-lg" />}
            onPress={() => createPortal(ExHentaiConfig, {})}
          >
            {t("resourceSource.action.configure")}
          </Button>
        </div>
      </header>

      {!isConfigured && galleries.length === 0 && !loading && (
        <div className="bk-page-surface flex min-h-72 flex-col items-center justify-center gap-4 p-5 text-center">
          <p className="text-lg font-medium">{t("resourceSource.notConfigured.title")}</p>
          <p>{t("resourceSource.notConfigured.description", { platform: "ExHentai" })}</p>
          <Button intent="primary" size="sm" onPress={() => createPortal(ExHentaiConfig, {})}>
            {t("resourceSource.notConfigured.goToConfigure")}
          </Button>
        </div>
      )}

      {(isConfigured || galleries.length > 0 || loading) && (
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
            <ExHentaiTable
              categoryColorMap={categoryColorMap}
              galleries={galleries}
              showCover={showCover}
              onDelete={handleDelete}
              onDeleteLocal={handleDeleteLocal}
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
