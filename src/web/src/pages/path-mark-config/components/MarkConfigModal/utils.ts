import type { MarkConfig } from "./types";

import { asQuickMatch, quickNeedsText } from "./guided";

import {
  PathMarkType,
  PathMatchMode,
  PropertyValueType,
  PathMarkApplyScope,
  PathMarkValueBasePath,
} from "@/sdk/constants";

type PropertyMarkCompatibilityConfig = {
  valueBasePath?: PathMarkValueBasePath;
  valueMatchMode?: PathMatchMode;
  matchMode?: PathMatchMode;
  layer?: number | null;
  regex?: string | null;
  applyScope?: PathMarkApplyScope;
  valueType?: PropertyValueType;
  valueLayer?: number | null;
  valueRegex?: string | null;
  valueRegexMatchesResourcePath?: boolean;
};

type RawMarkConfig = PropertyMarkCompatibilityConfig & {
  valueMatchMode?: PathMatchMode;
  valueBasePath?: PathMarkValueBasePath;
  pool?: MarkConfig["propertyPool"];
  propertyId?: number;
  fixedValue?: string;
  fsTypeFilter?: MarkConfig["fsTypeFilter"];
  extensions?: string[];
  extensionGroupIds?: number[];
  isResourceBoundary?: boolean;
  mediaLibraryId?: number;
  mediaLibraryIds?: number[];
  layerToMediaLibrary?: number;
  regexToMediaLibrary?: string;
};

/**
 * V220 property marks did not persist an applicability selector. During the migration those marks
 * were applied to every resource under the mark path, so preserve that meaning when the legacy
 * shape is read by the current editor and preview.
 */
export const normalizeLegacyPropertyMarkConfig = <T extends PropertyMarkCompatibilityConfig>(
  config: T,
  markType: PathMarkType,
): T => {
  const hasLayer = config.layer !== undefined && config.layer !== null;
  const hasRegex = typeof config.regex === "string" && config.regex.length > 0;
  const hasValueLayer = config.valueLayer !== undefined && config.valueLayer !== null;
  const hasValueRegex = typeof config.valueRegex === "string" && config.valueRegex.length > 0;
  const isLegacyV220PropertyMark =
    markType === PathMarkType.Property &&
    config.valueType === PropertyValueType.Dynamic &&
    (config.valueBasePath ?? PathMarkValueBasePath.MarkPath) === PathMarkValueBasePath.MarkPath &&
    config.valueMatchMode == null &&
    (config.applyScope ?? PathMarkApplyScope.MatchedOnly) === PathMarkApplyScope.MatchedOnly &&
    !hasLayer &&
    !hasRegex &&
    ((config.matchMode === PathMatchMode.Layer && hasValueLayer) ||
      (config.matchMode === PathMatchMode.Regex && hasValueRegex));

  if (!isLegacyV220PropertyMark) {
    return config;
  }

  return {
    ...config,
    matchMode: PathMatchMode.Layer,
    layer: 0,
    regex: undefined,
    applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
    valueRegexMatchesResourcePath:
      config.matchMode === PathMatchMode.Regex && hasValueRegex
        ? true
        : config.valueRegexMatchesResourcePath,
  } as T;
};

// The transfer service preserves ConfigJson verbatim. Older .NET writers used PascalCase,
// while web-created marks use camelCase. Normalize only the top-level field names, never
// the contents of a regex or a serialized fixed value.
export function readMarkConfig(json: string, markType?: PathMarkType) {
  const raw = JSON.parse(json);

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid path mark");
  const config = Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key.charAt(0).toLowerCase() + key.slice(1), value]),
  ) as RawMarkConfig;

  // Numeric enum strings are also accepted by the server.
  for (const field of ["matchMode", "valueMatchMode"] as const) {
    const mode = config[field];

    if (typeof mode !== "string") continue;
    const number = Number(mode);

    config[field] = Number.isNaN(number)
      ? PathMatchMode[mode as keyof typeof PathMatchMode]
      : number;
  }

  return markType === undefined ? config : normalizeLegacyPropertyMarkConfig(config, markType);
}

