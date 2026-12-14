import type { PropertyKey, PropertyRow } from "./scopeOrder";

import { useTranslation } from "react-i18next";
import { SelectItem } from "@heroui/react";

import { keyOf } from "./scopeOrder";

import { Select } from "@/components/bakaui";
import PropertyPoolIcon from "@/components/Property/components/PropertyPoolIcon";
import PropertyTypeIcon from "@/components/Property/components/PropertyTypeIcon";
import { PropertyPool, PropertyType } from "@/sdk/constants";

type Props = {
  rows: PropertyRow[];
  selected: PropertyRow;
  disabled: boolean;
  onSelect: (property: PropertyKey) => void;
};

function Label({ row }: { row: PropertyRow }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <PropertyPoolIcon pool={row.pool} />
      <PropertyTypeIcon textVariant="tooltip" type={row.property.type} />
      <span className="truncate">{row.property.name || `#${row.id}`}</span>
    </span>
  );
}

export default function PropertyPicker({ rows, selected, disabled, onSelect }: Props) {
  const { t } = useTranslation();

  return (
    <Select
      disallowEmptySelection
      aria-label={t<string>("common.label.property")}
      className="w-full sm:w-60"
      isDisabled={disabled}
      renderValue={() => <Label row={selected} />}
      selectedKeys={[keyOf(selected)]}
      size="sm"
      onSelectionChange={(keys) => {
        const next = rows.find((row) => keys !== "all" && keys.has(keyOf(row)));

        if (next) onSelect({ pool: next.pool, id: next.id });
      }}
    >
      {rows.map((row) => {
        const name = row.property.name || `#${row.id}`;

        return (
          <SelectItem
            key={keyOf(row)}
            aria-label={`${name} · ${t<string>(`PropertyPool.${PropertyPool[row.pool]}`)} · ${t<string>(`PropertyType.${PropertyType[row.property.type]}`)}`}
            textValue={name}
          >
            <Label row={row} />
          </SelectItem>
        );
      })}
    </Select>
  );
}
