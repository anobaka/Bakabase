"use client";

import type { PopoverProps as NextUIPopoverProps } from "@heroui/react";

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
        onOpenChange={(isOpen) => {
          onOpenChange?.(isOpen);
          onVisibleChange?.(isOpen);
        }}
        data-bk-density="standard"
        data-bk-host=""
        data-bk-theme="app"
        {...otherProps}
        ref={ref}
      >
        <HeroPopoverTrigger>{trigger}</HeroPopoverTrigger>
        <HeroPopoverContent className="bk-root bk-workspace bk-float">
          {children}
        </HeroPopoverContent>
      </HeroPopover>
    );
  },
);

PopoverComponent.displayName = "Popover";

export default PopoverComponent;
