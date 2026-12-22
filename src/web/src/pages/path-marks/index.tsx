"use client";

import type { ReactNode } from "react";
import type { PathMarkType } from "@/sdk/constants";
import type { ChildPathInfo } from "./components/DeleteMarksConfirmationModal";
import type { ExplorerEntry } from "@/components/FileExplorer";
import type { PendingSyncButtonRef } from "@/pages/path-mark-config/components/PendingSyncButton";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AiOutlineWarning, AiOutlineControl, AiOutlineFolder } from "react-icons/ai";

import { useMarkCatalog } from "./useMarkCatalog";
import { isCatalogDescendant } from "./catalog";
import RemotePathMarks from "./components/RemotePathMarks";
import CatalogPathActions from "./components/CatalogPathActions";
import PathConfigModal from "./components/PathConfigModal";
import DeleteMarksConfirmationModal from "./components/DeleteMarksConfirmationModal";

import { FileExplorer } from "@/components/FileExplorer";
import "@/components/FileExplorer/LibraryExplorer.scss";
import usePathMarks from "@/pages/path-mark-config/hooks/usePathMarks";
import PathCheckWarnings from "@/pages/path-mark-config/components/PathCheckWarnings";
import PathMarkSettingsButton from "@/pages/path-mark-config/components/PathMarkSettingsButton";
import PendingSyncButton from "@/pages/path-mark-config/components/PendingSyncButton";
import { usePathMarkExplorer } from "@/pages/path-mark-config/hooks/usePathMarkExplorer";
import { HelpCenterButton } from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { toast, Spinner } from "@/components/bakaui";
import { Button, PageHeader, SegmentedControl, Switch } from "@/components/bakaui-next";
import { sourceKey, type ManagementSource } from "@/features/management/api";
import DeviceDot from "@/features/management/DeviceDot";
import { useManagementSources } from "@/features/management/useManagementSources";
import BetaChip from "@/components/Chips/BetaChip";
import BApi from "@/sdk/BApi";

