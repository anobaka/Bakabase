"use client";

import type { ComponentProps, ReactNode } from "react";

import React, { useRef, useState } from "react";
import { ControlledMenu } from "@szhsin/react-menu";
import { useTranslation } from "react-i18next";

import ContextMenuItems from "../ContextMenuItems";

import "./index.css";

type Props = Partial<ComponentProps<typeof ContextMenuItems>> & {
  children: ReactNode;
  disabled?: boolean;
  /** Accessible resource display name when `contextResource` is resolved lazily on open. */
  resourceDisplayName?: string;
  /**
   * Lazy resolver for ContextMenuItems props (used by virtualized ResourceCards so selection
   * arrays and callbacks are only computed when the user actually opens the context menu).
   */
  resolveItemsProps?: () => ComponentProps<typeof ContextMenuItems>;
};

const firstItem = { position: "first" as const };

const ResourceContextMenu = React.memo(function ResourceContextMenu({
  children,
  disabled,
  resourceDisplayName,
  resolveItemsProps,
  ...items
}: Props) {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [menuHost, setMenuHost] = useState<HTMLElement | null>(null);
  // Preserve lazy mounting: most cards never have their menu opened.
  const [everOpened, setEverOpened] = useState(false);
  const [openVersion, setOpenVersion] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [anchorPoint, setAnchorPoint] = useState({ x: 0, y: 0 });

  const openMenu = (point: { x: number; y: number }, fromKeyboard: boolean) => {
    if (disabled) return;
    // A dialog contains focus. Keep menus in the nearest dialog so acquiring focus does not immediately close them.
    setMenuHost(triggerRef.current?.closest<HTMLElement>('dialog, [role="dialog"]') ?? null);
    setAnchorPoint(point);
    setKeyboard(fromKeyboard);
    setEverOpened(true);
    setOpenVersion((v) => v + 1);
    setOpen(true);
  };

  const openFromKeyboard = () => {
    const bounds = triggerRef.current!.getBoundingClientRect();

    openMenu({ x: bounds.left + 12, y: bounds.top + 12 }, true);
  };

  const resolvedItems: ComponentProps<typeof ContextMenuItems> | undefined = everOpened
    ? resolveItemsProps
      ? resolveItemsProps()
      : (items as ComponentProps<typeof ContextMenuItems>)
    : undefined;

  // openVersion ensures resolveItemsProps() re-reads fresh selection/entity state on every open.
  void openVersion;

  return (
    // A focusable card group keeps its nested links/buttons accessible; a button role would hide them.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={triggerRef}
      aria-keyshortcuts="Shift+F10"
      aria-label={t("resource.contextMenu.trigger", {
        name:
          resourceDisplayName ||
          items.contextResource?.displayName ||
          t("resource.contextMenu.title"),
      })}
      className="resource-context-menu-trigger"
      role="group"
      tabIndex={disabled ? -1 : 0}
      onContextMenu={(event) => {
        if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.clientX === 0 && event.clientY === 0) openFromKeyboard();
        else openMenu({ x: event.clientX, y: event.clientY }, false);
      }}
      onKeyDown={(event) => {
        // The trigger still owns focus until the menu's first item mounts.
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
          return;
        }
        if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
        event.preventDefault();
        event.stopPropagation();
        openFromKeyboard();
      }}
    >
      {children}
      <ControlledMenu
        portal={menuHost ? { target: menuHost } : true}
        anchorPoint={anchorPoint}
        containerProps={{
          onKeyDown: (event) => {
            if (event.key === "Escape") event.stopPropagation();
          },
        }}
        boundingBoxPadding="8"
        direction="right"
        menuClassName="resource-context-menu"
        menuItemFocus={keyboard ? firstItem : undefined}
        overflow="auto"
        state={open ? "open" : "closed"}
        submenuCloseDelay={180}
        submenuOpenDelay={120}
        viewScroll="close"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onClose={(event) => {
          setOpen(false);
          if (event.key === "Escape") triggerRef.current?.focus({ preventScroll: true });
        }}
      >
        {everOpened && resolvedItems && <ContextMenuItems {...resolvedItems} />}
      </ControlledMenu>
    </div>
  );
});

ResourceContextMenu.displayName = "ResourceContextMenu";

export default ResourceContextMenu;