export const parseMarkConfig = (configJson?: string, markType?: PathMarkType): MarkConfig => {
  try {
    const isNewMark = configJson === undefined;
    const config: RawMarkConfig = isNewMark ? {} : readMarkConfig(configJson, markType);

    const result: MarkConfig = {
      matchMode: config.matchMode ?? PathMatchMode.Layer,
      unreadable:
        !isNewMark &&
        config.matchMode !== PathMatchMode.Layer &&
        config.matchMode !== PathMatchMode.Regex,
      layer: config.layer ?? (isNewMark ? 0 : undefined),
      regex: config.regex ?? (isNewMark ? "" : undefined),
      applyScope: config.applyScope ?? PathMarkApplyScope.MatchedOnly,
      propertyPool: config.pool,
      propertyId: config.propertyId,
      valueType: config.valueType ?? PropertyValueType.Fixed,
      fixedValue: config.fixedValue ?? "",
      valueMatchMode: config.valueRegexMatchesResourcePath
        ? PathMatchMode.Regex
        : (config.valueMatchMode ??
          (markType === PathMarkType.MediaLibrary
            ? (config.matchMode ?? PathMatchMode.Layer)
            : config.valueRegex
              ? PathMatchMode.Regex
              : PathMatchMode.Layer)),
      valueBasePath: config.valueBasePath ?? PathMarkValueBasePath.MarkPath,
      valueLayer: config.valueLayer ?? (isNewMark ? 0 : undefined),
      valueRegex: config.valueRegex ?? "",
      valueRegexMatchesResourcePath: config.valueRegexMatchesResourcePath ?? false,
      fsTypeFilter: config.fsTypeFilter,
      extensions: config.extensions ?? [],
      extensionGroupIds: config.extensionGroupIds ?? [],
      isResourceBoundary: config.isResourceBoundary ?? false,
      mediaLibraryId: config.mediaLibraryId,
      mediaLibraryIds:
        config.mediaLibraryIds ?? (config.mediaLibraryId ? [config.mediaLibraryId] : undefined),
      mediaLibraryValueType: config.valueType ?? PropertyValueType.Fixed,
      layerToMediaLibrary: config.layerToMediaLibrary ?? 0,
      regexToMediaLibrary: config.regexToMediaLibrary ?? "",
    };

    if (markType != null && result.matchMode === PathMatchMode.Regex) {
      const quick = asQuickMatch(result, markType);

      if (quick) result.quick = quick;
    }

    return result;
  } catch {
    return {
      unreadable: true,
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedOnly,
      valueType: PropertyValueType.Fixed,
      valueMatchMode: PathMatchMode.Layer,
      valueLayer: 0,
    };
  }
};

export const hasValidValueExtractor = (config: MarkConfig, markType: PathMarkType): boolean => {
  const valueType =
    markType === PathMarkType.MediaLibrary ? config.mediaLibraryValueType : config.valueType;

  if (markType === PathMarkType.Resource || valueType !== PropertyValueType.Dynamic) {
    return true;
  }

  if (config.valueMatchMode === PathMatchMode.Regex) {
    return Boolean(
      (markType === PathMarkType.MediaLibrary
        ? config.regexToMediaLibrary
        : config.valueRegex
      )?.trim(),
    );
  }

  const layer =
    markType === PathMarkType.MediaLibrary ? config.layerToMediaLibrary : config.valueLayer;

  return (
    config.valueMatchMode === PathMatchMode.Layer &&
    typeof layer === "number" &&
    Number.isInteger(layer) &&
    (config.valueBasePath !== PathMarkValueBasePath.ResourcePath || layer <= 0)
  );
};

// Kept for callers validating existing property-only forms.
export const hasValidPropertyValueExtractor = hasValidValueExtractor;

