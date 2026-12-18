import type { AutocompleteProps } from "@heroui/react";

import { Autocomplete as HeroAutocomplete, AutocompleteItem } from "@heroui/react";
import { forwardRef } from "react";

import { menuPopover } from "../../menuSlots";

// Preserve the generic option signature as well as direct refs to the input.
const Autocomplete = forwardRef<HTMLInputElement, AutocompleteProps>(
  ({ popoverProps, ...props }, ref) => (
    <HeroAutocomplete {...props} ref={ref} popoverProps={menuPopover(popoverProps)} />
  ),
) as typeof HeroAutocomplete;

export { Autocomplete, AutocompleteItem };
