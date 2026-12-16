"use client";

import type { ChangelogModalOptions } from "./ChangelogModal";

import React from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineFileText } from "react-icons/ai";

import { ChangelogModal } from "./ChangelogModal";

import { Button, Tooltip } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";

export { ChangelogBrowser } from "./ChangelogBrowser";
export { ChangelogMarkdown, ChangelogViewer, RELEASES_URL } from "./ChangelogViewer";
export { ChangelogModal };
export type { ChangelogModalProps, ChangelogModalOptions } from "./ChangelogModal";

/** Opens a version's notes — or a whole update's worth of notes — in a modal. */
export const useChangelogModal = () => {
  const { createPortal } = useBakabaseContext();

  return (version?: string, options?: ChangelogModalOptions) => {
    createPortal(ChangelogModal, { ...options, version, defaultVisible: true });
  };
};

interface ChangelogButtonProps {
  version?: string;
  /** See ChangelogModalOptions.from. */
  from?: string;
  /** Icon-only, for the sidebar where a label does not fit. */
  isIconOnly?: boolean;
  size?: "sm" | "md";
  className?: string;
}

/**
 * The "what changed" affordance that sits next to every update action, so a user is
 * never asked to install a version they cannot read about first.
 */
export const ChangelogButton = ({
  version,
  from,
  isIconOnly,
  size = "sm",
  className,
}: ChangelogButtonProps) => {
  const { t } = useTranslation();
  const showChangelog = useChangelogModal();
  const label = t<string>("changelog.view");

  const button = (
    <Button
      aria-label={label}
      className={className}
      color="secondary"
      isIconOnly={isIconOnly}
      size={size}
      variant="light"
      onPress={() => showChangelog(version, { from })}
    >
      <AiOutlineFileText className="text-base" />
      {!isIconOnly && label}
    </Button>
  );

  return isIconOnly ? (
    <Tooltip content={label} placement="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
};
