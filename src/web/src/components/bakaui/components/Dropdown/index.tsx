import type { DropdownProps } from "@heroui/react";

import {
  Dropdown as HeroDropdown,
  DropdownTrigger,
  DropdownMenu,
  DropdownItem,
} from "@heroui/react";

import { menuSlots } from "../../menuSlots";

function Dropdown({ classNames, ...props }: DropdownProps) {
  return (
    <HeroDropdown data-react-aria-top-layer="true" {...props} classNames={menuSlots(classNames)} />
  );
}

export { Dropdown, DropdownTrigger, DropdownMenu, DropdownItem };
