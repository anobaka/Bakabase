import type { DragEvent } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";

import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "@/components/bakaui";
import { usesAppleKeys } from "@/core/keyboard";
import BApi from "@/sdk/BApi";
import { PathMarkSyncStatus, PathMarkTransferResult } from "@/sdk/constants";
import { markPathKey } from "../utils/markPathKey";

export type MarkTransferMode = "move" | "copy";

const markFormat = "application/x-bakabase-path-mark";
const activeMark = (mark: PathMark) =>
  !!mark.id && !!mark.path && !mark.isDeleted && mark.syncStatus !== PathMarkSyncStatus.PendingDelete;
export const copyModifierLabel = () => usesAppleKeys() ? "Ctrl / ⌘" : "Ctrl";
const dropMode = (event: DragEvent): MarkTransferMode => event.ctrlKey || event.metaKey ? "copy" : "move";

type Options = { allMarks: readonly PathMark[]; onChanged: () => void };

export function useMarkTransfer({ allMarks, onChanged }: Options) {
  const { t } = useTranslation();
  // Only accept drags started in this explorer. Paths and rule definitions from
  // external drag data are never trusted as mutation inputs.
  const dragged = useRef<{ id: number; path: string }>();
  const pending = useRef(new Set<number>());

  const transferMark = async (mark: PathMark, path: string, mode: MarkTransferMode) => {
    if (!activeMark(mark) || !path || !mark.id || !mark.path || pending.current.has(mark.id)) return false;
    if (markPathKey(mark.path) === markPathKey(path)) {
      toast.warning(t("pathMark.transfer.samePath"));
      return false;
    }
    const id = mark.id;
    pending.current.add(id);
    try {
      const result = await BApi.pathMark.transferPathMark(id, {
        sourcePath: mark.path, destinationPath: path, copy: mode === "copy",
      }, { showErrorToast: false });
      if (result.code) throw new Error(result.message);
      onChanged();
      switch (result.data) {
        case PathMarkTransferResult.Applied:
          toast.success(t(mode === "copy" ? "pathMark.transfer.copied" : "pathMark.transfer.moved", { path }));
          return true;
        case PathMarkTransferResult.AlreadyPresent:
          toast.warning(t("pathMark.transfer.alreadyPresent", { path }));
          return false;
        case PathMarkTransferResult.SourceChanged:
          toast.warning(t("pathMark.transfer.sourceChanged"));
          return false;
        default:
          throw new Error("Unexpected path mark transfer response");
      }
    } catch {
      toast.danger(t("pathMark.transfer.failed"));
      return false;
    } finally {
      pending.current.delete(id);
    }
  };

  const getMarkDragProps = (mark: PathMark) => !activeMark(mark) ? {} : {
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.stopPropagation();
      dragged.current = { id: mark.id!, path: mark.path! };
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData(markFormat, String(mark.id));
    },
    onDragEnd: () => { dragged.current = undefined; },
  };

  function getPathDropProps(path: string) {
    const handleOver = (event: DragEvent<HTMLElement>) => {
      const source = dragged.current;
      if (!source || !event.dataTransfer.types.includes(markFormat)) return;
      event.stopPropagation();
      if (markPathKey(source.path) === markPathKey(path)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = dropMode(event);
    };
    return {
      onDragEnter: handleOver,
      onDragOver: handleOver,
      onDrop: (event: DragEvent<HTMLElement>) => {
        const source = dragged.current;
        if (!source || !event.dataTransfer.types.includes(markFormat)) return;
        event.stopPropagation();
        event.preventDefault();
        dragged.current = undefined;
        if (String(source.id) !== event.dataTransfer.getData(markFormat)) return;
        const mark = allMarks.find(m => m.id === source.id && m.path && markPathKey(m.path) === markPathKey(source.path));
        if (mark) void transferMark(mark, path, dropMode(event));
      },
    };
  }

  return { getMarkDragProps, getPathDropProps, transferMark };
}