const PathMarksPage = () => {
  const { t } = useTranslation();
  const { sources, error, refresh } = useManagementSources();
  const [selection, select] = useState<ManagementSource>();
  const [revision, reload] = useState(0);
  const remote = sources.filter((source) => !source.isLocal);
  const owner =
    selection &&
    remote.find(
      (source) =>
        source.serverId === selection.serverId &&
        (!selection.libraryEpoch ||
          !source.libraryEpoch ||
          source.libraryEpoch === selection.libraryEpoch),
    );
  const local = !selection;
  const selectedKey = owner ? sourceKey(owner) : selection ? sourceKey(selection) : "local";

  // A newly paired offline device may not have reported its epoch yet. Bind the first
  // confirmed one. A replacement library needs a fresh, explicit selection.
  useEffect(() => {
    if (owner?.libraryEpoch && !selection?.libraryEpoch) select(owner);
  }, [owner, selection]);

  const devices = (remote.length > 0 || !local) && (
    <SegmentedControl
      label={t("management.deviceFilter")}
      options={[
        { value: "local", label: t("federation.thisDevice") },
        ...remote.map((source) => ({
          value: sourceKey(source),
          label: (
            <>
              <DeviceDot isSource name={source.name} serverId={source.serverId} />
              <span className="max-w-48 truncate" title={source.name || source.serverId}>
                {source.name || source.serverId.slice(0, 8)}
              </span>
              {(!source.available || source.metadata?.denied) && (
                <span className="text-warning">{t("management.offline")}</span>
              )}
            </>
          ),
        })),
      ]}
      value={selectedKey}
      onValueChange={(key) => {
        if (key === "local") select(undefined);
        else {
          const next = remote.find((source) => sourceKey(source) === key);

          if (next) select(next);
        }
      }}
    />
  );
  const retry = () => {
    refresh();
    reload((previous) => previous + 1);
  };
  const header = (actions: ReactNode) => (
    <>
      <PageHeader
        actions={actions}
        icon="media"
        title={t("pathMarks.title")}
        titleEnd={
          <>
            <BetaChip />
            <HelpCenterButton topic="pathMark" />
            {devices}
          </>
        }
      />
      {error && (
        <div className="bk-page-toolbar text-sm text-danger" role="alert">
          {t("pathMarks.remote.deviceError")}
          <Button size="sm" onPress={retry}>
            {t("common.action.retry")}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <div className="path-marks-page bk-library-setup flex h-full min-h-[460px] flex-col">
      <div className="bk-page flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {local ? (
          <LocalPathMarks header={header} />
        ) : (
          <>
            {header(
              <Button size="sm" onPress={retry}>
                {t("common.action.refresh")}
              </Button>,
            )}
            {!error && (
              <RemotePathMarks
                key={JSON.stringify([selectedKey, revision])}
                owner={owner}
                onRetry={retry}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
};

// The live local store, filesystem checks and mutation controls never receive remote marks.
const LocalPathMarks = ({ header }: { header: (actions: ReactNode) => ReactNode }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();

  const [showOnlyInvalid, setShowOnlyInvalid] = useState(false);

  const {
    allMarks,
    loading,
    checkingPaths,
    loadAllMarks,
    getGroupedMarks,
    pathErrorsMap,
    retryPathChecks,
  } = usePathMarks();
  const pendingSyncButtonRef = useRef<PendingSyncButtonRef>(null);

  const allGroups = useMemo(() => getGroupedMarks(), [getGroupedMarks]);
  const invalidGroups = useMemo(
    () => allGroups.filter((group) => group.exists === false),
    [allGroups],
  );
  const invalidPathsCount = invalidGroups.length;
  const groups = showOnlyInvalid && invalidPathsCount > 0 ? invalidGroups : allGroups;

  const groupsByPath = useMemo(
    () => new Map(allGroups.map((group) => [group.path, group])),
    [allGroups],
  );
  const catalog = useMarkCatalog(groups);
  const onChanged = useCallback(() => {
    pendingSyncButtonRef.current?.refresh();

    return loadAllMarks();
  }, [loadAllMarks]);

  const handleConfigureSubPathMarks = useCallback(
    (path: string) => createPortal(PathConfigModal, { path, onMarksChanged: onChanged }),
    [createPortal, onChanged],
  );

  // Handle delete all marks on a path
  const handleDeletePathMarks = useCallback(
    (path: string) => {
      // Find marks for this path
      const group = groupsByPath.get(path);
      const marks = group?.marks || [];

      if (marks.length === 0) {
        toast.warning(t("pathMarks.warning.noMarksToDelete"));

        return;
      }

      // Find child paths with marks
      const childPaths: ChildPathInfo[] = allGroups
        .filter((g) => isCatalogDescendant(path, g.path))
        .map((g) => ({
          path: g.path,
          marks: g.marks,
        }));

      createPortal(DeleteMarksConfirmationModal, {
        path,
        marks,
        childPaths,
        onConfirm: async (includeChildPaths: boolean, cleanup: ReadonlySet<PathMarkType>) => {
          try {
            const toRemove = includeChildPaths
              ? [...marks, ...childPaths.flatMap((child) => child.marks)]
              : marks;
            let totalCount = 0;
            let pending = 0;

            for (const mark of toRemove) {
              if (mark.id == null) continue;
              const removeEffects = cleanup.has(mark.type);
              const response = await BApi.pathMark.softDeletePathMark(mark.id, { removeEffects });

              if (response.code) throw new Error(response.message);
              if (removeEffects) pending++;
              totalCount++;
            }

            toast.success(
              t(
                pending ? "pathMarkConfig.confirm.batchPending" : "pathMarks.success.deletedCount",
                {
                  count: totalCount,
                  pending,
                },
              ),
            );
          } catch (error) {
            console.error("Failed to delete marks", error);
            toast.danger(t("pathMarks.error.deleteMarks"));
          } finally {
            void onChanged();
          }
        },
      });
    },
    [createPortal, allGroups, groupsByPath, t, onChanged],
  );

  const canConfigurePath = useCallback(
    (path: string) => {
      const group = groupsByPath.get(path);

      return group?.exists !== false && (!group || group.marks.some((mark) => !!mark.path));
    },
    [groupsByPath],
  );

  const renderPathActions = useCallback(
    (path: string) => (
      <CatalogPathActions
        canConfigure={canConfigurePath(path)}
        group={groupsByPath.get(path)}
        path={path}
        onChanged={onChanged}
        onConfigure={handleConfigureSubPathMarks}
        onDelete={handleDeletePathMarks}
      />
    ),
    [groupsByPath, canConfigurePath, handleConfigureSubPathMarks, handleDeletePathMarks, onChanged],
  );
  const explorer = usePathMarkExplorer({
    librarySetup: true,
    allMarks,
    onChanged,
    canConfigurePath,
    renderPathActions,
    resolvePath: catalog.resolvePath,
  });
  const getEntryBadges = (entry: ExplorerEntry) => {
    const badges = explorer.getEntryBadges(entry);

    if (catalog.index.nodes.get(entry.path)?.group?.exists !== false) return badges;

    return [
      {
        id: "missing-path",
        label: t<string>("pathMarks.label.invalid"),
        tone: "danger" as const,
      },
      ...badges,
    ];
  };

  return (
    <>
      {header(
        <>
          <Button
            size="sm"
            startContent={<AiOutlineControl />}
            onPress={() => navigate("/path-mark-config")}
          >
            {t("pathMarks.action.configureMarks")}
          </Button>
          <PendingSyncButton
            ref={pendingSyncButtonRef}
            librarySetup
            onSyncComplete={loadAllMarks}
          />
          <PathMarkSettingsButton librarySetup />
        </>,
      )}

      {/* Description */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-default-600">
        <span>{t("pathMarks.tip.description")}</span>
        {!loading && allGroups.length > 0 && (
          <span className="text-xs tabular-nums text-default-500">
            {t("pathMarks.label.summary", { paths: allGroups.length, marks: allMarks.length })}
          </span>
        )}
      </div>
      <PathCheckWarnings
        checking={checkingPaths}
        errors={pathErrorsMap}
        onRetry={retryPathChecks}
      />

      {/* Invalid paths warning */}
      {!checkingPaths && invalidPathsCount > 0 && (
        <div className="bk-page-toolbar rounded-[var(--bk-radius)] border border-warning-200 bg-warning-50 p-3">
          <AiOutlineWarning className="text-warning text-xl flex-shrink-0" />
          <div className="min-w-0 flex-1 basis-52">
            <span className="text-warning-700">
              {t("pathMarks.warning.invalidPaths", { count: invalidPathsCount })}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-default-600">{t("pathMarks.label.showOnlyInvalid")}</span>
            <Switch
              aria-label={t("pathMarks.label.showOnlyInvalid")}
              isSelected={showOnlyInvalid}
              onValueChange={setShowOnlyInvalid}
            />
          </div>
        </div>
      )}

      <div className="min-h-60 min-w-0 flex-1 overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Spinner size="lg" />
          </div>
        ) : !groups.length ? (
          <div className="bk-page-surface flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
            <AiOutlineFolder className="text-4xl mb-2" />
            <p>{t("pathMarks.empty.noPathMarks")}</p>
            <p className="mt-1 text-sm">{t("pathMarks.empty.goToConfigPage")}</p>
            <Button
              className="mt-3"
              intent="primary"
              size="sm"
              onPress={() => navigate("/path-mark-config")}
            >
              {t("pathMarks.action.configureMarks")}
            </Button>
          </div>
        ) : (
          <FileExplorer
            {...explorer}
            folderThumbnails
            appearance="compact"
            getEntryBadges={getEntryBadges}
            getThumbnailUrl={catalog.getThumbnailUrl}
            inspectorModalProps={{
              className: "bk-root bk-library-setup bk-explorer-inspector",
              "data-bk-theme": "app",
              "data-bk-density": "compact",
            }}
            selectable="multiple"
            virtualDirectory={catalog.source}
          />
        )}
      </div>
    </>
  );
};

PathMarksPage.displayName = "PathMarksPage";

export default PathMarksPage;
