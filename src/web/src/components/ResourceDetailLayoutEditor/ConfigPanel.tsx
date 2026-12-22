import type {
  BlockPlacement,
  DetailLayoutBreakpoint,
  DetailLayoutConfig,
  SectionId,
} from "./types";

import React, { useMemo } from "react";
import { Button, Input, Select, SelectItem, Slider } from "@heroui/react";
import {
  AiOutlineDisconnect,
  AiOutlineEye,
  AiOutlineEyeInvisible,
  AiOutlineLink,
} from "react-icons/ai";
import { useTranslation } from "react-i18next";

import {
  ALL_SECTIONS,
  DETAIL_LAYOUT_PRESETS,
  cloneDetailLayoutConfig,
  matchDetailLayoutPreset,
  type DetailLayoutPresetId,
} from "./defaultLayout";
import { clampSpan, settleLayout } from "./masonry";
import {
  detachCompactSection,
  getOverriddenCompactSections,
  hasCompactCustomization,
  resetAllCompactToFollow,
  resetCompactSectionToFollow,
  resolveCompactLayout,
  setCompactSettings,
  toggleCompactSectionVisibility,
} from "./responsive";

import { menuPopover } from "@/components/bakaui/menuSlots";
import Tooltip from "@/components/bakaui/components/Tooltip";

type Props = {
  config: DetailLayoutConfig;
  breakpoint?: DetailLayoutBreakpoint;
  onChange: (next: DetailLayoutConfig) => void;
  onReset: () => void;
  description?: React.ReactNode;
};

export function PresetThumbnail({ id }: { id: DetailLayoutPresetId }) {
  if (id === "hero") {
    return (
      <div
        aria-hidden
        className="grid h-7 w-10 shrink-0 grid-cols-4 grid-rows-[10px_1fr] gap-0.5 rounded bg-default-100 p-1"
      >
        <span className="rounded-[2px] bg-primary/70" />
        <span className="col-span-3 rounded-[2px] bg-primary/40" />
        <span className="col-span-3 rounded-[2px] bg-default-400/45" />
        <span className="rounded-[2px] bg-default-400/25" />
      </div>
    );
  }
  if (id === "splitWorkspace") {
    return (
      <div
        aria-hidden
        className="grid h-7 w-10 shrink-0 grid-cols-3 grid-rows-3 gap-0.5 rounded bg-default-100 p-1"
      >
        <span className="row-span-2 rounded-[2px] bg-primary/70" />
        <span className="col-span-2 rounded-[2px] bg-default-400/50" />
        <span className="col-span-2 row-span-2 rounded-[2px] bg-default-400/30" />
        <span className="rounded-[2px] bg-primary/40" />
      </div>
    );
  }

  return (
    <div
      aria-hidden
      className="grid h-7 w-10 shrink-0 grid-cols-[1fr_2fr_1fr] gap-0.5 rounded bg-default-100 p-1"
    >
      <span className="rounded-[2px] bg-primary/65" />
      <span className="rounded-[2px] bg-default-400/45" />
      <span className="rounded-[2px] bg-default-400/25" />
    </div>
  );
}

