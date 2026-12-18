"use client";

/**
 * QuickSetPropertyConfig - standalone component for configuring
 * which properties appear in the right-click "Quick Set Property" context menu,
 * and their preset values. Used in both the display options modal and the test page.
 */

import type { IProperty } from "@/components/Property/models";

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CloseOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { Button, Switch, Chip } from "@/components/bakaui-next";
import { PropertyPool } from "@/sdk/constants";
import { useResourceApi } from "@/features/management/resourceContext";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PropertySelector from "@/components/PropertySelector";
import PropertyValueRenderer from "@/components/Property/components/PropertyValueRenderer";
import BriefProperty from "@/components/Chips/Property/BriefProperty";
import DragHandle from "@/components/DragHandle";
import PropertyValueEditorModal from "@/components/PropertyValueEditorModal";

// ============================================================================
// Types
// ============================================================================

export type CustomContextMenuItem = {
  property: { pool: number; id: number };
  presetValues: string[];
};

type Props = {
  items: CustomContextMenuItem[];
  onChange: (items: CustomContextMenuItem[]) => void | Promise<void>;
  autoAddRecentPropertyValues?: boolean;
  onAutoAddChange?: (value: boolean) => void | Promise<void>;
};

// ============================================================================
// Sortable Item
// ============================================================================

