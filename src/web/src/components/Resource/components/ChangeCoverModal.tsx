"use client";

import type { DestroyableProps } from "@/components/bakaui/types";
import type { PlayableItem, Resource } from "@/core/models/Resource";
import type { ManagementSource } from "@/features/management/api";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuImage, LuTrash2 } from "react-icons/lu";

import { buildPlayableFileTree } from "./PlayControl/playableFileTree";

import ExplorerViewMenu from "@/components/FileExplorer/components/ExplorerViewMenu";
import useExplorerView from "@/components/FileExplorer/useExplorerView";
import { Button, Modal, Popover, Spinner, toast } from "@/components/bakaui";
import { formatFederationError } from "@/core/federationErrors";
import { managedResourceAssetUrl } from "@/features/management/resourceApi";
import BApi from "@/sdk/BApi";
import { CoverSaveMode, DataOrigin } from "@/sdk/constants";

const FileExplorer = lazy(() => import("@/components/FileExplorer/FileExplorer"));
const thumbnailSize = 320;

export interface ChangeCoverModalProps extends DestroyableProps {
  resource: Resource;
  owner?: ManagementSource;
  api?: typeof BApi;
  onCoverChanged?: () => Promise<any> | any;
}

function DeleteFileAction({
  fileName,
  disabled,
  loading,
  onConfirm,
}: {
  fileName: string;
  disabled: boolean;
  loading: boolean;
  onConfirm: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialog, setDialog] = useState<HTMLElement>();

  return (
    <Popover
      disableAnimation
      isOpen={open}
      placement="bottom-end"
      portalContainer={dialog}
      trigger={
        <Button
          ref={triggerRef}
          isIconOnly
          aria-label={`${t("resource.changeCover.deleteFile")} ${fileName}`}
          className="h-6 min-h-6 w-6 min-w-6 bg-background/85 text-danger shadow-sm backdrop-blur-sm hover:bg-danger hover:text-danger-foreground"
          isDisabled={disabled}
          isLoading={loading}
          radius="sm"
          size="sm"
          title={t("resource.changeCover.deleteFile")}
          variant="flat"
          onPress={() => {
            setDialog(triggerRef.current?.closest<HTMLElement>('dialog, [role="dialog"]') ?? undefined);
            setOpen((current) => !current);
          }}
        >
          <LuTrash2 aria-hidden size={13} />
        </Button>
      }
      onOpenChange={setOpen}
    >
      <div className="flex max-w-64 flex-col gap-2 p-2">
        <div className="text-xs font-medium">{t("resource.changeCover.deleteConfirmTitle")}</div>
        <div className="break-all text-xs text-default-500">{fileName}</div>
        <div className="flex justify-end gap-1.5">
          <Button size="sm" variant="light" onPress={() => setOpen(false)}>
            {t("common.action.cancel")}
          </Button>
          <Button
            color="danger"
            isLoading={loading}
            size="sm"
            onPress={async () => {
              await onConfirm();
              setOpen(false);
            }}
          >
            {t("resource.changeCover.deleteConfirmAction")}
          </Button>
        </div>
      </div>
    </Popover>
  );
}

