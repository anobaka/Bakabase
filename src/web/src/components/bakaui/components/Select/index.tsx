"use client";

import type { SelectedItems, SelectProps as NextUISelectProps } from "@heroui/react";
import type { Key } from "@react-types/shared";
import type { ReactNode } from "react";

import { Select as HeroSelect, SelectItem as HeroSelectItem } from "@heroui/react";
import { useTranslation } from "react-i18next";

import { menuPopover } from "../../menuSlots";

import { Chip } from "@/components/bakaui";

type Data = {
  label?: any;
  value: Key;
  textValue?: string;
  isDisabled?: boolean;
  description?: string;
};

export interface SelectProps extends Omit<NextUISelectProps, "children"> {
  dataSource?: Data[];
  children?: any;
}
const Select: React.FC<SelectProps> = ({ dataSource, ...props }) => {
  const { t } = useTranslation();

  const isMultiline = props.selectionMode === "multiple";

  // The destructuring default `= []` only applies to `undefined`. Callers
  // sometimes pass `null` explicitly (typed as `Data[] | null` upstream),
  // which would otherwise crash with `null.filter`.
  const safeDataSource = dataSource ?? [];

  // Each item is rendered as <SelectItem key={data.value}>. An item without a
  // usable value produces a keyless node, and react-stately throws
  // "No key found for item" while building the collection, crashing the whole
  // page. Drop such items — an option with no value can't be selected anyway.
  const items = safeDataSource.filter((d) => d != null && d.value != null);

  // console.log(props.selectedKeys, dataSource);
  const baseRenderValue =
    props.renderValue ??
    (isMultiline
      ? (v: SelectedItems<Data>) => {
          // console.log(v);
          if (v.length > 0) {
            return (
              <div className={"flex flex-wrap gap-2"}>
                {v.reduce<ReactNode[]>((s, x, i) => {
                  s.push(
                    <Chip radius={"sm"} size={props.size ?? undefined}>
                      {safeDataSource.find((d) => d.value === x.data?.value)?.label ??
                        t<string>("Unknown label")}
                    </Chip>,
                  );

                  return s;
                }, [])}
              </div>
            );
          }

          return undefined;
        }
      : undefined);

  const renderValue = baseRenderValue as unknown as
    | ((items: SelectedItems<object>) => ReactNode)
    | undefined;

  return (
    <HeroSelect
      // aria-label={'Select'}
      isMultiline={isMultiline}
      items={items}
      renderValue={renderValue}
      {...props}
      popoverProps={menuPopover(props.popoverProps)}
    >
      {props.children ??
        ((data: Data) => {
          return (
            <HeroSelectItem
              key={data.value}
              aria-label={
                data.textValue ??
                (typeof data.label === "string" || typeof data.label === "number"
                  ? String(data.label)
                  : undefined)
              }
              description={data.description}
              textValue={data.textValue ?? data.label?.toString()}
            >
              {data.label}
            </HeroSelectItem>
          );
        })}
    </HeroSelect>
  );
};

Select.displayName = "Select";

export default Select;
