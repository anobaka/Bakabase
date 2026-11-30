"use client";

import type { Entry } from "@/core/models/FileExplorer/Entry";
import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { MenuItem } from "@szhsin/react-menu";
import { AiOutlineAim, AiOutlineCopy } from "react-icons/ai";

import usePathMarks from "../hooks/usePathMarks";

import PathMarks from "./PathMarks";
import MarkByExampleModal from "./MarkByExampleModal";
import MarkConfigModal from "./MarkConfigModal";
import PasteMarksButton from "./PasteMarksButton";
import CopyMarksSidebar from "./CopyMarksSidebar";

import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { toast } from "@/components/bakaui";
import { FileExplorer } from "@/components/FileExplorer";
import DeletePathMarkModal from "@/pages/path-mark-config/components/DeletePathMarkModal";
import BApi from "@/sdk/BApi";
import { PathMarkType } from "@/sdk/constants";
import { useCopyMarksStore } from "@/stores/copyMarks";

interface PathMarkTreeViewProps {
  rootPath?: string;
  onMarksChanged?: () => void;
  onInitialized?: (path: string | undefined) => void;
}

const PathMarkTreeView = ({ rootPath, onMarksChanged, onInitialized }: PathMarkTreeViewProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  // The page owns availability checks and their recovery UI; this hook instance
  // only supplies mark decorations, avoiding duplicate background requests.
  const { loadAllMarks, getMarksForPath } = usePathMarks({ checkExistence: false });

  // Copy marks store
  const { enterCopyMode, selectAllMarks } = useCopyMarksStore();

  const notifyMarksChanged = useCallback(() => {
    loadAllMarks();
    onMarksChanged?.();
  }, [loadAllMarks, onMarksChanged]);

  const handleSaveMark = useCallback(
    async (
      entry: Entry,
      newMark: BakabaseAbstractionsModelsDomainPathMark,
      oldMark?: BakabaseAbstractionsModelsDomainPathMark,
    ) => {
      try {
        const oldMarkId = oldMark?.id;

        if (oldMarkId) {
          await BApi.pathMark.updatePathMark(oldMarkId, {
            ...newMark,
            path: entry.path,
          });
        } else {
          await BApi.pathMark.addPathMark({
            ...newMark,
            path: entry.path,
          });
        }

        toast.success(
          t(oldMark ? "pathMarkConfig.success.markUpdated" : "pathMarkConfig.success.markAdded"),
        );
        notifyMarksChanged();
      } catch (error) {
        console.error("Failed to save mark", error);
        toast.danger(t("pathMarkConfig.error.saveMark"));
      }
    },
    [t, notifyMarksChanged],
  );

  const handleDeleteMark = useCallback(
    (_entry: Entry, mark: BakabaseAbstractionsModelsDomainPathMark) => {
      if (!mark.id) return;
      createPortal(DeletePathMarkModal, { mark, onChanged: notifyMarksChanged });
    },
    [createPortal, notifyMarksChanged],
  );

  // Render function to display path marks after entry name
  const renderAfterName = useCallback(
    (entry: Entry) => {
      const marks = getMarksForPath(entry.path);

      return (
        <PathMarks
          entry={entry}
          marks={marks}
          onDeleteMark={handleDeleteMark}
          onSaveMark={handleSaveMark}
          onTaskComplete={notifyMarksChanged}
        />
      );
    },
    [getMarksForPath, handleSaveMark, handleDeleteMark, notifyMarksChanged],
  );

  // Handle adding marks from context menu
  const handleAddMarksFromContextMenu = useCallback(
    async (entries: Entry[], newMark: BakabaseAbstractionsModelsDomainPathMark) => {
      try {
        for (const entry of entries) {
          await BApi.pathMark.addPathMark({
            ...newMark,
            path: entry.path,
          });
        }

        toast.success(t("pathMarkConfig.success.markAddedToCount", { count: entries.length }));
        notifyMarksChanged();
      } catch (error) {
        console.error("Failed to add marks", error);
        toast.danger(t("pathMarkConfig.error.addMarks"));
      }
    },
    [t, notifyMarksChanged],
  );

  // Handle pasting marks from copied group
  const handlePasteMarks = useCallback(
    async (targetPath: string, marks: BakabaseAbstractionsModelsDomainPathMark[]) => {
      try {
        for (const mark of marks) {
          await BApi.pathMark.addPathMark({
            path: targetPath,
            type: mark.type,
            configJson: mark.configJson,
            priority: mark.priority,
            expiresInSeconds: mark.expiresInSeconds,
          } as BakabaseAbstractionsModelsDomainPathMark);
        }

        toast.success(t("pathMarkConfig.success.pastedCount", { count: marks.length }));
        notifyMarksChanged();
      } catch (error) {
        console.error("Failed to paste marks", error);
        toast.danger(t("pathMarkConfig.error.pasteMarks"));
      }
    },
    [t, notifyMarksChanged],
  );

  // Render paste button before right operations
  const renderBeforeRightOperations = useCallback(
    (entry: Entry) => {
      const marks = getMarksForPath(entry.path);

      return (
        <PasteMarksButton
          existingMarks={marks}
          targetPath={entry.path}
          onPaste={(marksToPaste) => handlePasteMarks(entry.path, marksToPaste)}
        />
      );
    },
    [getMarksForPath, handlePasteMarks],
  );

  // Handle marking by example: the user points at one folder they already have, and the mark that
  // describes every folder at that level is created on an ancestor of it.
  const handleMarkByExample = useCallback(
    (entry: Entry) => {
      createPortal(MarkByExampleModal, {
        samplePath: entry.path,
        pathHasMarks: (path: string) => getMarksForPath(path).length > 0,
        onConfirm: async (rootPath: string, configJson: string) => {
          try {
            await BApi.pathMark.addPathMark({
              path: rootPath,
              type: PathMarkType.Resource,
              configJson,
              priority: 10,
            } as BakabaseAbstractionsModelsDomainPathMark);

            toast.success(t("pathMarkConfig.success.markAddedToCount", { count: 1 }));
            notifyMarksChanged();
          } catch (error) {
            console.error("Failed to mark by example", error);
            toast.danger(t("pathMarkConfig.error.addMarks"));
          }
        },
      });
    },
    [createPortal, getMarksForPath, notifyMarksChanged, t],
  );

  // Handle entering copy mode from context menu
  const handleEnterCopyModeFromContextMenu = useCallback(
    (entry: Entry) => {
      const marks = getMarksForPath(entry.path);

      if (marks.length > 0) {
        enterCopyMode(entry.path);
        const markIds = marks.filter((m) => m.id !== undefined).map((m) => m.id!);

        selectAllMarks(markIds);
      }
    },
    [enterCopyMode, selectAllMarks, getMarksForPath],
  );

  // Render extra context menu items for adding marks
  const renderExtraContextMenuItems = useCallback(
    (entries: Entry[]) => {
      if (entries.length === 0) return null;

      // Check if single entry has marks (for copy option)
      const singleEntry = entries.length === 1 ? entries[0] : null;
      const singleEntryMarks = singleEntry ? getMarksForPath(singleEntry.path) : [];
      const canCopyMarks = singleEntry && singleEntryMarks.length > 0;

      return (
        <>
          <MenuItem
            onClick={() => {
              createPortal(MarkConfigModal, {
                markType: PathMarkType.Resource,
                rootPaths: entries.map((e) => e.path),
                onSave: async (mark) => {
                  handleAddMarksFromContextMenu(entries, mark);
                },
              });
            }}
          >
            <div className="flex items-center gap-2 text-success">
              <AiOutlineAim className="text-base" />
              {t("pathMarkConfig.action.addResourceMark", { count: entries.length })}
            </div>
          </MenuItem>
          <MenuItem
            onClick={() => {
              createPortal(MarkConfigModal, {
                markType: PathMarkType.Property,
                rootPaths: entries.map((e) => e.path),
                onSave: async (mark) => {
                  handleAddMarksFromContextMenu(entries, mark);
                },
              });
            }}
          >
            <div className="flex items-center gap-2 text-primary">
              <AiOutlineAim className="text-base" />
              {t("pathMarkConfig.action.addPropertyMark", { count: entries.length })}
            </div>
          </MenuItem>
          <MenuItem
            onClick={() => {
              createPortal(MarkConfigModal, {
                markType: PathMarkType.MediaLibrary,
                rootPaths: entries.map((e) => e.path),
                onSave: async (mark) => {
                  handleAddMarksFromContextMenu(entries, mark);
                },
              });
            }}
          >
            <div className="flex items-center gap-2 text-secondary">
              <AiOutlineAim className="text-base" />
              {t("pathMarkConfig.action.addMediaLibraryMark", { count: entries.length })}
            </div>
          </MenuItem>
          {singleEntry && (
            <MenuItem
              onClick={() => {
                handleMarkByExample(singleEntry);
              }}
            >
              <div className="flex items-center gap-2 text-success">
                <AiOutlineAim className="text-base" />
                {t("pathMarkConfig.action.markByExample")}
              </div>
            </MenuItem>
          )}
          {canCopyMarks && (
            <MenuItem
              onClick={() => {
                handleEnterCopyModeFromContextMenu(singleEntry);
              }}
            >
              <div className="flex items-center gap-2">
                <AiOutlineCopy className="text-base text-default-500" />
                {t("pathMarkConfig.action.copyMarks")}
              </div>
            </MenuItem>
          )}
        </>
      );
    },
    [
      createPortal,
      t,
      handleAddMarksFromContextMenu,
      getMarksForPath,
      handleMarkByExample,
      handleEnterCopyModeFromContextMenu,
    ],
  );

  return (
    <div className="flex h-full">
      {/* Tree container */}
      <div className="flex-1 min-w-0 overflow-hidden h-full flex flex-col">
        <FileExplorer
          expandable
          capabilities={["select", "multi-select", "range-select", "enter-directory"]}
          renderAfterName={renderAfterName}
          renderBeforeRightOperations={renderBeforeRightOperations}
          renderExtraContextMenuItems={renderExtraContextMenuItems}
          rootPath={rootPath}
          selectable="multiple"
          onInitialized={onInitialized}
        />
      </div>

      {/* Copy Marks Sidebar */}
      <CopyMarksSidebar />
    </div>
  );
};

PathMarkTreeView.displayName = "PathMarkTreeView";

export default PathMarkTreeView;