export default function ChangeCoverModal({
  resource,
  owner,
  api = BApi,
  onCoverChanged,
  onDestroyed,
}: ChangeCoverModalProps) {
  const { t } = useTranslation();
  const tRef = useRef(t);
  tRef.current = t;
  const [visible, setVisible] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [paths, setPaths] = useState<string[]>([]);
  const [directory, setDirectory] = useState("");
  const [saving, setSaving] = useState(false);
  const [deletingPath, setDeletingPath] = useState<string>();
  const view = useExplorerView("coverPicker", "grid");
  const deletedAnyRef = useRef(false);
  const savedCoverRef = useRef(false);

  const loadCandidates = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(undefined);
      try {
        const response = await api.resource.getResourceCoverCandidates(resource.id, {
          signal,
          showErrorToast: false,
        });

        if (signal?.aborted) return;
        if (response.code) {
          setError(response.message || tRef.current("resource.changeCover.loadFailed"));
          setPaths([]);
          return;
        }
        setPaths(response.data ?? []);
      } catch (cause) {
        if (signal?.aborted) return;
        setError(formatFederationError(cause, "resource.changeCover.loadFailed", tRef.current));
        setPaths([]);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [api, resource.id],
  );

  useEffect(() => {
    const controller = new AbortController();

    void loadCandidates(controller.signal);

    return () => controller.abort();
  }, [loadCandidates]);

  const items = useMemo<PlayableItem[]>(
    () => paths.map((key) => ({ origin: DataOrigin.FileSystem, key })),
    [paths],
  );

  const tree = useMemo(
    () => buildPlayableFileTree(items, resource.isFile ? undefined : resource.path),
    [items, resource.isFile, resource.path],
  );

  const directoryPage = useMemo(() => {
    const current = tree.listing(directory).childCount ? directory : "";

    return {
      directory: current,
      entries: tree.listing(current).entries,
      loadChildren: async (dir: string) => tree.listing(dir),
      onNavigate: setDirectory,
    };
  }, [directory, tree]);

  const getThumbnailUrl = useCallback(
    (relativePath: string) => {
      const path = tree.thumbnailPaths.get(relativePath);

      if (!path) return;
      if (owner && !owner.isLocal) {
        return managedResourceAssetUrl(owner, resource.id, path, true, thumbnailSize, thumbnailSize);
      }

      return BApi.tool.getThumbnailUrl({ path, w: thumbnailSize, h: thumbnailSize });
    },
    [tree, owner, resource.id],
  );

  const handleClose = useCallback(() => {
    setVisible(false);
    if (deletedAnyRef.current && !savedCoverRef.current) {
      void onCoverChanged?.();
    }
  }, [onCoverChanged]);

  const handleSelectCover = useCallback(
    async (relativePath: string) => {
      if (saving || deletingPath) return;
      const item = tree.itemsByPath.get(relativePath);

      if (!item) return;
      setSaving(true);
      try {
        const response = await api.resource.saveCoverFromFile(resource.id, {
          filePath: item.key,
          saveMode: CoverSaveMode.Replace,
        });

        if (response.code) {
          toast.danger(response.message || t("resource.changeCover.saveFailed"));
          return;
        }
        savedCoverRef.current = true;
        toast.success(t("resource.changeCover.saveSuccess"));
        await onCoverChanged?.();
        setVisible(false);
      } catch (cause) {
        toast.danger(formatFederationError(cause, "resource.changeCover.saveFailed", t));
      } finally {
        setSaving(false);
      }
    },
    [saving, deletingPath, tree, api, resource.id, onCoverChanged, t],
  );

  const handleDeleteFile = useCallback(
    async (filePath: string) => {
      if (saving || deletingPath) return;
      const fileName = filePath.split(/[/\\]/).pop() || filePath;

      setDeletingPath(filePath);
      try {
        const response = await api.resource.deleteResourceFiles(resource.id, {
          filePaths: [filePath],
        });

        if (response.code) {
          toast.danger(response.message || t("resource.changeCover.deleteFailed"));
          return;
        }
        deletedAnyRef.current = true;
        setPaths((current) => current.filter((p) => p !== filePath));
        toast.success(t("resource.changeCover.deleteSuccess", { name: fileName }));
      } catch (cause) {
        toast.danger(formatFederationError(cause, "resource.changeCover.deleteFailed", t));
      } finally {
        setDeletingPath(undefined);
      }
    },
    [saving, deletingPath, api, resource.id, t],
  );

  const renderFileOverlay = useCallback(
    (relativePath: string) => {
      if (resource.isFile) return null;
      const item = tree.itemsByPath.get(relativePath);

      if (!item) return null;
      const fileName = item.displayName || item.key.split(/[/\\]/).pop() || item.key;

      return (
        <DeleteFileAction
          disabled={saving || (!!deletingPath && deletingPath !== item.key)}
          fileName={fileName}
          loading={deletingPath === item.key}
          onConfirm={() => handleDeleteFile(item.key)}
        />
      );
    },
    [resource.isFile, tree, saving, deletingPath, handleDeleteFile],
  );

  return (
    <Modal
      classNames={{
        base: "max-w-[min(92vw,68rem)]",
        header: "pb-2",
        body: "pt-0 pb-4 gap-0",
      }}
      footer={false}
      size="5xl"
      title={
        <div className="flex items-center justify-between gap-2 pr-8">
          <span className="truncate">{t("resource.changeCover.title")}</span>
          <ExplorerViewMenu
            view={view.view}
            onChange={(next) => view.update({ view: next })}
          />
        </div>
      }
      visible={visible}
      onClose={handleClose}
      onDestroyed={onDestroyed}
    >
      {loading ? (
        <div className="flex items-center justify-center py-12" role="status">
          <Spinner size="sm" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center" role="alert">
          <p className="text-sm text-danger">{error}</p>
          <Button size="sm" variant="flat" onPress={() => void loadCandidates()}>
            {t("common.action.retry", t("management.retry"))}
          </Button>
        </div>
      ) : paths.length === 0 ? (
        <p className="py-10 text-center text-sm text-default-500">
          {t("resource.changeCover.empty")}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-default-500">{t("resource.changeCover.hint")}</p>
          <Suspense fallback={<Spinner size="sm" />}>
            <FileExplorer
              hideViewMenu
              defaultView="grid"
              directoryPage={directoryPage}
              fileActionIcon={<LuImage aria-hidden />}
              getThumbnailUrl={getThumbnailUrl}
              maxContentHeight={540}
              renderFileOverlay={resource.isFile ? undefined : renderFileOverlay}
              view={view.view}
              viewContext="coverPicker"
              onActivateFile={(path) => {
                void handleSelectCover(path);
              }}
              onViewChange={(next) => view.update({ view: next })}
            />
          </Suspense>
        </div>
      )}
    </Modal>
  );
}
