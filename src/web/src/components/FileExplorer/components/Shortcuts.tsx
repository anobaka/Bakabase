"use client";

import type { FileExplorerEntryProps } from "../FileExplorerEntry";

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { RiKeyboardLine } from "react-icons/ri";

import { FileSystemTreeEntryCapabilityMap } from "../models";

import { Kbd, Button, Modal, Tooltip } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { buildLogger } from "@/components/utils";
import {
  deleteShortcutLabel,
  primaryModifierLabel,
  primaryShortcutLabel,
  shiftModifierLabel,
} from "@/core/keyboard";

type Props = Pick<FileExplorerEntryProps, "capabilities" | "expandable"> & {
  className?: string;
};

const log = buildLogger("Shortcuts");

const Shortcuts = ({ capabilities, className, expandable }: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  log("shortcuts for capabilities", capabilities);

  const shortcuts = useMemo(() => {
    const result: { label: string; shortcut: string }[] = [];

    // Add capability-based shortcuts
    if (capabilities && capabilities.length > 0) {
      capabilities.forEach((c) => {
        const def = FileSystemTreeEntryCapabilityMap[c];
        const shortcut = def?.shortcut;

        if (shortcut) {
          result.push({
            label: t<string>(def.nameI18NKey),
            shortcut:
              shortcut.key === "Delete"
                ? deleteShortcutLabel()
                : t<string>(shortcut.nameI18nKey, {
                    primary: primaryModifierLabel(),
                    shift: shiftModifierLabel(),
                  }),
          });
        }
      });
    }

    if (expandable) {
      result.push(
        { label: t("fileExplorer.shortcut.expandOrChild"), shortcut: "→" },
        { label: t("fileExplorer.shortcut.collapseOrParent"), shortcut: "←" },
      );
    }

    // Add navigation shortcuts (always available)
    result.push(
      { label: t<string>("fileExplorer.shortcut.selectPrevious"), shortcut: "↑" },
      { label: t<string>("fileExplorer.shortcut.selectNext"), shortcut: "↓" },
      { label: t<string>("fileExplorer.shortcut.enterDirectory"), shortcut: "Enter" },
      { label: t<string>("fileExplorer.shortcut.selectAll"), shortcut: primaryShortcutLabel("A") },
      { label: t<string>("fileExplorer.shortcut.copy"), shortcut: primaryShortcutLabel("C") },
      { label: t<string>("fileExplorer.shortcut.cut"), shortcut: primaryShortcutLabel("X") },
      { label: t<string>("fileExplorer.shortcut.pasteMove"), shortcut: primaryShortcutLabel("V") },
    );

    return result;
  }, [capabilities, expandable, t]);

  const openModal = () => {
    createPortal(Modal, {
      defaultVisible: true,
      size: "lg",
      title: t<string>("fileExplorer.label.shortcuts"),
      footer: { actions: ["cancel"] },
      children: (
        <div className="grid grid-cols-2 gap-x-8 gap-y-2">
          {shortcuts.map((s, idx) => (
            <div key={idx} className="flex items-center justify-between">
              <div className="text-sm">{s.label}</div>
              <Kbd>{s.shortcut}</Kbd>
            </div>
          ))}
        </div>
      ),
    });
  };

  return (
    <Tooltip content={t<string>("fileExplorer.label.shortcuts")}>
      <Button
        isIconOnly
        aria-label={t<string>("fileExplorer.label.shortcuts")}
        className={className}
        radius={"none"}
        size={"sm"}
        variant={"light"}
        onPress={openModal}
      >
        <RiKeyboardLine className={"text-base"} />
      </Button>
    </Tooltip>
  );
};

Shortcuts.displayName = "Shortcuts";

export default Shortcuts;
