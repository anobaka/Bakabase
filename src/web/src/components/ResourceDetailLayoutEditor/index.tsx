import type { DetailLayoutBreakpoint, DetailLayoutConfig, SectionId } from "./types";

import React, { useMemo, useState } from "react";
import { Button } from "@heroui/react";
import { AiOutlineDesktop, AiOutlineMobile } from "react-icons/ai";
import { useTranslation } from "react-i18next";

import { ConfigPanel } from "./ConfigPanel";
import { DEFAULT_LAYOUT } from "./defaultLayout";
import { MasonryCanvas } from "./MasonryCanvas";
import { IntroductionSettings } from "./IntroductionSettings";
import { settleLayout } from "./masonry";
import { ModalSizePreviewOverlay } from "./ModalSizePreviewOverlay";
import {
  COMPACT_BREAKPOINT_PX,
  applyCompactEdit,
  getOverriddenCompactSections,
  hasCompactCustomization,
  resetAllCompactToFollow,
  resetCompactSectionToFollow,
  resolveCompactLayout,
} from "./responsive";

type Props = {
  value?: DetailLayoutConfig;
  defaultValue?: DetailLayoutConfig;
  onChange?: (next: DetailLayoutConfig) => void;
  renderSection: (id: SectionId) => React.ReactNode;
  // Controls whether the outer frame simulates a modal (width/height as vw/vh).
  simulateModal?: boolean;
  // Optional note rendered at the top of the config panel (e.g. to flag
  // that the canvas is showing sample data). Kept out of the canvas so the
  // drag area stays visually uncluttered.
  configDescription?: React.ReactNode;
};

