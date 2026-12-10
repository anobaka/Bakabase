"use client";

import type { PlayList } from "../utils";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useTranslation } from "react-i18next";
import { AiOutlineDelete } from "react-icons/ai";
import { MdDragIndicator } from "react-icons/md";

import { Button } from "@/components/bakaui";

type Props = {
  playlist: PlayList;
  isSelected: boolean;
  isConfirmingDelete: boolean;
  disableDrag?: boolean;
  onSelect: () => void;
  onAskDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
};

export default function SortablePlaylistNavItem({
  playlist,
  isSelected,
  isConfirmingDelete,
  disableDrag = false,
  onSelect,
  onAskDelete,
  onConfirmDelete,
  onCancelDelete,
}: Props) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: playlist.id,
    disabled: disableDrag,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      className={`group flex items-center gap-1 rounded-lg border px-1.5 py-1.5 text-sm transition-colors ${
        isSelected
          ? "border-primary/45 bg-primary/15 font-medium text-foreground"
          : "border-transparent text-default-600 hover:bg-default-200/50 hover:text-foreground"
      } ${isDragging ? "z-20 bg-content2 shadow-md ring-1 ring-primary/40" : ""}`}
      style={style}
    >
      {!disableDrag && (
        <button
          aria-label={t<string>("playlist.label.reorderHint")}
          className="flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded text-default-400 hover:text-default-700 active:cursor-grabbing"
          type="button"
          {...attributes}
          {...listeners}
        >
          <MdDragIndicator aria-hidden className="text-sm" />
        </button>
      )}

      <button
        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        type="button"
        onClick={onSelect}
      >
        <span className="min-w-0 flex-1 truncate text-xs" title={playlist.name}>
          {playlist.name}
        </span>
        {!isConfirmingDelete && (
          <span className="shrink-0 rounded-full bg-default-200/70 px-1.5 py-0.5 text-[10px] text-default-500">
            {(playlist.items ?? []).length}
          </span>
        )}
      </button>

      {isConfirmingDelete ? (
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            className="h-6 min-w-0 px-1.5 text-[11px]"
            color="danger"
            size="sm"
            variant="flat"
            onPress={onConfirmDelete}
          >
            {t<string>("playlist.action.confirmDeleteShort")}
          </Button>
          <Button
            className="h-6 min-w-0 px-1 text-[11px]"
            size="sm"
            variant="light"
            onPress={onCancelDelete}
          >
            {t<string>("common.action.cancel")}
          </Button>
        </div>
      ) : (
        <Button
          isIconOnly
          aria-label={t<string>("playlist.action.delete")}
          className="h-6 w-6 min-w-6 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          color="danger"
          size="sm"
          variant="light"
          onPress={onAskDelete}
        >
          <AiOutlineDelete aria-hidden className="text-sm" />
        </Button>
      )}
    </div>
  );
}
