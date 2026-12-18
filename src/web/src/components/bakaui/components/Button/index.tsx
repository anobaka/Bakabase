import type { ButtonProps as NextUIButtonProps } from "@heroui/react";
import type { ReactRef } from "@heroui/react-utils";

import { Button as NextUiButton, ButtonGroup } from "@heroui/react";
import { forwardRef } from "react";

interface ButtonProps extends Omit<NextUIButtonProps, "size" | "ref"> {
  size?: "sm" | "md" | "lg" | "small" | "medium" | "large";
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (props, ref: ReactRef<HTMLButtonElement | null>) => {
    let nSize: NextUIButtonProps["size"];

    if (props.size) {
      switch (props.size) {
        case "sm":
        case "md":
        case "lg":
          nSize = props.size;
          break;
        case "small":
          nSize = "sm";
          break;
        case "medium":
          nSize = "md";
          break;
        case "large":
          nSize = "lg";
          break;
      }
    }

    // Keep the caller's dimensions, ref and press events on the real control.
    const primary = props.color === "primary" && (!props.variant || props.variant === "solid");

    return (
      <NextUiButton
        ref={ref}
        data-bk-action={primary ? "primary" : undefined}
        isDisabled={props.disabled}
        {...props}
        size={nSize}
      />
    );
  },
);

export { Button, ButtonGroup, type ButtonProps };
