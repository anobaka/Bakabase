import type { ReactNode } from "react";
import type { ManagementSource } from "@/features/management/api";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LuMinus, LuPlus } from "react-icons/lu";

import PlaybackPrioritySettings from "./PlaybackPrioritySettings";
import { useResourceSettings, useResourceSettingsFeedback } from "./resourceSettingsState";
import "./resourceBehaviorSettings.scss";

import { Button, Input, SegmentedControl, Switch } from "@/components/bakaui-next";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import CoverOperationsSettings from "@/components/Resource/components/Operations/CoverOperationsSettings";
import QuickSetPropertyConfig from "@/components/Resource/components/QuickSetPropertyConfig";
import ResourceDetailLayoutConfigModal from "@/components/ResourceDetailLayoutConfigModal";
import { normalizeLayoutConfig } from "@/components/ResourceDetailLayoutEditor/defaultLayout";
import {
  DEFAULT_FILTER_OPTIONS_THRESHOLD,
  useFilterOptionsThreshold,
} from "@/hooks/useFilterOptionsThreshold";
import { useUiOptionsStore } from "@/stores/options";

function SettingRow({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="behavior-setting-row">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {description && <p className="behavior-setting-hint">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function PlaybackSettings({ sources }: { sources?: readonly ManagementSource[] }) {
  const { t } = useTranslation();
  const { options, patch } = useResourceSettings();
  const first = !!options?.autoSelectFirstPlayableFile;

  return (
    <div className="resource-behavior-settings">
      <PlaybackPrioritySettings sources={sources} />
      <section>
        <h3>{t("resource.settings.playback.files")}</h3>
        <SettingRow label={t("resource.settings.playback.multiple")}>
          <SegmentedControl
            label={t("resource.settings.playback.multiple")}
            options={[false, true].map(auto => ({
              value: auto,
              label: t(auto ? "resource.settings.playback.first" : "resource.settings.playback.choose"),
            }))}
            value={first}
            onValueChange={auto => {
              if (first !== auto) void patch({ autoSelectFirstPlayableFile: auto });
            }}
          />
        </SettingRow>
        <SettingRow label={t("resource.display.previewFiles")}>
          <Switch
            aria-label={t("resource.display.previewFiles")}
            isSelected={!options?.disableMediaPreviewer}
            onValueChange={(on) => void patch({ disableMediaPreviewer: !on })}
          />
        </SettingRow>
        <SettingRow
          label={t("resource.display.usePlayableFileCache")}
          description={t("resource.settings.playback.cacheHint")}
        >
          <Switch
            aria-label={t("resource.display.usePlayableFileCache")}
            isSelected={!options?.disablePlayableFileCache}
            onValueChange={(on) => void patch({ disablePlayableFileCache: !on })}
          />
        </SettingRow>
      </section>
    </div>
  );
}

export function ShortcutSettings() {
  const { options, patch } = useResourceSettings();
  return (
    <div className="resource-behavior-settings">
      <CoverOperationsSettings options={options} onChange={patch} />
      <QuickSetPropertyConfig
        autoAddRecentPropertyValues={options?.autoAddRecentPropertyValues}
        items={options?.customContextMenuItems ?? []}
        onAutoAddChange={(on) => patch({ autoAddRecentPropertyValues: on })}
        onChange={(items) => patch({ customContextMenuItems: items })}
      />
    </div>
  );
}

function DetailLayoutPreview() {
  const { t } = useTranslation();
  const saved = useUiOptionsStore((store) => store.data?.resourceDetailLayout);
  const { blocks, gridCols } = normalizeLayoutConfig(saved);
  const rows = Math.max(1, ...blocks.map((block) => block.rowStart + block.rowSpan));
  return (
    <div className="behavior-layout-preview" aria-hidden="true">
      {blocks.map((block) => (
        <span
          key={block.id}
          data-cover={block.id === "cover"}
          style={{
            insetInlineStart: `${(block.colStart / gridCols) * 100}%`,
            top: `${(block.rowStart / rows) * 100}%`,
            width: `calc(${(Math.min(block.colSpan, gridCols - block.colStart) / gridCols) * 100}% - 2px)`,
            height: `calc(${(block.rowSpan / rows) * 100}% - 2px)`,
          }}
        >
          {block.rowSpan >= rows / 6 && t(`resource.detailLayout.section.${block.id}`)}
        </span>
      ))}
    </div>
  );
}

export function DetailFilterSettings() {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const feedback = useResourceSettingsFeedback();
  const [threshold, setThreshold] = useFilterOptionsThreshold();
  const [draft, setDraft] = useState<string>();
  const saveThreshold = (value: number) => {
    setDraft(undefined);
    if (!Number.isSafeInteger(value) || value < 1 || value === threshold) return;
    const persisted = setThreshold(value);
    void feedback(
      persisted
        ? Promise.resolve()
        : Promise.reject(new Error("Could not save the browser preference")),
    ).catch(() => {
      /* The settings description reports the failed save. */
    });
  };

  return (
    <div className="resource-behavior-settings">
      <section>
        <h3>{t("resource.detailLayout.title")}</h3>
        <div className="behavior-layout-editor">
          <DetailLayoutPreview />
          <div>
            <p className="behavior-setting-hint">{t("resource.settings.details.layoutHint")}</p>
            <Button
              size="sm"
              intent="secondary"
              onPress={() => createPortal(ResourceDetailLayoutConfigModal, {})}
            >
              {t("resource.detailLayout.adjustLayout")}
            </Button>
          </div>
        </div>
      </section>
      <section>
        <h3>{t("resource.settings.details.filter")}</h3>
        <SettingRow
          label={t("resource.settings.details.expanded")}
          description={t("resource.display.filterOptionsCollapseThresholdDesc")}
        >
          <div
            className="behavior-stepper"
            role="group"
            aria-label={t("resource.settings.details.expanded")}
          >
            <Button
              iconOnly
              size="sm"
              intent="ghost"
              isDisabled={threshold <= 1}
              aria-label={t("resource.settings.details.fewer")}
              onPress={() => saveThreshold(threshold - 1)}
            >
              <LuMinus aria-hidden />
            </Button>
            <Input
              aria-label={t("resource.settings.details.expanded")}
              className="behavior-threshold"
              type="number"
              min={1}
              step={1}
              value={draft ?? String(threshold)}
              onValueChange={setDraft}
              onBlur={() => {
                if (draft !== undefined) saveThreshold(Number(draft));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
            />
            <Button
              iconOnly
              size="sm"
              intent="ghost"
              aria-label={t("resource.settings.details.more")}
              isDisabled={threshold >= Number.MAX_SAFE_INTEGER}
              onPress={() => saveThreshold(threshold + 1)}
            >
              <LuPlus aria-hidden />
            </Button>
          </div>
        </SettingRow>
        <div className="behavior-setting-row">
          <p className="behavior-setting-hint">
            {t("resource.settings.details.scope", { count: DEFAULT_FILTER_OPTIONS_THRESHOLD })}
          </p>
          <Button
            size="sm"
            intent="ghost"
            isDisabled={threshold === DEFAULT_FILTER_OPTIONS_THRESHOLD}
            onPress={() => saveThreshold(DEFAULT_FILTER_OPTIONS_THRESHOLD)}
          >
            {t("resource.display.reset")}
          </Button>
        </div>
      </section>
    </div>
  );
}
