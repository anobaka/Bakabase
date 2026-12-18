import type { AriaAttributes, AriaRole, KeyboardEventHandler, ReactNode } from "react";
import type { ButtonProps as HeroButtonProps } from "@heroui/react";

import { forwardRef } from "react";
import {
  Button as HeroButton,
  Checkbox as HeroCheckbox,
  Input as HeroInput,
  Switch as HeroSwitch,
  Progress as HeroProgress,
  Radio as HeroRadio,
  RadioGroup as HeroRadios,
} from "@heroui/react";
import { clsx } from "clsx";
import "./base.css";

export interface ButtonProps extends AriaAttributes {
  intent?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  iconOnly?: boolean;
  startContent?: ReactNode;
  endContent?: ReactNode;
  role?: AriaRole;
  tabIndex?: number;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
  children: ReactNode;
  isDisabled?: boolean;
  isLoading?: boolean;
  onPress?: HeroButtonProps["onPress"];
  type?: "button" | "submit" | "reset";
  id?: string;
  className?: string;
  title?: string;
  autoFocus?: boolean;
}

// HeroUI triggers clone children with handlers and refs. Keep both on the
// real button. The cut corners belong to the paint layer, not the focus ring.
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    intent = "secondary",
    size = "md",
    iconOnly = false,
    type = "button",
    className,
    isLoading,
    ...other
  },
  ref,
) {
  return (
    <HeroButton
      {...other}
      ref={ref}
      disableAnimation
      disableRipple
      aria-busy={isLoading || other["aria-busy"]}
      className={clsx("bk-btn", className)}
      data-bk-icon={iconOnly || undefined}
      data-bk-intent={intent}
      data-bk-size={size}
      isIconOnly={iconOnly}
      isLoading={isLoading}
      spinner={<span aria-hidden="true" className="bk-spin" />}
      type={type}
    />
  );
});

export interface InputProps extends AriaAttributes {
  label?: string;
  value?: string;
  defaultValue?: string;
  onValueChange?: (text: string) => void;
  placeholder?: string;
  type?: "text" | "search" | "password" | "email" | "url" | "number";
  min?: number;
  max?: number;
  step?: number;
  name?: string;
  id?: string;
  className?: string;
  description?: string;
  errorMessage?: string;
  startContent?: ReactNode;
  isDisabled?: boolean;
  isRequired?: boolean;
  isReadOnly?: boolean;
  isClearable?: boolean;
  onClear?: () => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  endContent?: ReactNode;
  role?: AriaRole;
  autoComplete?: string;
}
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { className, errorMessage, ...props },
  ref,
) {
  return (
    <HeroInput
      {...props}
      ref={ref}
      disableAnimation
      classNames={{
        base: clsx("bk-field", className),
        label: "bk-label",
        mainWrapper: "bk-main-field",
        inputWrapper: "bk-control",
        innerWrapper: "bk-inside",
        input: "bk-value",
        clearButton: "bk-clear",
        helperWrapper: "bk-help",
        description: "bk-description",
        errorMessage: "bk-error",
      }}
      errorMessage={errorMessage}
      isInvalid={Boolean(errorMessage)}
      labelPlacement="outside-top"
      validationBehavior="aria"
    />
  );
});

export interface ToggleProps extends AriaAttributes {
  children?: ReactNode;
  isSelected?: boolean;
  defaultSelected?: boolean;
  isDisabled?: boolean;
  onValueChange?: (value: boolean) => void;
  name?: string;
  className?: string;
}
export const Checkbox = forwardRef<HTMLInputElement, ToggleProps & { isIndeterminate?: boolean }>(
  function Checkbox({ className, ...props }, ref) {
    return (
      <HeroCheckbox
        {...props}
        ref={ref}
        disableAnimation
        classNames={{
          base: clsx("bk-toggle bk-checkbox", className),
          hiddenInput: "bk-native",
          wrapper: "bk-check-box",
          icon: "bk-check-icon",
          label: "bk-option-label",
        }}
      />
    );
  },
);
export function Switch({ className, ...props }: ToggleProps) {
  return (
    <HeroSwitch
      {...props}
      disableAnimation
      classNames={{
        base: clsx("bk-toggle bk-switch", className),
        hiddenInput: "bk-native",
        wrapper: "bk-switch-track",
        thumb: "bk-knob",
        label: "bk-option-label",
      }}
    />
  );
}

export interface RadioGroupProps {
  label: string;
  options: { label: string; value: string; disabled?: boolean }[];
  value: string;
  onValueChange: (value: string) => void;
  orientation?: "horizontal" | "vertical";
  isDisabled?: boolean;
}
export function RadioGroup({ options, orientation = "vertical", ...props }: RadioGroupProps) {
  return (
    <HeroRadios
      {...props}
      disableAnimation
      classNames={{
        base: "bk-radio-group",
        label: "bk-label",
        wrapper: clsx("bk-radio-list", orientation === "horizontal" && "bk-row-radios"),
      }}
      orientation={orientation}
    >
      {options.map((o) => (
        <HeroRadio
          key={o.value}
          classNames={{
            base: "bk-radio bk-toggle",
            hiddenInput: "bk-native",
            wrapper: "bk-radio-ring",
            control: "bk-radio-dot",
            labelWrapper: "bk-radio-text",
            label: "bk-option-label",
          }}
          isDisabled={o.disabled}
          value={o.value}
        >
          {o.label}
        </HeroRadio>
      ))}
    </HeroRadios>
  );
}

export interface ChipProps {
  tone?: "neutral" | "accent" | "violet" | "success" | "warning" | "danger";
  children: ReactNode;
  className?: string;
}
// A status annotation has no selection or dismissal behavior.
export function Chip({ tone = "neutral", children, className }: ChipProps) {
  return (
    <span className={clsx("bk-chip", className)} data-bk-tone={tone}>
      {children}
    </span>
  );
}

export interface ProgressProps {
  value: number;
  "aria-label": string;
  className?: string;
}
export function Progress({ className, ...props }: ProgressProps) {
  return (
    <HeroProgress
      {...props}
      disableAnimation
      classNames={{
        base: clsx("bk-progress", className),
        track: "bk-progress-track",
        indicator: "bk-progress-fill",
      }}
    />
  );
}
