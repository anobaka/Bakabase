"use client";

import React, { useEffect, useState } from "react";
import { SketchPicker } from "react-color";
import { useTranslation } from "react-i18next";
import { MdBlock, MdCheck, MdClose } from "react-icons/md";
import clsx from "clsx";

import { TAB_COLOR_PRESETS, normalizeTabColor } from "./tabColors";

import { Button } from "@/components/bakaui";

type Props = {
  color?: string;
  tabName: string;
  onPreviewColor?: (color: string | undefined) => void;
  onCommitColor: (color: string | undefined) => void;
  onClose?: () => void;
};

const TabColorPicker = ({ color, tabName, onPreviewColor, onCommitColor, onClose }: Props) => {
  const { t } = useTranslation();
  const normalizedProp = normalizeTabColor(color);
  const [draftColor, setDraftColor] = useState<string>(normalizedProp ?? TAB_COLOR_PRESETS[0]);

  useEffect(() => {
    if (normalizedProp) {
      setDraftColor(normalizedProp);
    }
  }, [normalizedProp]);

  const handleSelectPreset = (preset: string) => {
    setDraftColor(preset);
    onPreviewColor?.(preset);
    onCommitColor(preset);
  };

  const handleClear = () => {
    onPreviewColor?.(undefined);
    onCommitColor(undefined);
  };

  return (
    <div
      className="flex w-[256px] flex-col gap-2.5 p-2.5 text-foreground"
      data-tab-color-picker=""
      role="presentation"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            aria-hidden
            className="h-3 w-3 shrink-0 rounded-full border border-default-300/80"
            style={{ backgroundColor: normalizedProp ?? "transparent" }}
          />
          <span className="truncate text-xs font-semibold" title={tabName}>
            {t("resource.tab.color")} · {tabName}
          </span>
        </div>
        {onClose && (
          <Button
            isIconOnly
            aria-label={t<string>("common.action.close")}
            className="h-6 w-6 min-w-6 text-default-500"
            size="sm"
            variant="light"
            onPress={onClose}
          >
            <MdClose aria-hidden className="text-sm" />
          </Button>
        )}
      </div>

      {/* Curated Presets */}
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-default-500">
            {t("resource.tab.presetColors")}
          </span>
          {normalizedProp && (
            <button
              className="inline-flex items-center gap-0.5 text-[11px] text-default-500 transition-colors hover:text-foreground"
              type="button"
              onClick={handleClear}
            >
              <MdBlock aria-hidden className="text-xs" />
              {t("resource.tab.clearColor")}
            </button>
          )}
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {TAB_COLOR_PRESETS.map((preset) => {
            const isSelected = normalizedProp === preset;

            return (
              <button
                key={preset}
                aria-label={preset}
                aria-pressed={isSelected}
                className={clsx(
                  "flex h-6 w-full items-center justify-center rounded-md border transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary",
                  isSelected
                    ? "border-foreground/70 ring-2 ring-primary/40"
                    : "border-black/15 dark:border-white/15",
                )}
                style={{ backgroundColor: preset }}
                title={preset}
                type="button"
                onClick={() => handleSelectPreset(preset)}
              >
                {isSelected && <MdCheck aria-hidden className="text-sm text-white drop-shadow" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Open-source SketchPicker from react-color (styled to match HeroUI dark/light surfaces) */}
      <div className="tab-sketch-picker-wrapper overflow-hidden rounded-lg border border-default-200/80">
        <SketchPicker
          disableAlpha
          color={draftColor}
          presetColors={[]}
          styles={{
            default: {
              picker: {
                width: "100%",
                boxSizing: "border-box",
                padding: "10px 10px 4px",
                background: "transparent",
                boxShadow: "none",
                borderRadius: "0",
              },
              saturation: {
                borderRadius: "6px",
                paddingBottom: "52%",
              },
              hue: {
                borderRadius: "4px",
              },
            },
          }}
          onChange={(result: { hex?: string }) => {
            const next = normalizeTabColor(result.hex);

            if (next) {
              setDraftColor(next);
              onPreviewColor?.(next);
            }
          }}
          onChangeComplete={(result: { hex?: string }) => {
            const next = normalizeTabColor(result.hex);

            if (next) {
              setDraftColor(next);
              onCommitColor(next);
            }
          }}
        />
      </div>
    </div>
  );
};

export default React.memo(TabColorPicker);
