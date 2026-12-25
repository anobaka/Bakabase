"use client";

import type { SearchFormOrderModel } from "@/pages/resource/models";

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useUpdateEffect } from "react-use";
import { FaSortAmountDownAlt, FaSortAmountUpAlt } from "react-icons/fa";
import {
  MdOutlineCreateNewFolder,
  MdEditNote,
  MdSortByAlpha,
  MdLibraryAdd,
  MdPlayCircleOutline,
  MdThumbUpOffAlt,
} from "react-icons/md";
import { AiOutlineRadarChart } from "react-icons/ai";
import { LuSparkles } from "react-icons/lu";

import { resourceSearchSortableProperties, ResourceSearchSortableProperty } from "@/sdk/constants";
import { Button, ButtonGroup, Select, Tooltip } from "@/components/bakaui";

const sortPropertyIcons: Record<ResourceSearchSortableProperty, React.ReactNode> = {
  [ResourceSearchSortableProperty.FileCreateDt]: <MdOutlineCreateNewFolder className="text-base" />,
  [ResourceSearchSortableProperty.FileModifyDt]: <MdEditNote className="text-base" />,
  [ResourceSearchSortableProperty.Filename]: <MdSortByAlpha className="text-base" />,
  [ResourceSearchSortableProperty.AddDt]: <MdLibraryAdd className="text-base" />,
  [ResourceSearchSortableProperty.PlayedAt]: <MdPlayCircleOutline className="text-base" />,
  [ResourceSearchSortableProperty.HealthScore]: <AiOutlineRadarChart className="text-base" />,
  [ResourceSearchSortableProperty.LikeCount]: <MdThumbUpOffAlt className="text-base" />,
  [ResourceSearchSortableProperty.PreferenceScore]: <LuSparkles className="text-base" />,
};

interface IProps extends React.ComponentPropsWithoutRef<any> {
  value?: SearchFormOrderModel[];
  onChange?: (value: SearchFormOrderModel[]) => any;
}
const OrderSelector = ({ value: propsValue, onChange, ...otherProps }: IProps) => {
  const { t } = useTranslation();

  const [value, setValue] = useState<SearchFormOrderModel[] | undefined>(propsValue);

  useUpdateEffect(() => {
    setValue(propsValue);
  }, [propsValue]);

  const propertyDataSource = useMemo(
    () =>
      resourceSearchSortableProperties.map((x) => ({
        label: (
          <div className="flex items-center gap-2">
            {sortPropertyIcons[x.value]}
            <span>{t<string>(`ResourceSearchSortableProperty.${x.label}`)}</span>
          </div>
        ),
        value: x.value.toString(),
        textValue: t<string>(`ResourceSearchSortableProperty.${x.label}`),
      })),
    [t],
  );

  const fallbackProperty = resourceSearchSortableProperties[0]?.value ?? 0;
  const current = (value && value.length > 0 ? value[0] : undefined) as
    | SearchFormOrderModel
    | undefined;
  const currentProperty = (current?.property ?? fallbackProperty) as ResourceSearchSortableProperty;
  const currentAsc = current?.asc ?? false;

  const commit = (next: SearchFormOrderModel[]) => {
    setValue(next);
    onChange?.(next);
  };

  return (
    <div
      className={`flex min-w-0 items-center gap-2 ${otherProps?.className ?? ""}`.trim()}
      style={otherProps?.style}
    >
      <Select
        aria-label={t<string>("resource.order.label")}
        classNames={{
          trigger: "resource-order-trigger",
          value: "resource-order-value",
        }}
        className="min-w-0 flex-1"
        dataSource={propertyDataSource}
        placeholder={t<string>("resource.order.placeholder")}
        renderValue={(items) => {
          const selected = items[0];

          if (!selected?.data) return null;
          const data = selected.data as { value: string; textValue: string };
          const prop = parseInt(data.value, 10) as ResourceSearchSortableProperty;

          return (
            <div className="flex items-center gap-2">
              {sortPropertyIcons[prop]}
              <span>{data.textValue}</span>
            </div>
          );
        }}
        selectedKeys={[currentProperty.toString()]}
        selectionMode={"single"}
        size={"sm"}
        onSelectionChange={(keys) => {
          const first = Array.from((keys as Set<string>) || [])[0];
          const property = parseInt(first as string, 10);

          if (Number.isNaN(property)) {
            return;
          }
          commit([
            {
              property: property as ResourceSearchSortableProperty,
              asc: currentAsc,
            },
          ]);
        }}
        {...(() => {
          const { className, style, ...rest } = otherProps as any;

          return rest;
        })()}
      />
      <ButtonGroup className="resource-order-direction shrink-0">
        <Tooltip content={t<string>("resource.order.asc")}>
          <Button
            isIconOnly
            aria-label={t("resource.order.asc")}
            aria-pressed={currentAsc}
            color={currentAsc ? "primary" : "default"}
            size={"sm"}
            variant={currentAsc ? "flat" : "light"}
            onPress={() =>
              commit([
                {
                  property: currentProperty,
                  asc: true,
                },
              ])
            }
          >
            <FaSortAmountUpAlt className={"text-base"} />
          </Button>
        </Tooltip>
        <Tooltip content={t<string>("resource.order.desc")}>
          <Button
            isIconOnly
            aria-label={t("resource.order.desc")}
            aria-pressed={!currentAsc}
            color={!currentAsc ? "primary" : "default"}
            size={"sm"}
            variant={!currentAsc ? "flat" : "light"}
            onPress={() =>
              commit([
                {
                  property: currentProperty,
                  asc: false,
                },
              ])
            }
          >
            <FaSortAmountDownAlt className={"text-base"} />
          </Button>
        </Tooltip>
      </ButtonGroup>
    </div>
  );
};

OrderSelector.displayName = "OrderSelector";

export default OrderSelector;
