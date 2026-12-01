"use client";

import type { Entry } from "@/core/models/FileExplorer/Entry";
import type { FileExplorerEntryProps } from "../../FileExplorerEntry";

import { LuFolderOpen, LuFolderPlus, LuLogIn, LuRefreshCw, LuUpload } from "react-icons/lu";
import React from "react";
import { useTranslation } from "react-i18next";

import OperationButton from "../OperationButton";
import ExtractModal from "../ExtractModal";
import CreateDirectoryModal from "../CreateDirectoryModal";

import BApi from "@/sdk/BApi";
import { IwFsType } from "@/sdk/constants";
import { Button, Tooltip } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useUserSideActionsRunHere } from "@/stores/remoteAccess";

type Props = {
  entry: Entry;
  onEnterDirectory?: (path: string) => void;
} & Pick<FileExplorerEntryProps, "capabilities">;
const TailingOperations = (props: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const canRunNativeAction = useUserSideActionsRunHere();
  const { entry, capabilities, onEnterDirectory } = props;

  // Display-only rows (multi-root group headers) carry no operations at all — a refresh
  // would even replace their curated children with the directory's real contents.
  if (entry.passive) {
    return null;
  }

  const isExtractable =
    capabilities?.includes("extract") &&
    entry.isDirectory &&
    (entry.childrenCount ?? 0) > 0;

  return (
    <>
      {canRunNativeAction && !entry.root?.directoryPage && (
        <OperationButton
          isIconOnly
          aria-label={t("fileExplorer.contextMenu.openInFileManager")}
          title={t("fileExplorer.contextMenu.openInFileManager")}
          onClick={(e) => {
            e.stopPropagation();
            BApi.tool.openFileOrDirectory({
              path: entry.path,
              openInDirectory: entry.type != IwFsType.Directory,
            });
          }}
        >
          <LuFolderOpen className={"text-base"} />
        </OperationButton>
      )}
      {entry.isDirectoryOrDrive &&
        onEnterDirectory &&
        capabilities?.includes("enter-directory") && (
          <Tooltip content={t<string>("fileExplorer.action.enterDirectory")} placement={"top"}>
            <Button
              isIconOnly
              aria-label={t("fileExplorer.action.enterDirectory")}
              className={"w-auto h-auto p-1 min-w-fit opacity-60 hover:opacity-100"}
              variant={"light"}
              onClick={(e) => {
                e.stopPropagation();
                onEnterDirectory(entry.path);
              }}
            >
              <LuLogIn className={"text-base"} />
            </Button>
          </Tooltip>
        )}
      {isExtractable && (
        <Tooltip
          content={`(E)${t<string>("fileExplorer.tip.extractChildrenToParent")}`}
          placement={"top"}
        >
          <Button
            isIconOnly
            aria-label={t("fileExplorer.tip.extractChildrenToParent")}
            className={"w-auto h-auto p-1 min-w-fit opacity-60 hover:opacity-100"}
            variant={"light"}
            onClick={(e) => {
              e.stopPropagation();
              createPortal(ExtractModal, {
                entries: [entry],
              });
            }}
          >
            <LuUpload className={"text-base"} />
          </Button>
        </Tooltip>
      )}
      {entry.isDirectoryOrDrive && capabilities?.includes("create-directory") && (
        <Tooltip
          content={`(N)${t<string>("fileExplorer.contextMenu.createNewFolder")}`}
          placement={"top"}
        >
          <Button
            isIconOnly
            aria-label={t("fileExplorer.contextMenu.createNewFolder")}
            className={"w-auto h-auto p-1 min-w-fit opacity-60 hover:opacity-100"}
            variant={"light"}
            onClick={(e) => {
              e.stopPropagation();
              createPortal(CreateDirectoryModal, {
                parentPath: entry.path,
              });
            }}
          >
            <LuFolderPlus className={"text-base"} />
          </Button>
        </Tooltip>
      )}
      {entry.isDirectoryOrDrive && (
        <OperationButton
          isIconOnly
          aria-label={t("fileExplorer.row.refresh")}
          title={t("fileExplorer.row.refresh")}
          onClick={() => {
            entry.ref?.expand(true);
          }}
        >
          <LuRefreshCw className={"text-base"} />
        </OperationButton>
      )}
    </>
  );
};

TailingOperations.displayName = "TailingOperations";

export default TailingOperations;