export const getPreviewConfigurationHint = (config: MarkConfig, markType: PathMarkType) => {
  if (config.quick && quickNeedsText(config.quick) && !config.quick.text.trim())
    return "pathMarkGuide.enterName";
  if (config.quick && quickNeedsText(config.quick) && config.quick.text.includes("/"))
    return "pathMarkGuide.onlyName";
  if (config.matchMode === PathMatchMode.Regex && !config.regex?.trim())
    return "pathMarkGuide.enterRegex";
  if (
    config.matchMode === PathMatchMode.Layer &&
    config.layer != null &&
    !Number.isInteger(config.layer)
  )
    return "pathMarkGuide.enterLayer";
  if (
    markType === PathMarkType.MediaLibrary &&
    (config.mediaLibraryValueType ?? PropertyValueType.Fixed) === PropertyValueType.Fixed
  ) {
    const ids = config.mediaLibraryIds ?? (config.mediaLibraryId ? [config.mediaLibraryId] : []);

    if (!ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      return "pathMarkConfig.preview.configureMediaLibraries";
    }
  }
  if (markType !== PathMarkType.Property) return undefined;
  if (!config.propertyPool || !config.propertyId) return "pathMarkConfig.preview.configureProperty";
  if (
    (config.valueType ?? PropertyValueType.Fixed) === PropertyValueType.Fixed &&
    !String(config.fixedValue ?? "").trim()
  )
    return "pathMarkConfig.preview.configureValue";

  return undefined;
};

export const buildConfigJson = (config: MarkConfig, markType: PathMarkType): string => {
  if (markType === PathMarkType.Resource) {
    return JSON.stringify({
      matchMode: config.matchMode,
      layer: config.matchMode === PathMatchMode.Layer ? config.layer : undefined,
      regex: config.matchMode === PathMatchMode.Regex ? config.regex : undefined,
      fsTypeFilter: config.fsTypeFilter,
      extensions: config.extensions,
      extensionGroupIds: config.extensionGroupIds,
      applyScope: config.applyScope ?? PathMarkApplyScope.MatchedOnly,
      isResourceBoundary: config.isResourceBoundary ?? false,
    });
  } else if (markType === PathMarkType.MediaLibrary) {
    const mediaLibraryIds =
      config.mediaLibraryIds ?? (config.mediaLibraryId ? [config.mediaLibraryId] : []);

    return JSON.stringify({
      matchMode: config.matchMode,
      layer: config.matchMode === PathMatchMode.Layer ? config.layer : undefined,
      regex: config.matchMode === PathMatchMode.Regex ? config.regex : undefined,
      valueType: config.mediaLibraryValueType,
      valueBasePath: config.valueBasePath ?? PathMarkValueBasePath.MarkPath,
      valueMatchMode: config.valueMatchMode ?? config.matchMode,
      mediaLibraryId:
        config.mediaLibraryValueType === PropertyValueType.Fixed ? mediaLibraryIds[0] : undefined,
      mediaLibraryIds:
        config.mediaLibraryValueType === PropertyValueType.Fixed ? mediaLibraryIds : undefined,
      layerToMediaLibrary:
        config.mediaLibraryValueType === PropertyValueType.Dynamic &&
        (config.valueMatchMode ?? config.matchMode) === PathMatchMode.Layer
          ? config.layerToMediaLibrary
          : undefined,
      regexToMediaLibrary:
        config.mediaLibraryValueType === PropertyValueType.Dynamic &&
        (config.valueMatchMode ?? config.matchMode) === PathMatchMode.Regex
          ? config.regexToMediaLibrary
          : undefined,
      applyScope: config.applyScope ?? PathMarkApplyScope.MatchedOnly,
    });
  } else {
    // Property type
    return JSON.stringify({
      matchMode: config.matchMode,
      layer: config.matchMode === PathMatchMode.Layer ? config.layer : undefined,
      regex: config.matchMode === PathMatchMode.Regex ? config.regex : undefined,
      pool: config.propertyPool,
      propertyId: config.propertyId,
      valueType: config.valueType,
      valueBasePath: config.valueBasePath ?? PathMarkValueBasePath.MarkPath,
      valueMatchMode: config.valueMatchMode,
      fixedValue: config.fixedValue,
      valueLayer: config.valueMatchMode === PathMatchMode.Regex ? undefined : config.valueLayer,
      valueRegex: config.valueMatchMode === PathMatchMode.Regex ? config.valueRegex : undefined,
      valueRegexMatchesResourcePath:
        config.valueType === PropertyValueType.Dynamic &&
        config.valueMatchMode === PathMatchMode.Regex &&
        config.valueRegexMatchesResourcePath
          ? true
          : undefined,
      applyScope: config.applyScope ?? PathMarkApplyScope.MatchedOnly,
    });
  }
};
