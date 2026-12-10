"use client";

import type { EditablePlaylistItem, PlaylistResource } from "../../utils";

import { useCallback } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import {
  AiOutlineArrowDown,
  AiOutlineArrowUp,
  AiOutlineDelete,
  AiOutlineFolderOpen,
} from "react-icons/ai";
import { MdDragIndicator } from "react-icons/md";

import PlaylistItemThumbnail from "../../components/PlaylistItemThumbnail";
import { renderPlaylistItemDuration } from "../../utils";

import { Button, Tooltip } from "@/components/bakaui";
import { useResourceOwner } from "@/features/management/resourceContext";
import { useOpenResourceDirectory } from "@/hooks/useOpenResourceDirectory";

type Props = {
  item: EditablePlaylistItem;
  index: number;
  total: number;
  resource?: PlaylistResource;
  onMoveUp?: (index: number) => void;
  onMoveDown?: (index: number) => void;
  onRemove: (uid: string) => void;
};

export default function SortablePlaylistItem({
  item,
  index,
  total,
  resource,
  onMoveUp,
  onMoveDown,
  onRemove,
}: Props) {
  const { t } = useTranslation();
  const owner = useResourceOwner();
  const folderAction = useOpenResourceDirectory();

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item._uid,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const duration = renderPlaylistItemDuration(item);

  const handleOpenFolder = useCallback(() => {
    if (!resource) return;
    folderAction.open(resource);
  }, [folderAction, resource]);

  const handleRemove = useCallback(() => {
    onRemove(item._uid);
  }, [item._uid, onRemove]);

  const folderTooltip =
    !resource && owner && !owner.isLocal
      ? t<string>("management.playlist.fileItems")
      : folderAction.label;

  return (
    <div
      ref={setNodeRef}
      className={`group flex items-center gap-2.5 border-b border-default-200/70 px-2.5 py-2 transition-colors last:border-b-0 ${
        isDragging
          ? "z-20 rounded-md bg-content2 shadow-md ring-1 ring-primary/40"
          : "hover:bg-default-100/60"
      }`}
      style={style}
    >
      <button
        aria-label={t<string>("playlist.label.reorderHint")}
        className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-default-400 hover:bg-default-200/60 hover:text-default-700 active:cursor-grabbing"
        type="button"
        {...attributes}
        {...listeners}
      >
        <MdDragIndicator aria-hidden className="text-base" />
      </button>

      <PlaylistItemThumbnail itemType={item.type} resource={resource} size="md" />

      <div className="min-w-0 flex-1">
        <div
          className={`truncate text-sm font-medium ${resource ? "text-foreground" : "italic text-default-400"}`}
          title={resource?.displayName || t<string>("playlist.label.unknownResource")}
        >
          {resource?.displayName || t<string>("playlist.label.unknownResource")}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-default-500">
          {resource?.mediaLibraryName && (
            <span className="inline-flex max-w-[140px] truncate rounded bg-default-100 px-1.5 py-0.5 text-[11px] text-default-600">
              {resource.mediaLibraryName}
            </span>
          )}
          {item.file && (
            <span className="truncate text-[11px] text-default-400" title={item.file}>
              {item.file}
            </span>
          )}
          {duration && <span className="shrink-0 text-[11px] text-default-400">{duration}</span>}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {onMoveUp && (
          <Tooltip content={t<string>("playlist.action.moveUp")} delay={300}>
            <Button
              isIconOnly
              aria-label={t<string>("playlist.action.moveUp")}
              className="h-7 w-7 min-w-7 text-default-500"
              isDisabled={index === 0}
              size="sm"
              variant="light"
              onPress={() => onMoveUp(index)}
            >
              <AiOutlineArrowUp aria-hidden className="text-sm" />
            </Button>
          </Tooltip>
        )}
        {onMoveDown && (
          <Tooltip content={t<string>("playlist.action.moveDown")} delay={300}>
            <Button
              isIconOnly
              aria-label={t<string>("playlist.action.moveDown")}
              className="h-7 w-7 min-w-7 text-default-500"
              isDisabled={index >= total - 1}
              size="sm"
              variant="light"
              onPress={() => onMoveDown(index)}
            >
              <AiOutlineArrowDown aria-hidden className="text-sm" />
            </Button>
          </Tooltip>
        )}
        <Tooltip content={folderTooltip} delay={300}>
          <Button
            isIconOnly
            aria-label={folderTooltip}
            className="h-7 w-7 min-w-7 text-default-500"
            isDisabled={!resource?.path}
            size="sm"
            variant="light"
            onPress={handleOpenFolder}
          >
            <AiOutlineFolderOpen aria-hidden className="text-base" />
          </Button>
        </Tooltip>
        <Tooltip content={t<string>("playlist.action.removeItem")} delay={300}>
          <Button
            isIconOnly
            aria-label={t<string>("playlist.action.removeItem")}
            className="h-7 w-7 min-w-7"
            color="danger"
            size="sm"
            variant="light"
            onPress={handleRemove}
          >
            <AiOutlineDelete aria-hidden className="text-base" />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
