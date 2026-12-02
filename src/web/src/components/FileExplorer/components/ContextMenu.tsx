"use client";

"use strict";
import type { Entry } from "@/core/models/FileExplorer/Entry";
import { useUserSideActionsRunHere } from "@/stores/remoteAccess";
import type { FileExplorerEntryProps } from "../FileExplorerEntry";

import { canDeleteEntry } from "../utils";

import { MenuItem } from "@szhsin/react-menu";
import React from "react";
import {
  CopyOutlined,
  ScissorOutlined,
  SnippetsOutlined,
  DeleteColumnOutlined,
  DeleteOutlined,
  DownOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  GroupOutlined,
  LoginOutlined,
  MergeOutlined,
  SendOutlined,
  UpOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { MdDriveFileRenameOutline } from "react-icons/md";
import { AiOutlineFileZip } from "react-icons/ai";

import ExtractModal from "./ExtractModal";
import WrapModal from "./WrapModal";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import DeleteItemsWithSameNamesModal from "./DeleteItemsWithSameNamesModal";
import GroupModal from "./GroupModal";
import CreateDirectoryModal from "./CreateDirectoryModal";

import { EntryStatus, IwFsEntryAction } from "@/core/models/FileExplorer/Entry";
import BApi from "@/sdk/BApi";
import { IwFsType } from "@/sdk/constants";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import FileNameModifierModal from "@/components/FileNameModifierModal";
import { toast } from "@/components/bakaui";
import FolderSelector from "@/components/FolderSelector";
import BulkDecompressionToolModal from "@/components/BulkDecompressionToolModal";
import { useFileExplorerClipboardStore } from "@/stores/fileExplorerClipboard";

type Props = {
  selectedEntries: Entry[];
  root?: Entry;
  renderExtraContextMenuItems?: (entries: Entry[]) => React.ReactNode;
  onChangeWorkingDirectory?: (path: string) => void | Promise<void>;
  onEntriesDeleted?: () => void;
  onRename?: (entry: Entry) => void;
  treeActions?: boolean;
  onPlay?: (entry: Entry) => void;
  onPlayFirstFile?: (entry: Entry) => void;
} & Pick<FileExplorerEntryProps, "capabilities">;

type Item = {
  icon: any;
  label: string;
  onClick: () => any;
  danger?: boolean;
};
const ContextMenu = ({
  selectedEntries,
  capabilities,
  root,
  renderExtraContextMenuItems,
  onChangeWorkingDirectory,
  onEntriesDeleted,
  onRename,
  treeActions = true,
  onPlay, onPlayFirstFile,
}: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const canRunNativeAction = useUserSideActionsRunHere();
  const clipboard = useFileExplorerClipboardStore();

  const items: Item[] = [];

  if (selectedEntries.length > 0) {
    const decompressableEntries = selectedEntries.filter((x) =>
      x.actions.includes(IwFsEntryAction.Decompress),
    );
    const expandableEntries = selectedEntries.filter((x) => x.expandable && !x.expanded);
    const collapsableEntries = selectedEntries.filter((x) => x.expandable && x.expanded);
    const directoryEntries = selectedEntries.filter((e) => e.type == IwFsType.Directory);
    const deletableEntries = selectedEntries.filter(canDeleteEntry);
    if (selectedEntries.length === 1 && !selectedEntries[0].passive) {
      const entry = selectedEntries[0];
      if (onPlay && capabilities?.includes("play")) items.push({
        icon: <PlayCircleOutlined />, label: t("fileExplorer.tip.openInMediaPlayer"),
        onClick: () => onPlay(entry),
      });
      if (onPlayFirstFile && capabilities?.includes("play-first-file")) items.push({
        icon: <PlayCircleOutlined />, label: t("fileExplorer.tip.quickPreviewUsingDefaultApp"),
        onClick: () => onPlayFirstFile(entry),
      });
    }

    if (
      capabilities?.includes("rename") &&
      selectedEntries.length === 1 &&
      !selectedEntries[0].isDrive &&
      !selectedEntries[0].passive &&
      selectedEntries[0].status !== EntryStatus.Error
    ) {
      items.push({
        icon: <MdDriveFileRenameOutline className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.rename"),
        onClick: () => onRename ? onRename(selectedEntries[0]) : selectedEntries[0].ref?.beginRename(),
      });
    }

    // Open in system file manager (single entry only)
    if (selectedEntries.length === 1 && canRunNativeAction) {
      const entry = selectedEntries[0];

      items.push({
        icon: <FolderOpenOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.openInFileManager"),
        onClick: () => {
          BApi.tool.openFileOrDirectory({
            path: entry.path,
            openInDirectory: entry.type != IwFsType.Directory,
          });
        },
      });
    }

    // Enter directory (change working directory) - only for single directory selection
    if (
      selectedEntries.length === 1 &&
      selectedEntries[0].isDirectoryOrDrive &&
      onChangeWorkingDirectory
    ) {
      items.push({
        icon: <LoginOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.enterDirectory"),
        onClick: () => {
          onChangeWorkingDirectory(selectedEntries[0].path);
        },
      });
    }

    // Create new folder - only for single directory selection
    if (
      capabilities?.includes("create-directory") &&
      selectedEntries.length === 1 &&
      selectedEntries[0].isDirectoryOrDrive
    ) {
      items.push({
        icon: <FolderAddOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.createNewFolder"),
        onClick: () => {
          createPortal(CreateDirectoryModal, {
            parentPath: selectedEntries[0].path,
          });
        },
      });
    }

    if (treeActions && expandableEntries.length > 0) {
      items.push({
        icon: <DownOutlined className={"text-base"} />,
        label: t<string>(
          selectedEntries.length == 1
            ? "fileExplorer.contextMenu.expand"
            : "fileExplorer.contextMenu.expandSelected",
        ),
        onClick: () => {
          for (const entry of expandableEntries) {
            entry.expand(false);
          }
        },
      });
    }

    if (treeActions && collapsableEntries.length > 0) {
      items.push({
        icon: <UpOutlined className={"text-base"} />,
        label: t<string>(
          selectedEntries.length == 1
            ? "fileExplorer.contextMenu.collapse"
            : "fileExplorer.contextMenu.collapseSelected",
        ),
        onClick: () => {
          for (const entry of collapsableEntries) {
            entry.collapse();
          }
        },
      });
    }

    if (capabilities?.includes("decompress") && decompressableEntries.length > 0) {
      items.push({
        icon: <CopyOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.decompressFiles", {
          count: decompressableEntries.length,
        }),
        onClick: () => {
          toast.default(t<string>("fileExplorer.contextMenu.startDecompressing"));
          BApi.file.decompressFiles({
            paths: decompressableEntries.map((e) => e.path),
          });
        },
      });
    }

    if (capabilities?.includes("extract") && directoryEntries.length > 0) {
      items.push({
        icon: <UploadOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.extractDirectories", {
          count: directoryEntries.length,
        }),
        onClick: () => {
          createPortal(ExtractModal, { entries: selectedEntries });
        },
      });
    }

    if (capabilities?.includes("wrap")) {
      items.push({
        icon: <MergeOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.wrapItems", {
          count: selectedEntries.length,
        }),
        onClick: () => {
          createPortal(WrapModal, { entries: selectedEntries });
        },
      });
    }

    if (capabilities?.includes("delete") && deletableEntries.length > 0) {
      items.push({
        icon: <DeleteOutlined className={"text-base"} />,
        danger: true,
        label: t<string>("fileExplorer.contextMenu.deleteItems", {
          count: deletableEntries.length,
        }),
        onClick: () => {
          createPortal(DeleteConfirmationModal, {
            entries: deletableEntries,
            rootPath: root?.path,
            onDeleted: onEntriesDeleted,
          });
        },
      });
    }

    if (capabilities?.includes("delete-all-same-name")) {
      items.push({
        icon: <DeleteColumnOutlined className={"text-base"} />,
        danger: true,
        label: t<string>("fileExplorer.contextMenu.deleteItemsWithSameNames"),
        onClick: () => {
          createPortal(DeleteItemsWithSameNamesModal, {
            entries: selectedEntries,
            workingDirectory: selectedEntries[0]?.root.path ?? "",
          });
        },
      });
    }

    if (capabilities?.includes("move")) {
      items.push({ icon: <CopyOutlined />, label: t("fileExplorer.contextMenu.copyFiles"),
        onClick: () => clipboard.copy(selectedEntries.map(entry => entry.path)) });
      items.push({ icon: <ScissorOutlined />, label: t("fileExplorer.contextMenu.cutFiles"),
        onClick: () => clipboard.cut(selectedEntries.map(entry => entry.path)) });
      items.push({
        icon: <SendOutlined className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.moveItems", {
          count: selectedEntries.length,
        }),
        onClick: () => {
          createPortal(FolderSelector, {
            onSelect: (path: string) => {
              return BApi.file.moveEntries({
                destDir: path,
                entryPaths: selectedEntries.map((e) => e.path),
              });
            },
            sources: ["media library", "custom"],
          });
        },
      });
    }

    if (capabilities?.includes("group")) {
      const groupableEntries = selectedEntries.filter((e) => !e.isDrive);

      if (groupableEntries.length > 1) {
        items.push({
          icon: <GroupOutlined className={"text-base"} />,
          label: t<string>("fileExplorer.contextMenu.autoGroupSelectedEntries", {
            count: groupableEntries.length,
          }),
          onClick: () => {
            createPortal(GroupModal, {
              entries: groupableEntries,
              groupInternal: false,
            });
          },
        });
      }

      const directoryEntries = selectedEntries.filter((e) => e.isDirectory);

      if (directoryEntries.length > 0) {
        items.push({
          icon: <GroupOutlined className={"text-base"} />,
          label: t<string>("fileExplorer.contextMenu.autoGroupInternalItems", {
            count: directoryEntries.length,
          }),
          onClick: () => {
            createPortal(GroupModal, {
              entries: directoryEntries,
              groupInternal: true,
            });
          },
        });
      }
    }

    if (capabilities?.includes("decompress")) {
      // Detect compressed files
      items.push({
        icon: <AiOutlineFileZip className={"text-base"} />,
        label: t<string>("fileExplorer.contextMenu.useBulkDecompressionTool"),
        onClick: () => {
          createPortal(BulkDecompressionToolModal, { paths: selectedEntries.map((e) => e.path) });
        },
      });
    }

    items.push({
      icon: <CopyOutlined className={"text-base"} />,
      label: t<string>("fileExplorer.contextMenu.copyNames", {
        count: selectedEntries.length,
      }),
      onClick: () => {
        navigator.clipboard
          .writeText(selectedEntries.map((e) => e.name).join("\n"))
          .then(() => {
            toast.success(t<string>("fileExplorer.contextMenu.copied"));
          })
          .catch((e) => {
            toast.danger(`${t<string>("fileExplorer.contextMenu.failedToCopy")}. ${e}`);
          });
      },
    });

    items.push({
      icon: <CopyOutlined className={"text-base"} />,
      label: t<string>("fileExplorer.contextMenu.copyPaths", {
        count: selectedEntries.length,
      }),
      onClick: () => {
        navigator.clipboard
          .writeText(selectedEntries.map((e) => e.path).join("\n"))
          .then(() => {
            toast.success(t<string>("fileExplorer.contextMenu.copied"));
          })
          .catch((e) => {
            toast.danger(`${t<string>("fileExplorer.contextMenu.failedToCopy")}. ${e}`);
          });
      },
    });

    // 批量修改名称操作
    if (capabilities?.includes("rename"))
      items.push({
        icon: <MdDriveFileRenameOutline className={"text-base"} />, // 可换为更合适的icon
        label: t<string>("fileExplorer.contextMenu.batchRename", {
          count: selectedEntries.length,
        }),
        onClick: () => {
          createPortal(FileNameModifierModal, {
            initialFilePaths: selectedEntries.map((e) => e.path),
          });
        },
      });
  }

  const pasteDirectory = selectedEntries.length === 0 ? root?.path
    : selectedEntries.length === 1 && selectedEntries[0].isDirectoryOrDrive ? selectedEntries[0].path : undefined;
  if (capabilities?.includes("move") && pasteDirectory && clipboard.paths.length > 0) {
    items.push({ icon: <SnippetsOutlined />, label: t("fileExplorer.contextMenu.pasteFiles"), onClick: async () => {
      const { paths, mode } = useFileExplorerClipboardStore.getState();
      if (!paths.length) return;
      try {
        const result = await (mode === "copy" ? BApi.file.copyEntries : BApi.file.moveEntries)({ destDir: pasteDirectory, entryPaths: paths });
        if (result.code) return;
        if (mode === "cut") useFileExplorerClipboardStore.getState().clear();
        await root?.expand(true);
      } catch { /* The shared API displays the specific storage error. */ }
    } });
  }

  // Create new folder in current working directory when no entries selected
  if (selectedEntries.length === 0 && capabilities?.includes("create-directory") && root?.path) {
    items.push({
      icon: <FolderAddOutlined className={"text-base"} />,
      label: t<string>("fileExplorer.contextMenu.createNewFolder"),
      onClick: () => {
        createPortal(CreateDirectoryModal, {
          parentPath: root.path,
        });
      },
    });
  }

  return (
    <>
      {items.map((i) => {
        return (
          <MenuItem
            key={i.label}
            className={i.danger ? "file-explorer-menu-danger" : undefined}
            onClick={i.onClick}
          >
            <div className={"flex items-center gap-2"}>
              <span aria-hidden>{i.icon}</span>
              {i.label}
            </div>
          </MenuItem>
        );
      })}
      {renderExtraContextMenuItems?.(selectedEntries)}
    </>
  );
};

ContextMenu.displayName = "ContextMenu";

export default ContextMenu;