export function ConfigPanel({
  config,
  breakpoint = "wide",
  onChange,
  onReset,
  description,
}: Props) {
  const { t } = useTranslation();
  const visibleIds = useMemo(() => new Set(config.blocks.map((b) => b.id)), [config.blocks]);
  const activePreset = useMemo(() => matchDetailLayoutPreset(config), [config]);
  const compactResolved = useMemo(() => resolveCompactLayout(config), [config]);
  const compactVisibleIds = useMemo(
    () => new Set(compactResolved.blocks.map((b) => b.id)),
    [compactResolved.blocks],
  );
  const overriddenIds = useMemo(() => getOverriddenCompactSections(config), [config]);
  const compactCustomized = hasCompactCustomization(config);

  const hideWideSection = (id: SectionId) => {
    const target = config.blocks.find((b) => b.id === id);

    if (!target) return;
    onChange({
      ...config,
      blocks: settleLayout(config.blocks.filter((b) => b.id !== id)),
      hidden: [...config.hidden, target],
    });
  };

  // Restore a hidden section. Drops it at the bottom-left using remembered
  // col/row spans, then resolves any overlaps by pushing neighbors down.
  const showWideSection = (id: SectionId) => {
    const remembered = config.hidden.find((h) => h.id === id);
    const colSpan = clampSpan(remembered?.colSpan ?? 4, config.gridCols);
    const rowSpan = Math.max(1, remembered?.rowSpan ?? 2);
    const bottomRow = config.blocks.reduce((m, b) => Math.max(m, b.rowStart + b.rowSpan), 0);

    const restored: BlockPlacement = {
      ...remembered,
      id,
      colStart: Math.max(0, Math.min(config.gridCols - colSpan, remembered?.colStart ?? 0)),
      colSpan,
      rowStart: bottomRow,
      rowSpan,
    };

    const nextBlocks = settleLayout([...config.blocks, restored], { movedId: id });

    onChange({
      ...config,
      blocks: nextBlocks,
      hidden: config.hidden.filter((h) => h.id !== id),
    });
  };

  return (
    <div className="flex flex-col gap-3 p-3 border-1 rounded-medium border-default-200 dark:border-default-100 bg-content1 w-80 max-lg:w-full shrink-0">
      <div className="flex items-center justify-between">
        <span className="font-semibold">{t<string>("resource.detailLayout.configHeader")}</span>
        <Button size="sm" variant="light" onPress={onReset}>
          {t<string>("resource.detailLayout.reset")}
        </Button>
      </div>

      {description ? (
        <div className="text-tiny text-default-500 leading-5">{description}</div>
      ) : null}

      {breakpoint === "wide" ? (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="text-xs text-default-500">
              {t<string>("resource.detailLayout.presetsHeader")}
            </div>
            <div className="flex flex-col gap-1.5">
              {DETAIL_LAYOUT_PRESETS.map((preset) => {
                const isSelected = activePreset === preset.id;

                return (
                  <button
                    key={preset.id}
                    aria-pressed={isSelected}
                    className={`flex items-center gap-2.5 rounded-medium border p-2 text-left transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/10"
                        : "border-default-200 hover:bg-default-100/70"
                    }`}
                    type="button"
                    onClick={() => onChange(cloneDetailLayoutConfig(preset.config))}
                  >
                    <PresetThumbnail id={preset.id} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold">
                          {t<string>(`resource.detailLayout.preset.${preset.id}.name`)}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-default-400">
                          {preset.config.modalWidthPercent}%×{preset.config.modalHeightPercent}%
                        </span>
                      </div>
                      <div className="line-clamp-2 text-[11px] leading-4 text-default-500">
                        {t<string>(`resource.detailLayout.preset.${preset.id}.description`)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-px bg-default-200 dark:bg-default-100" />

          <div className="flex flex-col gap-2">
            <Slider
              getValue={(v) => `${v}%`}
              label={t<string>("resource.detailLayout.modalWidth")}
              maxValue={95}
              minValue={50}
              size="sm"
              step={1}
              value={config.modalWidthPercent}
              onChange={(v) =>
                onChange({ ...config, modalWidthPercent: Array.isArray(v) ? v[0] : v })
              }
            />
            <Slider
              getValue={(v) => `${v}%`}
              label={t<string>("resource.detailLayout.modalHeight")}
              maxValue={95}
              minValue={50}
              size="sm"
              step={1}
              value={config.modalHeightPercent}
              onChange={(v) =>
                onChange({ ...config, modalHeightPercent: Array.isArray(v) ? v[0] : v })
              }
            />
            <div className="flex items-center gap-2">
              <Select
                popoverProps={menuPopover()}
                className="max-w-[120px]"
                label={t<string>("resource.detailLayout.gridCols")}
                selectedKeys={[String(config.gridCols)]}
                size="sm"
                onChange={(e) => {
                  const n = Number(e.target.value);

                  if (!n) return;
                  // Clamp colStart/colSpan into the new grid. Rows are unchanged.
                  const next = config.blocks.map((b) => {
                    const span = Math.max(1, Math.min(n, b.colSpan));
                    const start = Math.max(0, Math.min(n - span, b.colStart));

                    return { ...b, colSpan: span, colStart: start };
                  });

                  onChange({ ...config, gridCols: n, blocks: next });
                }}
              >
                {["4", "6", "8", "12"].map((n) => (
                  <SelectItem key={n}>{n}</SelectItem>
                ))}
              </Select>
              <Input
                className="max-w-[120px]"
                label={t<string>("resource.detailLayout.gap")}
                size="sm"
                type="number"
                value={String(config.gap)}
                onValueChange={(v) => onChange({ ...config, gap: Math.max(0, Number(v) || 0) })}
              />
            </div>
          </div>

          <div className="h-px bg-default-200 dark:bg-default-100" />

          <div>
            <div className="text-xs text-default-500 mb-1">
              {t<string>("resource.detailLayout.sectionsHeader")}
            </div>
            <div className="flex flex-wrap gap-1">
              {ALL_SECTIONS.map((s) => {
                const visible = visibleIds.has(s.id);

                return (
                  <Button
                    key={s.id}
                    color={visible ? "primary" : "default"}
                    size="sm"
                    startContent={visible ? <AiOutlineEye /> : <AiOutlineEyeInvisible />}
                    variant={visible ? "flat" : "bordered"}
                    onPress={() => (visible ? hideWideSection(s.id) : showWideSection(s.id))}
                  >
                    {t<string>(`resource.detailLayout.section.${s.id}`)}
                  </Button>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="rounded-medium border border-default-200/80 bg-default-50/70 p-2.5 flex flex-col gap-2">
            <div className="text-xs text-default-600 leading-5">
              {t<string>("resource.detailLayout.compact.panelHint")}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-default-500">
                {overriddenIds.size > 0
                  ? t<string>("resource.detailLayout.compact.customCount", {
                      count: overriddenIds.size,
                    })
                  : t<string>("resource.detailLayout.compact.allFollowing")}
              </span>
              <Button
                color="primary"
                isDisabled={!compactCustomized}
                size="sm"
                variant="flat"
                onPress={() => onChange(resetAllCompactToFollow(config))}
              >
                {t<string>("resource.detailLayout.compact.resetAll")}
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Select
              popoverProps={menuPopover()}
              className="max-w-[120px]"
              label={t<string>("resource.detailLayout.gridCols")}
              selectedKeys={[String(compactResolved.gridCols)]}
              size="sm"
              onChange={(e) => {
                const n = Number(e.target.value);

                if (!n) return;
                onChange(setCompactSettings(config, { gridCols: n }));
              }}
            >
              {["2", "4"].map((n) => (
                <SelectItem key={n}>{n}</SelectItem>
              ))}
            </Select>
            <Input
              className="max-w-[120px]"
              label={t<string>("resource.detailLayout.gap")}
              size="sm"
              type="number"
              value={String(compactResolved.gap)}
              onValueChange={(v) =>
                onChange(setCompactSettings(config, { gap: Math.max(0, Number(v) || 0) }))
              }
            />
          </div>

          <div className="h-px bg-default-200 dark:bg-default-100" />

          <div className="flex flex-col gap-1.5 min-h-0">
            <div className="flex items-center justify-between text-xs text-default-500">
              <span>{t<string>("resource.detailLayout.compact.sectionsFollowHeader")}</span>
              <span className="text-[11px] font-mono">
                {overriddenIds.size}/{ALL_SECTIONS.length}
              </span>
            </div>
            <div className="flex flex-col gap-1 max-h-[380px] overflow-y-auto pr-1">
              {ALL_SECTIONS.map((s) => {
                const visible = compactVisibleIds.has(s.id);
                const isOverridden = overriddenIds.has(s.id);

                return (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between gap-1.5 rounded-small border px-2 py-1 text-xs transition-colors ${
                      isOverridden
                        ? "border-primary/40 bg-primary/5"
                        : "border-default-200/70 bg-default-50/40"
                    }`}
                  >
                    <button
                      aria-label={t<string>(`resource.detailLayout.section.${s.id}`)}
                      aria-pressed={visible}
                      className={`flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer ${
                        visible ? "text-foreground" : "text-default-400 line-through"
                      }`}
                      type="button"
                      onClick={() => onChange(toggleCompactSectionVisibility(config, s.id))}
                    >
                      {visible ? (
                        <AiOutlineEye className="shrink-0 text-primary" />
                      ) : (
                        <AiOutlineEyeInvisible className="shrink-0 text-default-400" />
                      )}
                      <span className="truncate">
                        {t<string>(`resource.detailLayout.section.${s.id}`)}
                      </span>
                    </button>

                    <Tooltip
                      content={t<string>(
                        isOverridden
                          ? "resource.detailLayout.compact.restoreFollowTooltip"
                          : "resource.detailLayout.compact.detachFollowTooltip",
                      )}
                    >
                      <button
                        aria-pressed={isOverridden}
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          isOverridden
                            ? "bg-primary/15 text-primary hover:bg-primary/25"
                            : "bg-default-100 text-default-500 hover:bg-default-200/80"
                        }`}
                        type="button"
                        onClick={() =>
                          onChange(
                            isOverridden
                              ? resetCompactSectionToFollow(config, s.id)
                              : detachCompactSection(config, s.id),
                          )
                        }
                      >
                        {isOverridden ? (
                          <AiOutlineDisconnect className="text-xs" />
                        ) : (
                          <AiOutlineLink className="text-xs" />
                        )}
                        <span>
                          {t<string>(
                            isOverridden
                              ? "resource.detailLayout.compact.customTag"
                              : "resource.detailLayout.compact.followTag",
                          )}
                        </span>
                      </button>
                    </Tooltip>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
