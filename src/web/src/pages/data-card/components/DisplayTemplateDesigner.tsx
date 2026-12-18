"use client";

import type { IProperty } from "@/components/Property/models";
import type { DestroyableProps } from "@/components/bakaui/types";

import React, { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import {
  CloseOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  MinusCircleFilled,
  MinusCircleOutlined,
} from "@ant-design/icons";

import { useResourceApi } from "@/features/management/resourceContext";
import { Modal } from "@/components/bakaui";
import { Button, Chip, Input } from "@/components/bakaui-next";
import "./forms.css";
import "./designer.css";

interface LayoutItem {
  propertyId: number;
  x: number;
  y: number;
  w: number;
  h: number;
  hideLabel?: boolean;
  hideEmpty?: boolean;
}

interface DisplayTemplateDesignerProps extends DestroyableProps {
  cardTypeId: number;
  propertyIds: number[];
  allProperties: IProperty[];
  displayTemplate?: { cols?: number; rows?: number; layout?: LayoutItem[] };
  onSaved?: () => void;
}

const CELL_SIZE = 56; // Grid height per row and maximum cell width.
const MIN_COLS = 1;
const MAX_COLS = 12;
const MIN_ROWS = 1;
const MAX_ROWS = 12;

const DisplayTemplateDesigner = ({
  cardTypeId,
  propertyIds,
  allProperties,
  displayTemplate: initial,
  onSaved,
  onDestroyed,
}: DisplayTemplateDesignerProps) => {
  const { t } = useTranslation();
  const BApi = useResourceApi();

  const [cols, setCols] = useState(initial?.cols || 6);
  const [rows, setRows] = useState(initial?.rows || 4);
  const [layout, setLayout] = useState<LayoutItem[]>(() => {
    if (initial?.layout?.length) return initial.layout;

    // Default: stack each property in a row, full width
    return propertyIds.map((pid, i) => ({
      propertyId: pid,
      x: 0,
      y: i,
      w: Math.min(6, cols),
      h: 1,
    }));
  });

  // Unplaced properties = not in layout
  const placedIds = useMemo(() => new Set(layout.map((l) => l.propertyId)), [layout]);
  const unplacedProperties = useMemo(
    () => propertyIds.filter((pid) => !placedIds.has(pid)),
    [propertyIds, placedIds],
  );

  // Drag state
  const [dragging, setDragging] = useState<{
    propertyId: number;
    mode: "move" | "resize" | "place";
    offsetX: number;
    offsetY: number;
    startItem?: LayoutItem;
  } | null>(null);
  const [preview, setPreview] = useState<LayoutItem | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<number>();
  const selected = layout.find((item) => item.propertyId === selectedId) ?? layout[0];

  const getPropertyName = (pid: number) =>
    allProperties.find((p) => p.id === pid)?.name || `#${pid}`;

  const cellToGrid = (clientX: number, clientY: number) => {
    if (!gridRef.current) return { gx: 0, gy: 0 };
    const rect = gridRef.current.getBoundingClientRect();
    const gx = Math.floor(((clientX - rect.left) * cols) / rect.width);
    const gy = Math.floor(((clientY - rect.top) * rows) / rect.height);

    return { gx: Math.max(0, Math.min(gx, cols - 1)), gy: Math.max(0, Math.min(gy, rows - 1)) };
  };

  const hasOverlap = (item: LayoutItem, excludeId?: number) => {
    return layout.some(
      (l) =>
        l.propertyId !== excludeId &&
        l.x < item.x + item.w &&
        l.x + l.w > item.x &&
        l.y < item.y + item.h &&
        l.y + l.h > item.y,
    );
  };

  const clampItem = (item: LayoutItem): LayoutItem => ({
    ...item,
    x: Math.max(0, Math.min(item.x, cols - item.w)),
    y: Math.max(0, Math.min(item.y, rows - item.h)),
    w: Math.max(1, Math.min(item.w, cols - item.x)),
    h: Math.max(1, Math.min(item.h, rows - item.y)),
  });

  const handlePointerDown = (
    e: React.PointerEvent,
    propertyId: number,
    mode: "move" | "resize",
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const item = layout.find((l) => l.propertyId === propertyId);

    if (!item) return;

    const { gx, gy } = cellToGrid(e.clientX, e.clientY);

    setSelectedId(propertyId);
    gridRef.current?.setPointerCapture(e.pointerId);
    setDragging({
      propertyId,
      mode,
      offsetX: mode === "move" ? gx - item.x : 0,
      offsetY: mode === "move" ? gy - item.y : 0,
      startItem: { ...item },
    });
    setPreview({ ...item });
  };

  const handlePalettePointerDown = (e: React.PointerEvent, propertyId: number) => {
    e.preventDefault();
    gridRef.current?.setPointerCapture(e.pointerId);
    setDragging({
      propertyId,
      mode: "place",
      offsetX: 0,
      offsetY: 0,
    });
    setPreview(null);
  };

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging) return;

      // The grid captures touch and mouse drags, including drops from the palette.
      const rect = gridRef.current?.getBoundingClientRect();

      if (
        !rect ||
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      ) {
        setPreview(null);

        return;
      }
      const { gx, gy } = cellToGrid(e.clientX, e.clientY);

      if (dragging.mode === "move" || dragging.mode === "place") {
        const w = dragging.startItem?.w ?? 2;
        const h = dragging.startItem?.h ?? 1;

        setPreview(
          clampItem({
            ...dragging.startItem,
            propertyId: dragging.propertyId,
            x: Math.max(0, Math.min(gx - dragging.offsetX, cols - w)),
            y: Math.max(0, Math.min(gy - dragging.offsetY, rows - h)),
            w,
            h,
          }),
        );
      } else if (dragging.mode === "resize" && dragging.startItem) {
        const si = dragging.startItem;

        setPreview(
          clampItem({
            ...si,
            w: Math.max(1, gx - si.x + 1),
            h: Math.max(1, gy - si.y + 1),
          }),
        );
      }
    },
    [dragging, cols, rows],
  );

  const handlePointerUp = useCallback(() => {
    if (!dragging || !preview) {
      setDragging(null);
      setPreview(null);

      return;
    }

    const clamped = clampItem(preview);

    if (!hasOverlap(clamped, dragging.propertyId)) {
      setSelectedId(clamped.propertyId);
      if (dragging.mode === "place") {
        setLayout((prev) => [...prev, clamped]);
      } else {
        setLayout((prev) => prev.map((l) => (l.propertyId === dragging.propertyId ? clamped : l)));
      }
    }

    setDragging(null);
    setPreview(null);
  }, [dragging, preview, layout]);

  const removeFromLayout = (propertyId: number) => {
    setLayout((prev) => prev.filter((l) => l.propertyId !== propertyId));
  };

  const toggleHideLabel = (propertyId: number) => {
    setLayout((prev) =>
      prev.map((l) => (l.propertyId === propertyId ? { ...l, hideLabel: !l.hideLabel } : l)),
    );
  };

  const toggleHideEmpty = (propertyId: number) => {
    setLayout((prev) =>
      prev.map((l) => (l.propertyId === propertyId ? { ...l, hideEmpty: !l.hideEmpty } : l)),
    );
  };

  const handleSave = async () => {
    await BApi.dataCardType.updateDataCardTypeDisplayTemplate(cardTypeId, {
      cols,
      rows,
      layout: layout.map((l: LayoutItem) => ({
        propertyId: l.propertyId,
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        hideLabel: l.hideLabel ?? false,
        hideEmpty: l.hideEmpty ?? false,
      })),
    });
    toast.success(t("common.success.saved"));
    onSaved?.();
  };

  const position = (item: LayoutItem) => ({
    left: `calc(${(item.x / cols) * 100}% + 1px)`,
    top: `calc(${(item.y / rows) * 100}% + 1px)`,
    width: `calc(${(item.w / cols) * 100}% - 2px)`,
    height: `calc(${(item.h / rows) * 100}% - 2px)`,
  });

  const actions = (item: LayoutItem) => {
    const emptyTitle = t(
      item.hideEmpty ? "dataCard.displayTemplate.showEmpty" : "dataCard.displayTemplate.hideEmpty",
    );
    const labelTitle = t(
      item.hideLabel ? "dataCard.displayTemplate.showLabel" : "dataCard.displayTemplate.hideLabel",
    );

    return (
      <div className="bk-card-layout-actions" onPointerDown={(event) => event.stopPropagation()}>
        <Button
          iconOnly
          aria-label={emptyTitle}
          intent="ghost"
          size="sm"
          title={emptyTitle}
          onPress={() => toggleHideEmpty(item.propertyId)}
        >
          {item.hideEmpty ? <MinusCircleFilled /> : <MinusCircleOutlined />}
        </Button>
        <Button
          iconOnly
          aria-label={labelTitle}
          intent="ghost"
          size="sm"
          title={labelTitle}
          onPress={() => toggleHideLabel(item.propertyId)}
        >
          {item.hideLabel ? <EyeInvisibleOutlined /> : <EyeOutlined />}
        </Button>
        <Button
          iconOnly
          aria-label={t("common.action.remove")}
          className="!text-[var(--bk-danger)]"
          intent="ghost"
          size="sm"
          title={t("common.action.remove")}
          onPress={() => removeFromLayout(item.propertyId)}
        >
          <CloseOutlined />
        </Button>
      </div>
    );
  };

  return (
    <Modal
      defaultVisible
      useNextActions
      size="3xl"
      title={t("dataCard.type.displayTemplate")}
      onDestroyed={onDestroyed}
      onOk={handleSave}
    >
      <div className="bk-card-form flex min-w-0 flex-col gap-4">
        <p className="text-sm text-[var(--bk-muted)]">
          {t("dataCard.displayTemplate.description")}
        </p>
        <div className="grid grid-cols-2 gap-3 sm:max-w-72">
          <Input
            label={t("dataCard.displayTemplate.cols")}
            max={MAX_COLS}
            min={MIN_COLS}
            type="number"
            value={String(cols)}
            onValueChange={(v) =>
              setCols(Math.max(MIN_COLS, Math.min(MAX_COLS, Math.trunc(Number(v)) || MIN_COLS)))
            }
          />
          <Input
            label={t("dataCard.displayTemplate.rows")}
            max={MAX_ROWS}
            min={MIN_ROWS}
            type="number"
            value={String(rows)}
            onValueChange={(v) =>
              setRows(Math.max(MIN_ROWS, Math.min(MAX_ROWS, Math.trunc(Number(v)) || MIN_ROWS)))
            }
          />
        </div>
        <div className="bk-card-canvas">
          <div
            ref={gridRef}
            className="bk-card-grid"
            style={{
              maxWidth: cols * CELL_SIZE,
              height: rows * CELL_SIZE,
              backgroundSize: `${100 / cols}% ${100 / rows}%`,
            }}
            onPointerCancel={() => {
              setDragging(null);
              setPreview(null);
            }}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          >
            {layout.map((item) => (
              <div
                key={item.propertyId}
                className="bk-card-cell"
                data-active={item.propertyId === selected?.propertyId}
                data-dragging={item.propertyId === dragging?.propertyId}
                style={position(item)}
                onPointerDown={(e) => handlePointerDown(e, item.propertyId, "move")}
              >
                <button
                  aria-pressed={item.propertyId === selected?.propertyId}
                  className="bk-card-cell-title"
                  title={getPropertyName(item.propertyId)}
                  type="button"
                  onClick={() => setSelectedId(item.propertyId)}
                >
                  {getPropertyName(item.propertyId)}
                </button>
                {actions(item)}
                <div
                  className="bk-card-resize"
                  onPointerDown={(e) => handlePointerDown(e, item.propertyId, "resize")}
                >
                  <svg aria-hidden height="10" viewBox="0 0 8 8" width="10">
                    <path
                      d="M7 1L1 7M7 4L4 7M7 7L7 7"
                      stroke="currentColor"
                      strokeLinecap="round"
                      strokeWidth="1.2"
                    />
                  </svg>
                </div>
              </div>
            ))}
            {preview && dragging && (
              <div
                className="bk-card-placement"
                data-overlap={hasOverlap(preview, dragging.propertyId)}
                style={position(preview)}
              >
                <span className="truncate">{getPropertyName(preview.propertyId)}</span>
              </div>
            )}
          </div>
        </div>
        {/* Keep all actions and the full label reachable even on a single narrow cell. */}
        {selected && (
          <div className="bk-card-selected">
            <span className="min-w-0 font-semibold">{getPropertyName(selected.propertyId)}</span>
            {actions(selected)}
          </div>
        )}

        {/* Hidden-rule summary (placed properties that may be hidden) */}
        {(() => {
          const hiddenItems = layout.filter((l) => l.hideLabel || l.hideEmpty);

          if (hiddenItems.length === 0) return null;

          return (
            <div>
              <label className="text-sm text-default-500 mb-2 block">
                {t("dataCard.displayTemplate.hiddenSummary")}
              </label>
              <div className="flex flex-col gap-1.5">
                {hiddenItems.map((item) => {
                  const reasons: string[] = [];

                  if (item.hideLabel) reasons.push(t("dataCard.displayTemplate.hideLabel"));
                  if (item.hideEmpty) reasons.push(t("dataCard.displayTemplate.hideEmpty"));

                  return (
                    <div key={item.propertyId} className="flex items-center gap-2">
                      <Chip tone="violet">{getPropertyName(item.propertyId)}</Chip>
                      <span className="text-xs text-default-500">{reasons.join(" · ")}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Unplaced properties palette */}
        {unplacedProperties.length > 0 && (
          <div>
            <label className="text-sm text-default-500 mb-2 block">
              {t("dataCard.displayTemplate.unplaced")}
            </label>
            <div className="flex flex-wrap gap-2">
              {unplacedProperties.map((pid) => (
                <span
                  key={pid}
                  className="cursor-grab touch-none select-none"
                  onPointerDown={(e) => handlePalettePointerDown(e, pid)}
                >
                  <Chip tone="violet">{getPropertyName(pid)}</Chip>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default DisplayTemplateDesigner;
