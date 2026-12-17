"use client";

import { useId } from "react";
import { useTranslation } from "react-i18next";

import { GroupCombinator } from "../../models";

import { Tooltip } from "@/components/bakaui";

type Props = {
  combinator?: GroupCombinator;
  onToggle?: () => void;
  isReadonly?: boolean;
  isGroupHovered?: boolean;
  onHoverChange?: (hovered: boolean) => void;
};

/**
 * Diagonal-offset Venn diagram icon (A2):
 * - AND: two distinct diagonal-offset circles with only the intersection lens solid filled.
 * - OR:  two diagonal-offset circles both softly filled to represent union.
 */
export const CombinatorIcon = ({
  isAnd,
  className = "",
}: {
  isAnd: boolean;
  className?: string;
}) => {
  const clipId = useId();

  if (isAnd) {
    return (
      <svg
        aria-hidden="true"
        className={className}
        fill="none"
        height="13"
        viewBox="0 0 22 16"
        width="18"
      >
        <defs>
          <clipPath id={clipId}>
            <circle cx="8.2" cy="6.4" r="4.9" />
          </clipPath>
        </defs>
        <circle
          cx="8.2"
          cy="6.4"
          r="4.9"
          stroke="currentColor"
          strokeOpacity="0.78"
          strokeWidth="1.5"
        />
        <circle
          cx="13.8"
          cy="9.6"
          r="4.9"
          stroke="currentColor"
          strokeOpacity="0.78"
          strokeWidth="1.5"
        />
        <circle clipPath={`url(#${clipId})`} cx="13.8" cy="9.6" fill="currentColor" r="4.9" />
      </svg>
    );
  }

  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height="13"
      viewBox="0 0 22 16"
      width="18"
    >
      <circle
        cx="8.2"
        cy="6.4"
        fill="currentColor"
        fillOpacity="0.34"
        r="4.9"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle
        cx="13.8"
        cy="9.6"
        fill="currentColor"
        fillOpacity="0.34"
        r="4.9"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
};

export default function CombinatorToggle({
  combinator,
  onToggle,
  isReadonly = false,
  isGroupHovered = false,
  onHoverChange,
}: Props) {
  const { t } = useTranslation();
  const isAnd = combinator !== GroupCombinator.Or;
  const logicLabel = t<string>(
    isAnd ? "resourceFilter.group.matchAll" : "resourceFilter.group.matchAny",
  );
  const tooltipText = t<string>(
    isAnd ? "resourceFilter.group.matchAllHint" : "resourceFilter.group.matchAnyHint",
  );

  const colorClasses = isAnd
    ? isGroupHovered
      ? "bg-primary border-primary text-primary-foreground scale-110"
      : "bg-primary/15 border-primary/55 text-primary hover:bg-primary hover:border-primary hover:text-primary-foreground"
    : isGroupHovered
      ? "bg-warning border-warning text-warning-foreground scale-110"
      : "bg-warning/15 border-warning/60 text-warning-600 dark:text-warning hover:bg-warning hover:border-warning hover:text-warning-foreground";

  if (isReadonly) {
    return (
      <span
        aria-label={logicLabel}
        className={`inline-flex h-[21px] min-w-[30px] items-center justify-center rounded-full border px-1.5 shadow-sm ring-2 ring-background ${
          isAnd
            ? "border-primary/55 bg-primary/15 text-primary"
            : "border-warning/60 bg-warning/15 text-warning-600 dark:text-warning"
        }`}
        data-combinator={isAnd ? "and" : "or"}
        role="img"
        title={logicLabel}
      >
        <CombinatorIcon isAnd={isAnd} />
        <span className="sr-only">{logicLabel}</span>
      </span>
    );
  }

  return (
    <Tooltip content={tooltipText} delay={250} placement="top">
      <button
        aria-label={t<string>("resourceFilter.group.changeLogic", { logic: logicLabel })}
        className={`inline-flex h-[21px] min-w-[30px] cursor-pointer items-center justify-center rounded-full border px-1.5 shadow-sm ring-2 ring-background transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${colorClasses}`}
        data-combinator={isAnd ? "and" : "or"}
        data-group-hover={isGroupHovered || undefined}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onToggle?.();
        }}
        onMouseEnter={() => onHoverChange?.(true)}
        onMouseLeave={() => onHoverChange?.(false)}
      >
        <CombinatorIcon isAnd={isAnd} />
      </button>
    </Tooltip>
  );
}
