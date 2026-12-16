"use client";

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { extensionGroupName } from "@/components/ExtensionGroupSelect/displayName";
import BApi from "@/sdk/BApi";
import { Select } from "@/components/bakaui";

type ExtensionGroup = {
  id: number;
  name: string;
};

type Props = {
  groups?: ExtensionGroup[];
  value?: number[];
  onSelectionChange?: (ids: number[]) => void;
  size?: "sm" | "md" | "lg";
  className?: string;
};
const ExtensionGroupSelect = ({
  value = [],
  onSelectionChange,
  size,
  className,
  groups,
}: Props) => {
  const { t } = useTranslation();
  const [extensionGroups, setExtensionGroups] = useState<ExtensionGroup[]>([]);

  useEffect(() => {
    if (groups) return;
    BApi.extensionGroup.getAllExtensionGroups().then((res) => {
      setExtensionGroups(res.data ?? []);
    });
  }, [groups]);

  return (
    <Select
      className={className}
      dataSource={(groups ?? extensionGroups).map((l) => ({
        label: extensionGroupName(l.name, t),
        value: l.id.toString(),
      }))}
      label={t<string>("extensionGroupSelect.label")}
      listboxProps={{ emptyContent: t<string>("extensionGroupSelect.empty") }}
      placeholder={t<string>("extensionGroupSelect.placeholder")}
      selectedKeys={(value ?? []).map((x) => x.toString())}
      selectionMode={"multiple"}
      size={size}
      onSelectionChange={(keys) => {
        onSelectionChange?.(Array.from(keys).map((k) => parseInt(k as string, 10)));
      }}
    />
  );
};

ExtensionGroupSelect.displayName = "ExtensionGroupSelect";

export default ExtensionGroupSelect;
