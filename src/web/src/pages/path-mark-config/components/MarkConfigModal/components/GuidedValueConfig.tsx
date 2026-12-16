import type { ReactNode } from "react";
import type { MarkConfig } from "../types";

import DynamicValueConfig from "./DynamicValueConfig";
import GuidedSection from "./GuidedSection";

import { Button, Radio, RadioGroup } from "@/components/bakaui";
import {
  PathMarkType,
  PathMarkValueBasePath,
  PathMatchMode,
  PropertyValueType,
} from "@/sdk/constants";

type Props = {
  config: MarkConfig;
  markType: PathMarkType.Property | PathMarkType.MediaLibrary;
  updateConfig: (patch: Partial<MarkConfig>) => void;
  t: (key: string) => string;
  children: ReactNode;
};

const shortcuts = [
  { key: "parent", base: PathMarkValueBasePath.ResourcePath, layer: -1 },
  { key: "self", base: PathMarkValueBasePath.ResourcePath, layer: 0 },
  { key: "mark", base: PathMarkValueBasePath.MarkPath, layer: 0 },
  { key: "first", base: PathMarkValueBasePath.MarkPath, layer: 1 },
] as const;

export default function GuidedValueConfig({ config, markType, updateConfig, t, children }: Props) {
  const library = markType === PathMarkType.MediaLibrary;
  const scope = library ? "library" : "property";
  const valueType =
    (library ? config.mediaLibraryValueType : config.valueType) ?? PropertyValueType.Fixed;
  const fixed = valueType === PropertyValueType.Fixed;
  const base = config.valueBasePath ?? PathMarkValueBasePath.MarkPath;
  const layer = library ? config.layerToMediaLibrary : config.valueLayer;
  const regex = library ? config.regexToMediaLibrary : config.valueRegex;
  const legacy = !library && config.valueRegexMatchesResourcePath;
  const byRegex = legacy || config.valueMatchMode === PathMatchMode.Regex;
  const shortcut =
    !fixed && !byRegex && config.valueMatchMode === PathMatchMode.Layer
      ? shortcuts.find((option) => option.base === base && option.layer === layer)
      : undefined;
  const custom = !fixed && !shortcut;
  const anchor = t(
    legacy
      ? "pathMarkConfig.value.legacyTitle"
      : base === PathMarkValueBasePath.ResourcePath
        ? "pathMarkConfig.value.resourcePath"
        : "pathMarkConfig.value.markPath",
  );
  const summary = byRegex
    ? [
        anchor,
        t("pathMarkConfig.label.valueRegex"),
        regex || t("pathMarkConfig.error.valueRegexRequired"),
      ].join(" · ")
    : [
        anchor,
        t("pathMarkConfig.label.valueLayer"),
        layer ?? t("pathMarkConfig.error.valueLayerRequired"),
      ].join(" · ");

  const setType = (type: PropertyValueType) =>
    updateConfig(library ? { mediaLibraryValueType: type } : { valueType: type });
  // Only an explicit shortcut changes the extraction rule. Retain the fixed value,
  // selected libraries, and any regex draft when switching how the value is obtained.
  const select = (option: (typeof shortcuts)[number]) =>
    updateConfig({
      valueBasePath: option.base,
      valueMatchMode: PathMatchMode.Layer,
      ...(library
        ? { mediaLibraryValueType: PropertyValueType.Dynamic, layerToMediaLibrary: option.layer }
        : {
            valueType: PropertyValueType.Dynamic,
            valueLayer: option.layer,
            valueRegexMatchesResourcePath: false,
          }),
    });
  const choice = (key: string, label: string, selected: boolean, onPress: () => void) => (
    <Button
      key={key}
      aria-pressed={selected}
      className="h-auto min-h-7 min-w-0 max-w-full whitespace-normal px-2 py-1 text-xs"
      color={selected ? "primary" : "default"}
      size="sm"
      variant="flat"
      onPress={onPress}
    >
      {label}
    </Button>
  );
  const fixedLabel = t(`pathMarkValues.${scope}.fixed`);
  // The section asks for confirmation before discarding a custom extractor.
  // Keep the matching rule, property selection and any previous fixed values.
  const replaceCustom = () =>
    updateConfig({
      valueBasePath: PathMarkValueBasePath.MarkPath,
      valueMatchMode: PathMatchMode.Layer,
      ...(library
        ? {
            mediaLibraryValueType: PropertyValueType.Fixed,
            layerToMediaLibrary: 0,
            regexToMediaLibrary: undefined,
          }
        : {
            valueType: PropertyValueType.Fixed,
            valueLayer: 0,
            valueRegex: undefined,
            valueRegexMatchesResourcePath: false,
          }),
    });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <GuidedSection
        advanced={
          <div className="flex min-w-0 flex-col gap-3">
            <RadioGroup
              label={t("pathMarkConfig.label.valueType")}
              orientation="horizontal"
              size="sm"
              value={String(valueType)}
              onValueChange={(value) => setType(Number(value))}
            >
              <Radio value={String(PropertyValueType.Fixed)}>{fixedLabel}</Radio>
              <Radio value={String(PropertyValueType.Dynamic)}>
                {t(`pathMarkValues.${scope}.dynamic`)}
              </Radio>
            </RadioGroup>
            {!fixed && (
              <DynamicValueConfig
                config={config}
                markType={markType}
                t={t}
                updateConfig={updateConfig}
              />
            )}
          </div>
        }
        custom={custom}
        summary={custom ? summary : undefined}
        title={t(`pathMarkValues.${scope}.title`)}
        onReplace={replaceCustom}
      >
        <div className="flex flex-wrap gap-1.5">
          {choice("fixed", fixedLabel, fixed, () => setType(PropertyValueType.Fixed))}
          {shortcuts.map((option) =>
            choice(option.key, t(`pathMarkValues.quick.${option.key}`), option === shortcut, () =>
              select(option),
            ),
          )}
        </div>
        {shortcut && (
          <p className="text-xs leading-relaxed text-default-500">
            {t(`pathMarkValues.hint.${shortcut.key}`)}
          </p>
        )}
      </GuidedSection>
      {fixed
        ? children
        : library && (
            <p className="text-xs leading-relaxed text-warning-700">
              {t("pathMarkValues.library.autoCreate")}
            </p>
          )}
    </div>
  );
}
