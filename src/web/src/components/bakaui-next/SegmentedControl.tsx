import type { ReactNode } from "react";

import { clsx } from "clsx";

import { Button } from "./base";

export interface SegmentedControlProps<T extends string | number | boolean> {
  label: string;
  className?: string;
  options: readonly { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onValueChange: (value: T) => void;
}

/** One choice from a short set, retaining the caller's original value type. */
export function SegmentedControl<T extends string | number | boolean>({
  label,
  className,
  options,
  value,
  onValueChange,
}: SegmentedControlProps<T>) {
  return (
    <div aria-label={label} className={clsx("bk-segments", className)} role="group">
      {options.map((option) => (
        <Button
          key={typeof option.value + "-" + String(option.value)}
          aria-pressed={value === option.value}
          intent="ghost"
          isDisabled={option.disabled}
          size="sm"
          onPress={() => onValueChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
