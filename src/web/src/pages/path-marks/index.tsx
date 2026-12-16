"use client";

import type { PathMarkType } from "@/sdk/constants";
import type { ChildPathInfo } from "./components/DeleteMarksConfirmationModal";
import type { ExplorerEntry } from "@/components/FileExplorer";
import type { PendingSyncButtonRef } from "@/pages/path-mark-config/components/PendingSyncButton";

import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AiOutlineWarning, AiOutlineControl, AiOutlineFolder } from "react-icons/ai";

import { FileExplorer } from "@/components/FileExplorer";
import { useMarkCatalog } from "./useMarkCatalog";
import { isCatalogDescendant } from "./catalog";
import CatalogPathActions from "./components/CatalogPathActions";
import PathConfigModal from "./components/PathConfigModal";
import DeleteMarksConfirmationModal from "./components/DeleteMarksConfirmationModal";

import usePathMarks from "@/pages/path-mark-config/hooks/usePathMarks";
import PathCheckWarnings from "@/pages/path-mark-config/components/PathCheckWarnings";
import PathMarkSettingsButton from "@/pages/path-mark-config/components/PathMarkSettingsButton";
import PendingSyncButton from "@/pages/path-mark-config/components/PendingSyncButton";
import { usePathMarkExplorer } from "@/pages/path-mark-config/hooks/usePathMarkExplorer";
import {
  HelpCenterButton,
  HelpCenterModal,
  PATH_MARK_FIRST_RUN_KEY,
  useFirstRunHelp,
} from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Button, toast, Spinner, Switch } from "@/components/bakaui";
import BetaChip from "@/components/Chips/BetaChip";
import BApi from "@/sdk/BApi";

const PathMarksPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const { showFirstRun, completeFirstRun } = useFirstRunHelp(PATH_MARK_FIRST_RUN_KEY);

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
              t(pending ? "pathMarkConfig.confirm.batchPending" : "pathMarks.success.deletedCount", {
                count: totalCount, pending,
              }),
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
        path={path}
        group={groupsByPath.get(path)}
        canConfigure={canConfigurePath(path)}
        onConfigure={handleConfigureSubPathMarks}
        onDelete={handleDeletePathMarks}
        onChanged={onChanged}
      />
    ),
    [groupsByPath, canConfigurePath, handleConfigureSubPathMarks, handleDeletePathMarks, onChanged],
  );
  const explorer = usePathMarkExplorer({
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
    <div className="path-marks-page h-full flex flex-col">
      <div className="flex flex-col gap-4 p-2 flex-1 min-h-0">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold">{t("pathMarks.title")}</h2>
            <BetaChip />
            <HelpCenterButton topic="pathMark" />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Configure marks button */}
            <Button
              size="sm"
              startContent={<AiOutlineControl />}
              variant="flat"
              onPress={() => navigate("/path-mark-config")}
            >
              {t("pathMarks.action.configureMarks")}
            </Button>

            {/* Pending sync button */}
            <PendingSyncButton ref={pendingSyncButtonRef} onSyncComplete={loadAllMarks} />

            {/* Settings button */}
            <PathMarkSettingsButton />
          </div>
        </div>

        {/* Description */}
        <div className="text-sm text-default-500">{t("pathMarks.tip.description")}</div>
        <PathCheckWarnings
          checking={checkingPaths}
          errors={pathErrorsMap}
          onRetry={retryPathChecks}
        />

        {/* Invalid paths warning */}
        {!checkingPaths && invalidPathsCount > 0 && (
          <div className="flex items-center gap-3 p-3 bg-warning-50 border border-warning-200 rounded-lg">
            <AiOutlineWarning className="text-warning text-xl flex-shrink-0" />
            <div className="flex-1">
              <span className="text-warning-700">
                {t("pathMarks.warning.invalidPaths", { count: invalidPathsCount })}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-default-600">
                {t("pathMarks.label.showOnlyInvalid")}
              </span>
              <Switch
                aria-label={t("pathMarks.label.showOnlyInvalid")}
                isSelected={showOnlyInvalid}
                size="sm"
                onValueChange={setShowOnlyInvalid}
              />
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 min-w-0 overflow-hidden rounded-lg border border-default-200">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <Spinner size="lg" />
            </div>
          ) : !groups.length ? (
            <div className="flex flex-col items-center justify-center h-full text-default-500">
              <AiOutlineFolder className="text-4xl mb-2" />
              <p>{t("pathMarks.empty.noPathMarks")}</p>
              <p className="text-sm">{t("pathMarks.empty.goToConfigPage")}</p>
            </div>
          ) : (
            <FileExplorer
              {...explorer}
              selectable="multiple"
              folderThumbnails
              virtualDirectory={catalog.source}
              getThumbnailUrl={catalog.getThumbnailUrl}
              getEntryBadges={getEntryBadges}
            />
          )}
        </div>

        {/* Resource profile config hint */}
        <div className="flex items-center justify-center gap-2 p-3 bg-default-50 rounded-lg">
          <span className="text-sm text-default-500">
            {t("pathMarks.label.resourceProfileHint")}
          </span>
          <Button
            color="secondary"
            size="sm"
            variant="flat"
            onPress={() => navigate("/resource-profile")}
          >
            {t("pathMarks.action.goToResourceProfile")}
          </Button>
        </div>
      </div>

      {/* First-time user guide */}
      {showFirstRun && (
        <HelpCenterModal
          firstRun
          topic="pathMark"
          visible={showFirstRun}
          onClose={completeFirstRun}
        />
      )}
    </div>
  );
};

PathMarksPage.displayName = "PathMarksPage";

export default PathMarksPage;