const SortablePropertyItem = ({
  item,
  property,
  onRemove,
  moveUp,
  moveDown,
  onPresetChange,
  onReloadProperties,
}: {
  item: CustomContextMenuItem;
  property: IProperty | undefined;
  onRemove: () => void;
  moveUp?: () => void;
  moveDown?: () => void;
  onPresetChange: (presetValues: string[]) => void;
  onReloadProperties: () => void;
}) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [editing, setEditing] = useState(false);
  const name = property?.name ?? t<string>("common.label.unknownProperty");
  const presetValues = item.presetValues ?? [];

  const itemId = `${item.property.pool}-${item.property.id}`;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: itemId,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} className="border-b border-divider py-2" style={style}>
      <div className="flex flex-wrap items-center gap-1.5">
        <DragHandle
          {...listeners}
          {...attributes}
          aria-label={t("resource.playOrder.drag", { name })}
        />
        <div className="min-w-0 flex-1">
          {property ? (
            <BriefProperty fields={["pool", "name"]} property={property} />
          ) : (
            <Chip>{name}</Chip>
          )}
          <p className="mt-1 text-xs text-default-500">
            {t("resource.settings.shortcuts.presets", { count: presetValues.length })}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <Button
            iconOnly
            size="sm"
            intent="ghost"
            className="min-w-7 w-7 h-7"
            isDisabled={!moveUp}
            aria-label={t("resource.playOrder.up", { name })}
            onPress={moveUp}
          >
            <ArrowUpOutlined />
          </Button>
          <Button
            iconOnly
            size="sm"
            intent="ghost"
            className="min-w-7 w-7 h-7"
            isDisabled={!moveDown}
            aria-label={t("resource.playOrder.down", { name })}
            onPress={moveDown}
          >
            <ArrowDownOutlined />
          </Button>
          <Button
            size="sm"
            intent="secondary"
            aria-expanded={editing}
            aria-label={t("resource.settings.shortcuts.editPresets", { name })}
            onPress={() => setEditing(!editing)}
          >
            {t(editing ? "common.action.close" : "common.action.edit")}
          </Button>
        </div>
      </div>
      {editing && (
        <div className="mt-2 flex flex-col gap-2 pl-2 sm:pl-8">
          {/* Existing preset values */}
          {presetValues.length > 0 && (
            <div className={"flex flex-wrap items-center gap-1"}>
              {presetValues.map((bv, valIdx) => (
                <div key={valIdx} className={"flex items-center gap-1"}>
                  {property && (
                    <PropertyValueRenderer isReadonly dbValue={bv} property={property} size="sm" />
                  )}
                  <Button
                    iconOnly
                    data-destructive="true"
                    aria-label={t("resource.settings.shortcuts.removePreset", {
                      index: valIdx + 1,
                    })}
                    size="sm"
                    intent="ghost"
                    onPress={() => {
                      onPresetChange(presetValues.filter((_, i) => i !== valIdx));
                    }}
                  >
                    <CloseOutlined />
                  </Button>
                </div>
              ))}
            </div>
          )}

          {/* Add preset value button */}
          {property && (
            <div className={"flex flex-col gap-0.5"}>
              <Button
                className="self-start"
                size="sm"
                startContent={<PlusOutlined />}
                intent="secondary"
                onPress={() => {
                  createPortal(PropertyValueEditorModal, {
                    property,
                    title: t<string>("resource.display.contextMenu.addPresetValueTitle", {
                      property: property.name,
                    }),
                    onSubmit: (dbValue: string) => {
                      if (dbValue && !presetValues.includes(dbValue)) {
                        onPresetChange([...presetValues, dbValue]);
                      }
                    },
                    onDestroyed: () => {
                      onReloadProperties();
                    },
                  });
                }}
              >
                {t<string>("resource.display.contextMenu.addPresetValueFull")}
              </Button>
              <div className={"text-xs text-default-400"}>
                {t<string>("resource.display.contextMenu.addPresetValueHint")}
              </div>
            </div>
          )}
          <Button
            size="sm"
            data-destructive="true"
            intent="ghost"
            className="self-start"
            onPress={onRemove}
            startContent={<DeleteOutlined />}
          >
            {t("resource.settings.shortcuts.removeProperty")}
          </Button>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// Main Component
// ============================================================================

const QuickSetPropertyConfig = ({
  items,
  onChange,
  autoAddRecentPropertyValues,
  onAutoAddChange,
}: Props) => {
  const BApi = useResourceApi();
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const [propertyMap, setPropertyMap] = useState<Record<number, Record<number, IProperty>>>({});

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const [loadFailed, setLoadFailed] = useState(false);
  const loadProperties = useCallback(async () => {
    setLoadFailed(false);
    try {
      const [builtinRsp, customRsp] = await Promise.all([
        // @ts-ignore
        BApi.property.getPropertiesByPool(PropertyPool.Reserved | PropertyPool.Internal),
        BApi.customProperty.getAllCustomProperties(),
      ]);
      if (builtinRsp.code || customRsp.code) throw new Error("Could not load properties");
      const ps: Record<number, Record<number, IProperty>> = {};

      for (const p of (builtinRsp.data || []) as IProperty[]) {
        if (!ps[p.pool]) ps[p.pool] = {};
        ps[p.pool][p.id] = p;
      }
      for (const p of (customRsp.data || []) as IProperty[]) {
        if (!ps[PropertyPool.Custom]) ps[PropertyPool.Custom] = {};
        ps[PropertyPool.Custom][p.id] = p;
      }
      setPropertyMap(ps);
    } catch {
      setLoadFailed(true);
    }
  }, [BApi]);

  const hasItems = items.length > 0;
  useEffect(() => {
    if (hasItems) void loadProperties();
  }, [hasItems, loadProperties]);

  const sortableIds = items.map((item) => `${item.property.pool}-${item.property.id}`);

  const handleAddProperty = () => {
    createPortal(PropertySelector, {
      v2: true,
      multiple: true,
      pool: PropertyPool.Reserved | PropertyPool.Custom,
      selection: items.map((item) => ({
        id: item.property.id,
        pool: item.property.pool,
      })),
      onSubmit: async (selected: any[]) => {
        const newItems = selected.map((prop: any) => {
          const key = `${prop.pool}-${prop.id}`;
          const existing = items.find(
            (item) => `${item.property.pool}-${item.property.id}` === key,
          );

          return existing ?? { property: { pool: prop.pool, id: prop.id }, presetValues: [] };
        });

        await onChange(newItems);
      },
    });
  };

  const handleDragEnd = async (event: any) => {
    const { active, over } = event;

    if (!over || active.id === over.id) return;
    const oldIndex = sortableIds.indexOf(active.id);
    const newIndex = sortableIds.indexOf(over.id);

    if (oldIndex === -1 || newIndex === -1) return;
    await onChange(arrayMove([...items], oldIndex, newIndex));
  };

  return (
    <section aria-label={t("resource.settings.shortcuts.context")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t("resource.settings.shortcuts.context")}</h3>
        <Button
          size="sm"
          startContent={<PlusOutlined />}
          intent="secondary"
          onPress={handleAddProperty}
        >
          {t("resource.display.contextMenu.addProperty")}
        </Button>
      </div>
      <p className="mt-1 text-xs leading-5 text-default-500">
        {t("resource.display.contextMenu.quickSetPropertyDesc")}
      </p>
      {loadFailed && (
        <div role="alert" className="mt-1 text-xs text-danger">
          {t("resource.settings.shortcuts.loadFailed")}
          <Button size="sm" intent="ghost" onPress={() => void loadProperties()}>
            {t("management.retry")}
          </Button>
        </div>
      )}
      {items.length === 0 ? (
        <div className={"text-sm text-default-400 text-center py-4"}>
          {t<string>("resource.display.contextMenu.noItems")}
        </div>
      ) : (
        <DndContext collisionDetection={closestCenter} sensors={sensors} onDragEnd={handleDragEnd}>
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            <div className={"flex flex-col gap-2"}>
              {items.map((item, itemIndex) => {
                const pool = item.property.pool as PropertyPool;
                const propId = item.property.id;
                const property = propertyMap[pool]?.[propId] as IProperty | undefined;

                return (
                  <SortablePropertyItem
                    key={`${pool}-${propId}`}
                    item={item}
                    moveUp={
                      itemIndex > 0
                        ? () => void onChange(arrayMove(items, itemIndex, itemIndex - 1))
                        : undefined
                    }
                    moveDown={
                      itemIndex < items.length - 1
                        ? () => void onChange(arrayMove(items, itemIndex, itemIndex + 1))
                        : undefined
                    }
                    property={property}
                    onPresetChange={async (presetValues) => {
                      const newItems = [...items];

                      newItems[itemIndex] = { ...newItems[itemIndex], presetValues };
                      await onChange(newItems);
                    }}
                    onReloadProperties={loadProperties}
                    onRemove={async () => {
                      await onChange(items.filter((_, i) => i !== itemIndex));
                    }}
                  />
                );
              })}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {onAutoAddChange && (
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-divider pt-3">
          <div className="text-sm">{t("resource.settings.shortcuts.collectRecent")}</div>
          <Switch
            aria-label={t("resource.settings.shortcuts.collectRecent")}
            isSelected={!!autoAddRecentPropertyValues}
            onValueChange={(checked) => onAutoAddChange(checked)}
          />
        </div>
      )}
    </section>
  );
};

QuickSetPropertyConfig.displayName = "QuickSetPropertyConfig";

export default QuickSetPropertyConfig;
