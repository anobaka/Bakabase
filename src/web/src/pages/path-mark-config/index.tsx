"use client";

import type { PendingSyncButtonRef } from "./components/PendingSyncButton";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AiOutlineFolderAdd, AiOutlineTags } from "react-icons/ai";

import QuickImport from "./quickImport/QuickImport";
import { fullPathMarkEditor, positiveId, quickImportPath } from "./quickImport/routes";
import MarkConfigModal from "./components/MarkConfigModal";
import { PathMarkType } from "@/sdk/constants";

import PathMarkTreeView from "./components/PathMarkTreeView";
import PathMarkSettingsButton from "./components/PathMarkSettingsButton";
import PendingSyncButton from "./components/PendingSyncButton";
import PathCheckWarnings from "./components/PathCheckWarnings";
import usePathMarks from "./hooks/usePathMarks";

import { Button } from "@/components/bakaui";
import CreatePlaceholderResourcesModal from "@/components/Resource/components/CreatePlaceholderResourcesModal";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BetaChip from "@/components/Chips/BetaChip";
import {
  HelpCenterButton,
  HelpCenterModal,
  PATH_MARK_FIRST_RUN_KEY,
  useFirstRunHelp,
} from "@/components/HelpCenter";

const PATH_MARK_ROOT_PATH_KEY = "pathMarkConfig.rootPath";

const FullPathMarkConfig = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createPortal } = useBakabaseContext();
  const [searchParams] = useSearchParams();

  const { allMarks, loadAllMarks, pathErrorsMap, checkingPaths, retryPathChecks } = usePathMarks();
  const { showFirstRun, completeFirstRun } = useFirstRunHelp(PATH_MARK_FIRST_RUN_KEY);

  const [rootPath, setRootPath] = useState<string>();
  const [rootPathInitialized, setRootPathInitialized] = useState(false);

  const editId = positiveId(searchParams.get("editMark"));
  const targetMark = editId
    ? allMarks.find(
        (mark) => mark.id === editId && mark.type === PathMarkType.Resource && !mark.isDeleted,
      )
    : undefined;

  const pendingSyncButtonRef = useRef<PendingSyncButtonRef>(null);

  // Refresh pending sync count
  const refreshPendingSyncCount = () => {
    pendingSyncButtonRef.current?.refresh();
  };

  useEffect(() => {
    if (!rootPathInitialized) {
      // Check URL params first
      const pathFromUrl = searchParams.get("path");

      if (pathFromUrl) {
        setRootPath(pathFromUrl);
      } else {
        // Read from localStorage
        const savedPath = localStorage.getItem(PATH_MARK_ROOT_PATH_KEY);

        if (savedPath) {
          setRootPath(savedPath);
        }
      }
      setRootPathInitialized(true);
    }
  }, [rootPathInitialized, searchParams]);

  const handleRootPathInitialized = (v: string | undefined) => {
    if (v != undefined) {
      localStorage.setItem(PATH_MARK_ROOT_PATH_KEY, v);
    }
  };

  return (
    <div className="path-mark-config-page h-full flex flex-col">
      <div className="flex flex-col gap-2 p-2 flex-1 min-h-0">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-semibold">{t("pathMarkConfig.title")}</h2>
            <BetaChip />
            <HelpCenterButton topic="pathMark" />
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              color="primary"
              variant="flat"
              startContent={<AiOutlineFolderAdd />}
              onPress={() => navigate(quickImportPath({ path: rootPath }))}
            >
              {t("pathMarkConfig.action.useSetupWizard")}
            </Button>
            <Button
              size="sm"
              variant="light"
              onPress={() => createPortal(CreatePlaceholderResourcesModal, {})}
            >
              {t("resource.unmaterialized.action.open")}
            </Button>
            {/* View all marks button */}
            <Button
              size="sm"
              startContent={<AiOutlineTags />}
              variant="flat"
              onPress={() => navigate("/path-marks")}
            >
              {t("pathMarkConfig.action.viewAllMarks")}
            </Button>

            {/* Pending sync button */}
            <PendingSyncButton ref={pendingSyncButtonRef} onSyncComplete={loadAllMarks} />

            {/* Settings button */}
            <PathMarkSettingsButton />
          </div>
        </div>

        <div className="text-sm text-default-500">{t("pathMarkConfig.tip.description")}</div>
        <div className="text-sm text-default-400">{t("pathMarkConfig.tip.pathMemory")}</div>
        <PathCheckWarnings
          checking={checkingPaths}
          errors={pathErrorsMap}
          onManage={() => navigate("/path-marks")}
          onRetry={retryPathChecks}
        />

        <div className="overflow-hidden flex-1 min-h-0 flex">
          {/* Tree container with sidebar */}
          <div className="flex-1 min-w-0 overflow-hidden h-full">
            {rootPathInitialized && (
              <PathMarkTreeView
                rootPath={rootPath}
                onInitialized={handleRootPathInitialized}
                onMarksChanged={refreshPendingSyncCount}
              />
            )}
          </div>
        </div>

        {/* Next step hint */}
        <div className="flex items-center justify-center gap-2 p-3 bg-default-50 rounded-lg">
          <span className="text-sm text-default-500">{t("pathMarkConfig.label.nextStepHint")}</span>
          <Button color="primary" size="sm" variant="flat" onPress={() => navigate("/resource")}>
            {t("quickImport.allResources")}
          </Button>
          <Button
            color="secondary"
            size="sm"
            variant="flat"
            onPress={() => navigate("/path-marks")}
          >
            {t("pathMarkConfig.action.viewAllMarks")}
          </Button>
          <Button
            color="secondary"
            size="sm"
            variant="flat"
            onPress={() => navigate("/resource-profile")}
          >
            {t("pathMarkConfig.action.goToResourceProfile")}
          </Button>
        </div>
      </div>

      {targetMark && (
        <MarkConfigModal
          key={targetMark.id}
          mark={targetMark}
          markType={PathMarkType.Resource}
          rootPath={targetMark.path}
          onResourceChangeSaved={() => {
            void loadAllMarks();
            refreshPendingSyncCount();
          }}
          onDestroyed={() => navigate(fullPathMarkEditor(targetMark.path), { replace: true })}
        />
      )}
      {/* First-time user guide */}
      {showFirstRun && !editId && (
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

const PathRuleConfigPage = () => {
  const [params] = useSearchParams();
  return params.get("quick") === "1" ? (
    <QuickImport key={params.toString()} params={params} />
  ) : (
    <FullPathMarkConfig key={params.get("path") ?? ""} />
  );
};

PathRuleConfigPage.displayName = "PathRuleConfigPage";

export default PathRuleConfigPage;
