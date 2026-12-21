"use client";

import type { PendingSyncButtonRef } from "./components/PendingSyncButton";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AiOutlineFolderAdd, AiOutlineTags, AiOutlineAppstore } from "react-icons/ai";

import QuickImport from "./quickImport/QuickImport";
import { fullPathMarkEditor, positiveId, quickImportPath } from "./quickImport/routes";
import MarkConfigModal from "./components/MarkConfigModal";
import PathMarkTreeView from "./components/PathMarkTreeView";
import PathMarkSettingsButton from "./components/PathMarkSettingsButton";
import PendingSyncButton from "./components/PendingSyncButton";
import PathCheckWarnings from "./components/PathCheckWarnings";
import usePathMarks from "./hooks/usePathMarks";
import PathMarkIntroduction from "./components/PathMarkIntroduction";

import { Button } from "@/components/bakaui-next/base";
import { NavigationIcon } from "@/components/bakaui-next/workspace";
import { BakaUIProvider } from "@/components/bakaui-next/provider";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import "./appearance.scss";
import { PathMarkType } from "@/sdk/constants";
import BetaChip from "@/components/Chips/BetaChip";
import { HelpCenterButton } from "@/components/HelpCenter";

const PATH_MARK_ROOT_PATH_KEY = "pathMarkConfig.rootPath";

const FullPathMarkConfig = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state, key } = useLocation();
  const mode = state?.collectionExample;

  const { allMarks, loadAllMarks, pathErrorsMap, checkingPaths, retryPathChecks } = usePathMarks();

  const [rootPath, setRootPath] = useState<string>();
  const [rootPathInitialized, setRootPathInitialized] = useState(false);
  const currentFolder = useRef<string>();
  const selectedFolder = useRef<string>();

  const editId = positiveId(searchParams.get("editMark"));
  const targetMark = editId
    ? allMarks.find(
        (mark) => mark.id === editId && mark.type === PathMarkType.Resource && !mark.isDeleted,
      )
    : undefined;

  const pendingSyncButtonRef = useRef<PendingSyncButtonRef>(null);

  const refreshMarks = () => {
    void loadAllMarks();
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
    currentFolder.current = v;
    if (v != undefined) {
      localStorage.setItem(PATH_MARK_ROOT_PATH_KEY, v);
    }
  };

  return (
    <div className="path-mark-config-page flex h-full min-h-[460px] flex-col">
      <div className="bk-page bk-library-content flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="bk-library-heading flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="bk-page-heading"><NavigationIcon name="media" />{t("pathMarkConfig.title")}</h1>
            <BetaChip />
            <HelpCenterButton topic="pathMark" />
          </div>

          {/* Actions */}
          <div className="bk-library-actions flex flex-wrap items-center gap-2">
            <Button
              className="bk-library-quick"
              intent="ghost"
              title={t<string>("pathMarkIntro.quickTip")}
              onPress={() =>
                navigate(
                  quickImportPath({
                    path: selectedFolder.current ?? currentFolder.current ?? rootPath,
                  }),
                )
              }
            >
              <AiOutlineFolderAdd aria-hidden />
              {t("pathMarkConfig.action.useSetupWizard")}
            </Button>
            <Button intent="ghost" onPress={() => navigate("/resource")}>
              <AiOutlineAppstore aria-hidden />
              {t("quickImport.allResources")}
            </Button>
            {/* View all marks button */}
            <Button onPress={() => navigate("/path-marks")}>
              <AiOutlineTags aria-hidden />
              {t("pathMarkConfig.action.viewAllMarks")}
            </Button>

            {/* Pending sync button */}
            <PendingSyncButton
              ref={pendingSyncButtonRef}
              librarySetup
              buttonSize="md"
              onSyncComplete={loadAllMarks}
            />

            {/* Settings button */}
            <PathMarkSettingsButton librarySetup className="bk-setup-settings" />
          </div>
        </div>

        <PathMarkIntroduction
          key={mode ? key : undefined}
          editing={!!editId}
          example={mode === "folder" || mode === "file" ? mode : undefined}
        />
        <PathCheckWarnings
          checking={checkingPaths}
          errors={pathErrorsMap}
          onManage={() => navigate("/path-marks")}
          onRetry={retryPathChecks}
        />

        <div className="flex min-h-60 flex-1 overflow-hidden max-sm:min-h-84">
          <div className="flex-1 min-w-0 overflow-hidden h-full">
            {rootPathInitialized && (
              <PathMarkTreeView
                allMarks={allMarks}
                rootPath={rootPath}
                onFolderSelected={(path) => {
                  selectedFolder.current = path;
                }}
                onInitialized={handleRootPathInitialized}
                onMarksChanged={refreshMarks}
              />
            )}
          </div>
        </div>
      </div>

      {targetMark && (
        <MarkConfigModal
          key={targetMark.id}
          librarySetup
          mark={targetMark}
          markType={PathMarkType.Resource}
          rootPath={targetMark.path}
          onDestroyed={() => navigate(fullPathMarkEditor(targetMark.path), { replace: true })}
          onResourceChangeSaved={refreshMarks}
        />
      )}
    </div>
  );
};

const PathRuleConfigPage = () => {
  const [params] = useSearchParams();
  const { isDarkMode } = useBakabaseContext();
  const { i18n } = useTranslation();

  return (
    <BakaUIProvider
      inheritHeroUI
      className="bk-library-setup"
      locale={i18n?.language?.startsWith("en") ? "en" : "cn"}
      theme={isDarkMode ? "dark" : "light"}
    >
      {params.get("quick") === "1" ? (
        <QuickImport key={params.toString()} params={params} />
      ) : (
        <FullPathMarkConfig key={params.get("path") ?? ""} />
      )}
    </BakaUIProvider>
  );
};

PathRuleConfigPage.displayName = "PathRuleConfigPage";

export default PathRuleConfigPage;
