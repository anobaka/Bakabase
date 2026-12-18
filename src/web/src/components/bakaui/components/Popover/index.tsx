"use client";

import type { PopoverProps as NextUIPopoverProps } from "@heroui/react";
import type { BakaDensity, BakaTheme } from "@/components/bakaui-next/provider";

import { forwardRef } from "react";
import {
  Popover as HeroPopover,
  PopoverContent as HeroPopoverContent,
  PopoverTrigger as HeroPopoverTrigger,
} from "@heroui/react";

interface PopoverProps extends Omit<NextUIPopoverProps, "ref"> {
  trigger: any;
  children: any;
  visible?: boolean;
  onVisibleChange?: (visible: boolean) => void;
  closeMode?: ("mask" | "esc")[];
  "data-bk-theme"?: BakaTheme | "app";
  "data-bk-density"?: BakaDensity;
}

const PopoverComponent = forwardRef<HTMLDivElement, PopoverProps>(
  (
    {
      trigger,
      children,
      visible,
      closeMode = ["esc", "mask"],
      onVisibleChange,
      onOpenChange,
      classNames,
      "data-bk-theme": theme = "app",
      "data-bk-density": density = "standard",
      ...otherProps
    },
    ref,
  ) => {
    return (
      <HeroPopover
        isKeyboardDismissDisabled={!closeMode?.includes("esc")}
        isOpen={visible}
        shouldCloseOnBlur={false}
        {...(!closeMode?.includes("mask") ? { shouldCloseOnInteractOutside: () => false } : {})}
        classNames={{
          ...classNames,
          base: ["bk-root bk-workspace bk-popover", classNames?.base],
        }}
        onOpenChange={(isOpen) => {
          onOpenChange?.(isOpen);
          onVisibleChange?.(isOpen);
        }}
        {...otherProps}
        ref={ref}
      >
        <HeroPopoverTrigger>{trigger}</HeroPopoverTrigger>
        {/* HeroUI forwards data attributes to the dialog base, but className
            to its content slot. Keep the token root on the base as well. */}
        <HeroPopoverContent
          className="bk-float"
          data-bk-density={density}
          data-bk-host=""
          data-bk-theme={theme}
        >
          {children}
        </HeroPopoverContent>
      </HeroPopover>
    );
  },
);

PopoverComponent.displayName = "Popover";

export default PopoverComponent;
