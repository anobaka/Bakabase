import type { PopoverProps } from "@heroui/react";

// The public content slot travels with the options into the body portal.
// Keep every caller-provided slot, including arrow and trigger customization.
export function menuSlots(classNames?: PopoverProps["classNames"]): PopoverProps["classNames"] {
  return {
    ...classNames,
    content: ["bk-root bk-workspace bk-menu-layer", classNames?.content],
  };
}

// HeroUI mounts list boxes outside the active dialog. React Aria recognizes
// this marker when it hides modal siblings from assistive technology.
export function menuPopover(props?: Partial<PopoverProps>) {
  return {
    "data-react-aria-top-layer": "true",
    ...props,
    classNames: menuSlots(props?.classNames),
  };
}
