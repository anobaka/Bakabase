"use client";

import type { DragEndEvent } from "@dnd-kit/core";
import type { ResourceTabItem } from "./SortableResourceTab";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
} from "@dnd-kit/sortable";
import { ControlledMenu, MenuDivider, MenuItem } from "@szhsin/react-menu";
import { AiOutlineClose, AiOutlinePlus } from "react-icons/ai";
import {
  MdCheck,
  MdContentCopy,
  MdEdit,
  MdKeyboardArrowDown,
  MdRestartAlt,
  MdSearch,
} from "react-icons/md";
import clsx from "clsx";

import SortableResourceTab from "./SortableResourceTab";

import { Button, Input, Popover, Tooltip } from "@/components/bakaui";
import { buildAutoTabName } from "@/pages/resource/utils/buildAutoTabName";

type Props = {
  tabs: ResourceTabItem[];
  activeId?: string;
  editingId: string | null;
  editingName: string;
  isCreatingTab: boolean;
  removingTabId: string | null;
  onSelectTab: (id: string) => void;
  onCreateTab: () => void;
  onRevealSummary: (id: string) => void;
  onBeginRename: (id: string) => void;
  onEditingNameChange: (value: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onResetAutoName: (id: string) => void;
  onDuplicateTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onCloseOtherTabs: (id: string) => void;
  onCloseTabsToRight: (id: string) => void;
  onReorderTabs: (activeId: string, overId: string) => void;
};

const ResourceTabBar = ({
  tabs,
  activeId,
  editingId,
  editingName,
  isCreatingTab,
  removingTabId,
  onSelectTab,
  onCreateTab,
  onRevealSummary,
  onBeginRename,
  onEditingNameChange,
  onCommitRename,
  onCancelRename,
  onResetAutoName,
  onDuplicateTab,
  onCloseTab,
  onCloseOtherTabs,
  onCloseTabsToRight,
  onReorderTabs,
}: Props) => {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const tabElementsRef = useRef(new Map<string, HTMLDivElement>());
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherQuery, setSwitcherQuery] = useState("");
  const [switcherHighlight, setSwitcherHighlight] = useState(0);
  const switcherInputRef = useRef<HTMLInputElement | null>(null);

  const [contextMenu, setContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const tabIds = useMemo(() => tabs.map((tab) => tab.id), [tabs]);
  const effectiveActiveId = activeId ?? tabs[0]?.id;

  const updateScrollFades = useCallback(() => {
    const el = scrollRef.current;

    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateScrollFades();
    const el = scrollRef.current;

    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateScrollFades);

    observer.observe(el);

    return () => observer.disconnect();
  }, [tabs.length, updateScrollFades]);

  useEffect(() => {
    if (!effectiveActiveId) return;
    const el = tabElementsRef.current.get(effectiveActiveId);

    el?.scrollIntoView?.({ behavior: "smooth", inline: "nearest", block: "nearest" });
    updateScrollFades();
  }, [effectiveActiveId, tabs.length, updateScrollFades]);

  useEffect(() => {
    if (switcherOpen) {
      setSwitcherQuery("");
      setSwitcherHighlight(0);
      requestAnimationFrame(() => switcherInputRef.current?.focus());
    }
  }, [switcherOpen]);

  const registerTabElement = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) {
      tabElementsRef.current.set(id, el);
    } else {
      tabElementsRef.current.delete(id);
    }
  }, []);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (!over || active.id === over.id) return;
    onReorderTabs(String(active.id), String(over.id));
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;

    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      updateScrollFades();
    }
  };

  const filteredSwitcherTabs = useMemo(() => {
    const q = switcherQuery.trim().toLowerCase();

    return tabs
      .map((tab) => {
        const autoSummary = buildAutoTabName(tab.summaryForm);
        const keyword = tab.summaryForm?.keyword?.trim() ?? "";
        const subtitleParts = [
          keyword ? `${t("resource.tab.summary.keyword")}: ${keyword}` : "",
          autoSummary && autoSummary !== tab.displayName ? autoSummary : "",
        ].filter(Boolean);

        return {
          tab,
          subtitle: subtitleParts.join(" · "),
          searchable: `${tab.displayName} ${autoSummary} ${keyword}`.toLowerCase(),
        };
      })
      .filter((entry) => !q || entry.searchable.includes(q));
  }, [tabs, switcherQuery, t]);

  useEffect(() => {
    setSwitcherHighlight((prev) =>
      filteredSwitcherTabs.length === 0 ? 0 : Math.min(prev, filteredSwitcherTabs.length - 1),
    );
  }, [filteredSwitcherTabs.length]);

  const contextTabIndex = contextMenu ? tabs.findIndex((tab) => tab.id === contextMenu.tabId) : -1;
  const contextTab = contextTabIndex >= 0 ? tabs[contextTabIndex] : undefined;
  const canCloseAny = tabs.length > 1;
  const canCloseRight = contextTabIndex >= 0 && contextTabIndex < tabs.length - 1;

  return (
    <div
      className="flex h-9 shrink-0 items-center gap-1 border-b border-divider bg-default-100/45 px-1.5 select-none dark:bg-default-50/40"
      data-resource-tab-bar=""
    >
      {/* Tab strip uses flex-initial + min-w-0 so '+' sits right after the last tab when few
          tabs exist, and stays pinned at the trailing edge when tabs overflow horizontally. */}
      <div className="relative flex h-full min-w-0 items-stretch">
        {canScrollLeft && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-5 bg-gradient-to-r from-default-100/90 to-transparent dark:from-default-50/90"
          />
        )}
        <DndContext
          collisionDetection={closestCenter}
          sensors={sensors}
          onDragEnd={handleDragEnd}
          onDragStart={() => setContextMenu(null)}
        >
          <SortableContext items={tabIds} strategy={horizontalListSortingStrategy}>
            <div
              ref={scrollRef}
              aria-label={t<string>("resource.tab.listAriaLabel")}
              className="flex min-w-0 items-end gap-px overflow-x-auto pt-1 scrollbar-hide"
              role="tablist"
              onScroll={updateScrollFades}
              onWheel={handleWheel}
            >
              {tabs.map((tab, index) => {
                const isActive = tab.id === effectiveActiveId;
                const nextIsActive = tabs[index + 1]?.id === effectiveActiveId;

                return (
                  <SortableResourceTab
                    key={tab.id}
                    canClose={canCloseAny}
                    canDrag={tabs.length > 1}
                    editingName={editingName}
                    hideTrailingDivider={index === tabs.length - 1 || nextIsActive}
                    isActive={isActive}
                    isEditing={editingId === tab.id}
                    isRemoving={removingTabId === tab.id}
                    registerTabElement={registerTabElement}
                    tab={tab}
                    onBeginRename={() => onBeginRename(tab.id)}
                    onCancelRename={onCancelRename}
                    onClose={() => onCloseTab(tab.id)}
                    onCommitRename={onCommitRename}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenu({ tabId: tab.id, x: e.clientX, y: e.clientY });
                    }}
                    onEditingNameChange={onEditingNameChange}
                    onRevealSummary={() => onRevealSummary(tab.id)}
                    onSelect={() => onSelectTab(tab.id)}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
        {canScrollRight && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-default-100/90 to-transparent dark:from-default-50/90"
          />
        )}
      </div>

      <Tooltip content={t<string>("resource.tab.newTab")} placement="bottom">
        <Button
          isIconOnly
          aria-label={t<string>("resource.tab.newTab")}
          className="h-7 w-7 min-w-7 shrink-0 text-default-500 hover:text-foreground"
          isDisabled={isCreatingTab}
          size="sm"
          variant="light"
          onPress={onCreateTab}
        >
          <AiOutlinePlus className="text-base" />
        </Button>
      </Tooltip>

      {tabs.length > 1 && (
        <div className="ml-auto shrink-0">
          <Popover
            placement="bottom-end"
            trigger={
              <Button
                aria-label={t<string>("resource.tab.allTabs")}
                className="h-7 min-w-0 gap-0.5 px-2 text-xs font-medium tabular-nums text-default-500 hover:text-foreground"
                size="sm"
                title={t<string>("resource.tab.allTabs")}
                variant="light"
              >
                <span>{tabs.length}</span>
                <MdKeyboardArrowDown className="text-sm" />
              </Button>
            }
            visible={switcherOpen}
            onVisibleChange={setSwitcherOpen}
          >
            {switcherOpen && (
              <div className="flex w-[280px] flex-col gap-1.5 p-1">
                <Input
                  ref={switcherInputRef}
                  isClearable
                  aria-label={t<string>("resource.tab.searchPlaceholder")}
                  placeholder={t<string>("resource.tab.searchPlaceholder")}
                  size="sm"
                  startContent={<MdSearch className="text-base text-default-400" />}
                  value={switcherQuery}
                  variant="flat"
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setSwitcherHighlight((prev) =>
                        filteredSwitcherTabs.length > 0
                          ? (prev + 1) % filteredSwitcherTabs.length
                          : 0,
                      );
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setSwitcherHighlight((prev) =>
                        filteredSwitcherTabs.length > 0
                          ? (prev - 1 + filteredSwitcherTabs.length) % filteredSwitcherTabs.length
                          : 0,
                      );
                    } else if (e.key === "Enter" && filteredSwitcherTabs[switcherHighlight]) {
                      e.preventDefault();
                      onSelectTab(filteredSwitcherTabs[switcherHighlight].tab.id);
                      setSwitcherOpen(false);
                    } else if (e.key === "Escape") {
                      setSwitcherOpen(false);
                    }
                  }}
                  onValueChange={setSwitcherQuery}
                />

                <div className="flex max-h-[280px] flex-col gap-0.5 overflow-y-auto">
                  {filteredSwitcherTabs.length === 0 ? (
                    <div className="py-4 text-center text-xs text-default-400">
                      {t("resource.tab.noMatches")}
                    </div>
                  ) : (
                    filteredSwitcherTabs.map(({ tab, subtitle }, idx) => {
                      const isActive = tab.id === effectiveActiveId;
                      const isHighlighted = idx === switcherHighlight;

                      return (
                        <div
                          key={tab.id}
                          className={clsx(
                            "group/item flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                            isActive
                              ? "bg-primary/10 font-medium text-primary"
                              : isHighlighted
                                ? "bg-default-100 text-foreground"
                                : "text-foreground hover:bg-default-100",
                          )}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            onSelectTab(tab.id);
                            setSwitcherOpen(false);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectTab(tab.id);
                              setSwitcherOpen(false);
                            }
                          }}
                          onMouseEnter={() => {
                            setSwitcherHighlight(idx);
                            onRevealSummary(tab.id);
                          }}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate">{tab.displayName}</div>
                            {subtitle && (
                              <div className="truncate text-[11px] font-normal text-default-400">
                                {subtitle}
                              </div>
                            )}
                          </div>
                          {isActive && <MdCheck className="shrink-0 text-sm text-primary" />}
                          {canCloseAny && (
                            <button
                              aria-label={t<string>("resource.tab.close")}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity hover:bg-default-200 group-hover/item:opacity-70 hover:!opacity-100"
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseTab(tab.id);
                              }}
                            >
                              <AiOutlineClose className="text-[10px]" />
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="border-t border-divider pt-1">
                  <Button
                    className="h-7 w-full justify-start gap-1.5 px-2 text-xs text-default-600"
                    isDisabled={isCreatingTab}
                    size="sm"
                    variant="light"
                    onPress={() => {
                      setSwitcherOpen(false);
                      onCreateTab();
                    }}
                  >
                    <AiOutlinePlus className="text-sm" />
                    {t("resource.tab.newTab")}
                  </Button>
                </div>
              </div>
            )}
          </Popover>
        </div>
      )}

      <ControlledMenu
        portal
        anchorPoint={contextMenu ? { x: contextMenu.x, y: contextMenu.y } : undefined}
        boundingBoxPadding="8"
        state={contextMenu ? "open" : "closed"}
        viewScroll="close"
        onClose={() => setContextMenu(null)}
      >
        {contextTab && (
          <>
            <MenuItem
              onClick={() => {
                onBeginRename(contextTab.id);
              }}
            >
              <MdEdit className="text-base text-default-500" />
              <span>{t("resource.tab.rename")}</span>
            </MenuItem>
            {Boolean(contextTab.customName) && (
              <MenuItem
                onClick={() => {
                  onResetAutoName(contextTab.id);
                }}
              >
                <MdRestartAlt className="text-base text-default-500" />
                <span>{t("resource.tab.resetAutoName")}</span>
              </MenuItem>
            )}
            <MenuItem
              onClick={() => {
                onDuplicateTab(contextTab.id);
              }}
            >
              <MdContentCopy className="text-base text-default-500" />
              <span>{t("resource.tab.duplicate")}</span>
            </MenuItem>
            <MenuDivider />
            <MenuItem
              disabled={!canCloseAny}
              onClick={() => {
                onCloseOtherTabs(contextTab.id);
              }}
            >
              <span>{t("resource.tab.closeOthers")}</span>
            </MenuItem>
            <MenuItem
              disabled={!canCloseRight}
              onClick={() => {
                onCloseTabsToRight(contextTab.id);
              }}
            >
              <span>{t("resource.tab.closeToRight")}</span>
            </MenuItem>
            <MenuItem
              className="szh-menu__item--danger"
              disabled={!canCloseAny}
              onClick={() => {
                onCloseTab(contextTab.id);
              }}
            >
              <AiOutlineClose className="text-sm text-danger" />
              <span className="text-danger">{t("resource.tab.close")}</span>
            </MenuItem>
          </>
        )}
      </ControlledMenu>
    </div>
  );
};

export default React.memo(ResourceTabBar);
