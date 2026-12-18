"use client";

import type { SearchForm } from "@/pages/resource/models";

import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AiOutlineClose } from "react-icons/ai";
import clsx from "clsx";

import { normalizeTabColor } from "./tabColors";

import { Input, Tooltip } from "@/components/bakaui";
import SearchSummary from "@/pages/resource/components/SearchSummary";
import { hasSearchSummary } from "@/pages/resource/utils/searchSummary";

export type ResourceTabItem = {
  id: string;
  customName: string;
  displayName: string;
  color?: string;
  summaryForm: SearchForm | undefined;
};

type Props = {
  tab: ResourceTabItem;
  isActive: boolean;
  isEditing: boolean;
  editingName: string;
  canClose: boolean;
  canDrag: boolean;
  hideTrailingDivider: boolean;
  isRemoving: boolean;
  onSelect: () => void;
  onRevealSummary: () => void;
  onBeginRename: () => void;
  onEditingNameChange: (value: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onClose: () => void;
  onContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void;
  registerTabElement?: (id: string, el: HTMLDivElement | null) => void;
};

const SortableResourceTab = ({
  tab,
  isActive,
  isEditing,
  editingName,
  canClose,
  canDrag,
  hideTrailingDivider,
  isRemoving,
  onSelect,
  onRevealSummary,
  onBeginRename,
  onEditingNameChange,
  onCommitRename,
  onCancelRename,
  onClose,
  onContextMenu,
  registerTabElement,
}: Props) => {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tab.id,
    disabled: isEditing || !canDrag,
    attributes: {
      role: "tab",
    },
  });

  useEffect(() => {
    if (isEditing && inputRef.current) {
      cancelledRef.current = false;
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [isEditing]);

  const setMergedRef = (node: HTMLDivElement | null) => {
    setNodeRef(node);
    registerTabElement?.(tab.id, node);
  };

  const hasCriteria = hasSearchSummary(tab.summaryForm);
  const accentColor = normalizeTabColor(tab.color);

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    ...(accentColor ? { "--tab-accent": accentColor } : {}),
  } as React.CSSProperties;

  return (
    <div
      ref={setMergedRef}
      {...attributes}
      {...listeners}
      aria-selected={isActive}
      className={clsx(
        "group relative flex h-[31px] shrink-0 items-center gap-1.5 rounded-t-lg border border-b-0 pl-2.5 pr-1.5 text-xs transition-colors outline-none",
        canDrag && !isEditing ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        isActive
          ? accentColor
            ? "z-10 -mb-px pb-px border-[color-mix(in_srgb,var(--tab-accent)_40%,transparent)] bg-[color-mix(in_srgb,var(--tab-accent)_14%,hsl(var(--heroui-background)))] font-medium text-foreground shadow-[0_-1px_2px_rgba(0,0,0,0.03)] before:pointer-events-none before:absolute before:inset-x-2.5 before:bottom-0 before:h-[2px] before:rounded-t-full before:bg-[var(--tab-accent)]"
            : "z-10 -mb-px pb-px border-divider/80 bg-background font-medium text-foreground shadow-[0_-1px_2px_rgba(0,0,0,0.03)] before:pointer-events-none before:absolute before:inset-x-2.5 before:bottom-0 before:h-[2px] before:rounded-t-full before:bg-primary"
          : accentColor
            ? "border-transparent bg-[color-mix(in_srgb,var(--tab-accent)_11%,transparent)] text-foreground/85 hover:bg-[color-mix(in_srgb,var(--tab-accent)_20%,transparent)] hover:text-foreground"
            : "border-transparent bg-transparent text-default-500 hover:bg-default-200/50 hover:text-foreground dark:hover:bg-default-100/60",
        isDragging && "z-20 rounded-lg bg-content1 opacity-90 shadow-md ring-1 ring-primary/40",
        !hideTrailingDivider &&
          !isActive &&
          !isDragging &&
          "after:pointer-events-none after:absolute after:right-[-1px] after:top-2 after:bottom-2 after:w-px after:bg-divider/70 hover:after:opacity-0",
      )}
      data-tab-color={accentColor ?? ""}
      data-tab-id={tab.id}
      role="tab"
      style={style}
      tabIndex={isActive ? 0 : -1}
      onAuxClick={(e) => {
        if (e.button === 1 && canClose && !isRemoving) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      onClick={() => {
        if (!isActive && !isEditing) {
          onSelect();
        }
      }}
      onContextMenu={onContextMenu}
      onFocus={onRevealSummary}
      onKeyDown={(e) => {
        if (isEditing) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (!isActive) onSelect();
        } else if (e.key === "F2") {
          e.preventDefault();
          onBeginRename();
        }
      }}
      onMouseDown={(e) => {
        // Prevent browser autoscroll icon on middle-click close.
        if (e.button === 1 && canClose) {
          e.preventDefault();
        }
      }}
      onMouseEnter={onRevealSummary}
    >
      <span
        aria-hidden
        data-resource-tab-marker=""
        className={clsx(
          "shrink-0 rounded-full transition-colors",
          accentColor
            ? "h-2 w-2 ring-1 ring-black/10 dark:ring-white/20"
            : clsx(
                "h-1.5 w-1.5",
                isActive ? "bg-primary" : hasCriteria ? "bg-default-400" : "bg-default-300/60",
              ),
        )}
        style={accentColor ? { backgroundColor: accentColor } : undefined}
      />

      <div className="relative min-w-0">
        <Tooltip
          content={<SearchSummary form={tab.summaryForm} loading={!tab.summaryForm} />}
          delay={300}
          isDisabled={isEditing || isDragging}
          placement="bottom"
        >
          <span
            className={clsx(
              "block max-w-[160px] truncate text-[13px] leading-none",
              isEditing && "invisible",
            )}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onBeginRename();
            }}
          >
            {tab.displayName}
          </span>
        </Tooltip>

        {isEditing && (
          <Input
            ref={inputRef}
            aria-label={t<string>("resource.tab.rename")}
            className="absolute inset-y-[-4px] left-[-4px] right-[-4px] min-w-[96px]"
            classNames={{
              base: "h-[24px]",
              input: "text-[13px] font-medium",
              inputWrapper:
                "min-h-0 h-[24px] px-1.5 bg-background border border-primary rounded shadow-none",
            }}
            size="sm"
            value={editingName}
            onBlur={() => {
              if (!cancelledRef.current) {
                onCommitRename();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                onCommitRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                cancelledRef.current = true;
                onCancelRename();
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onValueChange={onEditingNameChange}
          />
        )}
      </div>

      {canClose && !isEditing && (
        <button
          aria-label={t<string>("resource.tab.close")}
          className={clsx(
            "ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded transition-opacity hover:bg-default-300/70 dark:hover:bg-default-200/70",
            isActive
              ? "opacity-60 hover:opacity-100"
              : "opacity-0 group-hover:opacity-60 hover:!opacity-100",
          )}
          disabled={isRemoving}
          title={t<string>("resource.tab.close")}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.stopPropagation();
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <AiOutlineClose className="text-[10px]" />
        </button>
      )}
    </div>
  );
};

export default React.memo(SortableResourceTab);
