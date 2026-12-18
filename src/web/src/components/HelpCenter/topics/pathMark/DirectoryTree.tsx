"use client";

import { useTranslation } from "react-i18next";
import { AiOutlineFile, AiOutlineFolder } from "react-icons/ai";

export type TreeMarkType = "resource" | "property" | "mediaLibrary";

export interface TreeLine {
  depth: number;
  /** i18n key under helpCenter.pathMark.node.* for localizable folder names. */
  nameKey?: string;
  /** Literal name (file names such as movie.mkv that need no translation). */
  literal?: string;
  kind: "dir" | "file";
  /** Highlights the line with the mark type's color and shows a badge. */
  mark?: TreeMarkType;
  /** i18n key of the badge text; defaults to the mark type name. */
  badgeKey?: string;
  /** Dim the line (context-only entries such as "…"). */
  muted?: boolean;
}

export const markTypeColors: Record<TreeMarkType, string> = {
  resource: "bg-[var(--bk-success)]",
  property: "bg-[var(--bk-warning)]",
  mediaLibrary: "bg-[var(--bk-violet)]",
};

const markStyles: Record<TreeMarkType, { line: string; badge: string }> = {
  resource: {
    line: "bg-[var(--bk-success)]/5",
    badge: "bg-[var(--bk-success)]/10 text-[var(--bk-success)]",
  },
  property: {
    line: "bg-[var(--bk-warning)]/5",
    badge: "bg-[var(--bk-warning)]/10 text-[var(--bk-warning)]",
  },
  mediaLibrary: {
    line: "bg-[var(--bk-violet)]/5",
    badge: "bg-[var(--bk-violet)]/10 text-[var(--bk-violet)]",
  },
};

const defaultBadgeKeys: Record<TreeMarkType, string> = {
  resource: "helpCenter.pathMark.badge.resource",
  property: "helpCenter.pathMark.badge.property",
  mediaLibrary: "helpCenter.pathMark.badge.mediaLibrary",
};

/**
 * Renders a sample directory tree with mark highlights. Shared by the
 * "what is it" diagram and every example card so trees look identical
 * everywhere.
 */
const DirectoryTree = ({ lines, className }: { lines: TreeLine[]; className?: string }) => {
  const { t } = useTranslation();

  return (
    <div
      className={`flex flex-col gap-0.5 rounded-lg bg-[var(--bk-bg)] border border-[var(--bk-line)] p-2 text-sm font-mono ${className ?? ""}`}
    >
      {lines.map((line, index) => {
        const style = line.mark ? markStyles[line.mark] : undefined;
        const name = line.nameKey ? t(line.nameKey) : (line.literal ?? "");
        const badgeText = line.mark
          ? t(line.badgeKey ?? defaultBadgeKeys[line.mark])
          : line.badgeKey
            ? t(line.badgeKey)
            : undefined;

        return (
          <div
            key={index}
            className={`flex items-center gap-x-1.5 gap-y-1 flex-wrap rounded px-1.5 py-1 min-w-0 ${style?.line ?? ""} ${
              line.muted ? "text-[var(--bk-muted)]" : "text-[var(--bk-text)]"
            }`}
            style={{ marginLeft: line.depth * 14 }}
          >
            {line.kind === "dir" ? (
              <AiOutlineFolder className="shrink-0 text-[var(--bk-warning)]" />
            ) : (
              <AiOutlineFile className="shrink-0 text-[var(--bk-muted)]" />
            )}
            <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
            {badgeText && (
              <span
                className={`max-w-full [overflow-wrap:anywhere] rounded px-1.5 py-0.5 text-xs font-sans ${
                  style?.badge ?? "bg-[var(--bk-raised)] text-[var(--bk-text)]"
                }`}
              >
                {badgeText}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};

DirectoryTree.displayName = "DirectoryTree";

export default DirectoryTree;