export function ResourceDetailLayoutEditor({
  value,
  defaultValue,
  onChange,
  renderSection,
  simulateModal = true,
  configDescription,
}: Props) {
  const { t } = useTranslation();
  const [internal, setInternal] = useState<DetailLayoutConfig>(
    value ?? defaultValue ?? DEFAULT_LAYOUT,
  );
  const [breakpoint, setBreakpoint] = useState<DetailLayoutBreakpoint>("wide");
  const config = value ?? internal;
  const setConfig = (next: DetailLayoutConfig) => {
    if (value == null) setInternal(next);
    onChange?.(next);
  };

  const compactResolved = useMemo(() => resolveCompactLayout(config), [config]);
  const overriddenIds = useMemo(() => getOverriddenCompactSections(config), [config]);
  const compactCustomized = hasCompactCustomization(config);
  const current = breakpoint === "compact" ? compactResolved : config;
  const intro = current.blocks.find((item) => item.id === "introduction");
  const introSettings = intro && (
    <IntroductionSettings
      key={breakpoint}
      block={intro}
      onChange={(next) => {
        const blocks = current.blocks.map((item) => (item.id === intro.id ? next : item));
        const edited = {
          ...current,
          blocks: next.rowSpan === intro.rowSpan ? blocks : settleLayout(blocks),
        };

        setConfig(breakpoint === "compact" ? applyCompactEdit(config, edited, [intro.id]) : edited);
      }}
    />
  );

  const frameStyle: React.CSSProperties =
    breakpoint === "compact"
      ? {
          height: simulateModal ? `${Math.min(config.modalHeightPercent, 78)}vh` : 600,
          minHeight: 500,
        }
      : simulateModal
        ? {
            width: `${config.modalWidthPercent}vw`,
            height: `${config.modalHeightPercent}vh`,
          }
        : { width: "100%", minHeight: 400 };

  return (
    <div className="flex min-w-0 gap-3 items-start max-lg:flex-col">
      <div
        className={`min-w-0 max-w-full border-1 rounded-medium border-default-200 dark:border-default-100 bg-background overflow-hidden flex flex-col max-lg:!w-full max-lg:shrink-0 ${
          breakpoint === "compact" ? "lg:flex-1" : ""
        }`}
        style={frameStyle}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b-1 border-default-200 dark:border-default-100 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-semibold text-sm">{t<string>("resource.detailLayout.title")}</span>
            <div
              aria-label={t<string>("resource.detailLayout.breakpointSwitcher")}
              className="inline-flex items-center rounded-medium bg-default-100 p-0.5 text-xs"
              role="tablist"
            >
              <button
                aria-selected={breakpoint === "wide"}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-small px-2.5 py-1 font-medium transition-colors ${
                  breakpoint === "wide"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-default-500 hover:text-foreground"
                }`}
                role="tab"
                type="button"
                onClick={() => setBreakpoint("wide")}
              >
                <AiOutlineDesktop className="text-sm" />
                <span>
                  {t<string>("resource.detailLayout.breakpoint.wide", {
                    px: COMPACT_BREAKPOINT_PX,
                  })}
                </span>
              </button>
              <button
                aria-selected={breakpoint === "compact"}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-small px-2.5 py-1 font-medium transition-colors ${
                  breakpoint === "compact"
                    ? "bg-background text-foreground shadow-sm"
                    : "text-default-500 hover:text-foreground"
                }`}
                role="tab"
                type="button"
                onClick={() => setBreakpoint("compact")}
              >
                <AiOutlineMobile className="text-sm" />
                <span>
                  {t<string>("resource.detailLayout.breakpoint.compact", {
                    px: COMPACT_BREAKPOINT_PX,
                  })}
                </span>
                {overriddenIds.size > 0 && (
                  <span className="rounded-full bg-primary/15 px-1.5 py-0.2 text-[10px] font-semibold text-primary">
                    {overriddenIds.size}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-default-500">
            {breakpoint === "wide" ? (
              <span>
                {config.modalWidthPercent}% × {config.modalHeightPercent}%
              </span>
            ) : (
              <span>
                {overriddenIds.size > 0
                  ? t<string>("resource.detailLayout.compact.customCount", {
                      count: overriddenIds.size,
                    })
                  : t<string>("resource.detailLayout.compact.allFollowing")}
              </span>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-3">
          {introSettings}
          {breakpoint === "wide" ? (
            <MasonryCanvas config={config} renderSection={renderSection} onConfigChange={setConfig} />
          ) : (
            <div className="mx-auto flex w-full max-w-[440px] flex-col gap-2.5">
              <div
                className={`flex items-center justify-between gap-2 rounded-medium border px-3 py-2 text-xs ${
                  compactCustomized
                    ? "border-primary/30 bg-primary/5 text-default-700"
                    : "border-default-200/80 bg-background text-default-600"
                }`}
              >
                <span>
                  {overriddenIds.size > 0
                    ? t<string>("resource.detailLayout.compact.bannerCustom", {
                        count: overriddenIds.size,
                      })
                    : t<string>("resource.detailLayout.compact.bannerAuto")}
                </span>
                {compactCustomized && (
                  <Button
                    className="shrink-0"
                    color="primary"
                    size="sm"
                    variant="light"
                    onPress={() => setConfig(resetAllCompactToFollow(config))}
                  >
                    {t<string>("resource.detailLayout.compact.resetAll")}
                  </Button>
                )}
              </div>

              <div className="rounded-xl border border-default-200 dark:border-default-100 bg-background p-3 shadow-sm">
                <MasonryCanvas
                  config={compactResolved}
                  overriddenIds={overriddenIds}
                  renderSection={renderSection}
                  onConfigChange={(nextCompact, changedSectionId) => {
                    const touched = changedSectionId ? [changedSectionId] : [];

                    setConfig(applyCompactEdit(config, nextCompact, touched));
                  }}
                  onResetFollow={(id) => setConfig(resetCompactSectionToFollow(config, id))}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfigPanel
        breakpoint={breakpoint}
        config={config}
        description={configDescription}
        onChange={setConfig}
        onReset={() => setConfig(defaultValue ?? DEFAULT_LAYOUT)}
      />

      {breakpoint === "wide" && (
        <ModalSizePreviewOverlay
          heightPercent={config.modalHeightPercent}
          widthPercent={config.modalWidthPercent}
        />
      )}
    </div>
  );
}

export {
  ALL_SECTIONS,
  DEFAULT_LAYOUT,
  DETAIL_LAYOUT_PRESETS,
  HERO_LAYOUT,
  SECTION_HEIGHT_BEHAVIOR,
  SPLIT_WORKSPACE_LAYOUT,
  THREE_COLUMN_LAYOUT,
  cloneDetailLayoutConfig,
  matchDetailLayoutPreset,
  normalizeLayoutConfig,
} from "./defaultLayout";
export type { DetailLayoutPreset, DetailLayoutPresetId } from "./defaultLayout";
export {
  COMPACT_BREAKPOINT_PX,
  COMPACT_DEFAULT_GAP,
  COMPACT_DEFAULT_GRID_COLS,
  MOBILE_BREAKPOINT_PX,
  applyCompactEdit,
  deriveCompactLayout,
  detachCompactSection,
  getOverriddenCompactSections,
  hasCompactCustomization,
  resetAllCompactToFollow,
  resetCompactSectionToFollow,
  resolveCompactLayout,
  resolveEffectiveDetailLayout,
  setCompactSettings,
  toggleCompactSectionVisibility,
} from "./responsive";
export type { ResolvedResponsiveDetailLayout } from "./responsive";
export { PresetThumbnail } from "./ConfigPanel";
export { MasonryViewer } from "./MasonryViewer";
export { renderSamplePlaceholder } from "./SamplePlaceholders";
export type {
  BlockPlacement,
  CompactLayoutOverride,
  DetailLayoutBreakpoint,
  DetailLayoutConfig,
  SectionHeightBehavior,
  SectionId,
} from "./types";
