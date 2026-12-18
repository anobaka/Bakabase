import type { ReactElement, ReactNode } from "react";

import {
  Popover as HeroPopover,
  PopoverContent,
  PopoverTrigger,
  Tooltip as HeroTooltip,
} from "@heroui/react";

import { useFloatHost } from "./overlay";

export interface PopoverProps {
  label: string;
  /** Use a focusable control that forwards events and its ref. */
  trigger: ReactElement;
  children: ReactNode;
}

export function Popover({ label, trigger, children }: PopoverProps) {
  const portal = useFloatHost();

  if (!portal) return trigger;

  return (
    <HeroPopover
      disableAnimation
      classNames={{ base: "bk-float", content: "bk-popover" }}
      offset={8}
      placement="bottom-start"
      portalContainer={portal}
      triggerScaleOnOpen={false}
    >
      <PopoverTrigger>{trigger}</PopoverTrigger>
      <PopoverContent aria-label={label}>{children}</PopoverContent>
    </HeroPopover>
  );
}

export interface TooltipProps {
  content: string;
  children: ReactElement;
}

export function Tooltip({ content, children }: TooltipProps) {
  const portal = useFloatHost();

  if (!portal) return children;

  return (
    <HeroTooltip
      disableAnimation
      classNames={{ base: "bk-float", content: "bk-tooltip" }}
      closeDelay={60}
      content={content}
      delay={300}
      portalContainer={portal}
    >
      {children}
    </HeroTooltip>
  );
}
