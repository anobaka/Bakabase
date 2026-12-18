import { Select as HeroSelect, SelectItem } from "@heroui/react";
import { LuCheck, LuX } from "react-icons/lu";

import { Button } from "../base";
import { useBakaUI } from "../provider";

import { useFloatHost } from "./overlay";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectCommon {
  label: string;
  options: readonly SelectOption[];
  placeholder?: string;
  isRequired?: boolean;
  description?: string;
  isDisabled?: boolean;
  clearable?: boolean;
  error?: string;
}

export type SelectProps = SelectCommon &
  (
    | { multiple?: false; value: string; onValueChange: (value: string) => void }
    | { multiple: true; value: readonly string[]; onValueChange: (value: string[]) => void }
  );

const copy = {
  cn: { placeholder: "请选择", clear: "清空", empty: "暂无选项" },
  en: { placeholder: "Select an option", clear: "Clear", empty: "No options" },
};

/** An empty string is the single-selection sentinel. Keys never leave this adapter. */
export function Select(props: SelectProps) {
  const { locale } = useBakaUI();
  const portal = useFloatHost();
  const words = copy[locale];
  const { label, options, error, isDisabled, clearable, placeholder } = props;
  const selected = props.multiple ? props.value : props.value ? [props.value] : [];
  const entries = options.filter((o) => o.value !== "");
  const disabled = entries.filter((o) => o.disabled).map((o) => o.value);
  const update = (values: string[]) => {
    if (props.multiple) props.onValueChange(values);
    else props.onValueChange(values[0] ?? "");
  };

  return (
    <div className="bk-select-row">
      <HeroSelect
        disableAnimation
        disableSelectorIconRotation
        classNames={{
          base: "bk-select",
          label: "bk-select-label",
          trigger: "bk-select-trigger",
          mainWrapper: "bk-select-main",
          innerWrapper: "bk-select-inner",
          value: "bk-select-value",
          selectorIcon: "bk-select-chevron",
          description: "bk-description",
          errorMessage: "bk-select-error",
          helperWrapper: "bk-select-helper",
          listboxWrapper: "bk-select-scroll",
        }}
        description={props.description}
        disabledKeys={disabled}
        disallowEmptySelection={!clearable && !props.multiple}
        errorMessage={error}
        isDisabled={isDisabled || !portal}
        isInvalid={!!error}
        isRequired={props.isRequired}
        isVirtualized={false}
        label={label}
        labelPlacement="outside-top"
        listboxProps={{
          classNames: {
            base: "bk-select-options",
            list: "bk-select-list",
            emptyContent: "bk-select-empty",
          },
          itemClasses: {
            base: "bk-select-option",
            title: "bk-option-title",
            selectedIcon: "bk-option-check",
          },
          // Escape dismisses the list. Only explicit actions clear a selection.
          escapeKeyBehavior: "none",
          emptyContent: words.empty,
        }}
        placeholder={placeholder ?? words.placeholder}
        popoverProps={{
          portalContainer: portal ?? undefined,
          classNames: { base: "bk-float", content: "bk-select-menu" },
        }}
        selectedKeys={selected}
        selectionMode={props.multiple ? "multiple" : "single"}
        showScrollIndicators={false}
        onSelectionChange={(keys) => {
          // Ctrl+A skips unavailable choices.
          update(
            keys === "all"
              ? entries.filter((o) => !o.disabled).map((o) => o.value)
              : Array.from(keys, String),
          );
        }}
      >
        {entries.map((option) => (
          <SelectItem
            key={option.value}
            selectedIcon={({ isSelected }) =>
              isSelected ? <LuCheck aria-hidden size={16} /> : null
            }
            textValue={option.label}
          >
            {option.label}
          </SelectItem>
        ))}
      </HeroSelect>
      {/* HeroUI v2's inline clear affordance has tabIndex -1. Use a real sibling focus target. */}
      {clearable && (
        <Button
          iconOnly
          aria-label={words.clear + " " + label}
          intent="ghost"
          isDisabled={isDisabled || !selected.length}
          onPress={() => update([])}
        >
          <LuX aria-hidden />
        </Button>
      )}
    </div>
  );
}
