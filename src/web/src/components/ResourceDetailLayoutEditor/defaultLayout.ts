import type {
  BlockPlacement,
  CompactLayoutOverride,
  DetailLayoutConfig,
  SectionId,
  SectionMeta,
} from "./types";

import {
  COMPACT_DEFAULT_GAP,
  COMPACT_DEFAULT_GRID_COLS,
  hasCompactCustomization,
} from "./responsive";

export const ALL_SECTIONS: SectionMeta[] = [
  { id: "cover", label: "Cover", heightBehavior: "fixed" },
  { id: "name", label: "Name", heightBehavior: "fixed" },
  { id: "rating", label: "Rating", heightBehavior: "fixed" },
  { id: "likeCount", label: "Likes", heightBehavior: "fixed" },
  { id: "seenInList", label: "List visibility history", heightBehavior: "fixed" },
  { id: "actions", label: "Actions", heightBehavior: "fixed" },
  { id: "acquisition", label: "Acquisition", heightBehavior: "dynamic" },
  { id: "basicInfo", label: "Basic Info", heightBehavior: "fixed" },
  { id: "hierarchy", label: "Hierarchy", heightBehavior: "dynamic" },
  { id: "introduction", label: "Introduction", heightBehavior: "dynamic" },
  { id: "playedAt", label: "Played At", heightBehavior: "fixed" },
  { id: "properties", label: "Properties", heightBehavior: "dynamic" },
  { id: "relatedDataCards", label: "Related Data Cards", heightBehavior: "dynamic" },
  { id: "mediaLibs", label: "Media Libraries", heightBehavior: "dynamic" },
  { id: "collections", label: "Collections", heightBehavior: "dynamic" },
  { id: "profiles", label: "Profiles", heightBehavior: "dynamic" },
];

export const SECTION_HEIGHT_BEHAVIOR: Record<SectionId, "fixed" | "dynamic"> = ALL_SECTIONS.reduce(
  (acc, s) => {
    acc[s.id] = s.heightBehavior;

    return acc;
  },
  {} as Record<SectionId, "fixed" | "dynamic">,
);

const VALID_SECTION_IDS = new Set<SectionId>(ALL_SECTIONS.map((s) => s.id));

export type DetailLayoutPresetId = "hero" | "splitWorkspace" | "threeColumn";

export type DetailLayoutPreset = {
  id: DetailLayoutPresetId;
  config: DetailLayoutConfig;
};

/**
 * Preset B (Default): Wide-screen Hero header (3:9) over a parallel properties + inspector rail (9:3).
 * Maximizes desktop horizontal real estate so cover, title, engagement signals, primary actions,
 * intro, properties, and organization metadata stay visible above the fold with minimal scrolling.
 */
export const HERO_LAYOUT: DetailLayoutConfig = {
  modalWidthPercent: 86,
  modalHeightPercent: 86,
  gridCols: 12,
  gap: 14,
  blocks: [
    { id: "cover", colStart: 0, colSpan: 3, rowStart: 0, rowSpan: 5 },
    { id: "name", colStart: 3, colSpan: 9, rowStart: 0, rowSpan: 1 },
    { id: "hierarchy", colStart: 3, colSpan: 9, rowStart: 1, rowSpan: 1 },
    { id: "rating", colStart: 3, colSpan: 2, rowStart: 2, rowSpan: 1 },
    { id: "likeCount", colStart: 5, colSpan: 2, rowStart: 2, rowSpan: 1 },
    { id: "seenInList", colStart: 7, colSpan: 2, rowStart: 2, rowSpan: 1 },
    { id: "playedAt", colStart: 9, colSpan: 3, rowStart: 2, rowSpan: 1 },
    { id: "actions", colStart: 3, colSpan: 9, rowStart: 3, rowSpan: 1 },
    { id: "introduction", colStart: 3, colSpan: 9, rowStart: 4, rowSpan: 2 },
    { id: "properties", colStart: 0, colSpan: 9, rowStart: 6, rowSpan: 7 },
    { id: "acquisition", colStart: 0, colSpan: 9, rowStart: 13, rowSpan: 3 },
    { id: "mediaLibs", colStart: 9, colSpan: 3, rowStart: 6, rowSpan: 2 },
    { id: "collections", colStart: 9, colSpan: 3, rowStart: 8, rowSpan: 2 },
    { id: "profiles", colStart: 9, colSpan: 3, rowStart: 10, rowSpan: 2 },
    { id: "basicInfo", colStart: 9, colSpan: 3, rowStart: 12, rowSpan: 3 },
    { id: "relatedDataCards", colStart: 0, colSpan: 12, rowStart: 16, rowSpan: 4 },
  ],
  hidden: [],
};

/**
 * Preset A (v1): Media Library Split Workspace (4 : 8).
 * Left column keeps cover, immediate primary playback actions, rating/likes/visibility,
 * and organization chips (libraries, collections, profiles); right column focuses on
 * title, playback/time strip, intro, 3-column properties, and related cards.
 */
export const SPLIT_WORKSPACE_LAYOUT: DetailLayoutConfig = {
  modalWidthPercent: 84,
  modalHeightPercent: 86,
  gridCols: 12,
  gap: 14,
  blocks: [
    { id: "cover", colStart: 0, colSpan: 4, rowStart: 0, rowSpan: 5 },
    { id: "actions", colStart: 0, colSpan: 4, rowStart: 5, rowSpan: 2 },
    { id: "rating", colStart: 0, colSpan: 4, rowStart: 7, rowSpan: 1 },
    { id: "likeCount", colStart: 0, colSpan: 2, rowStart: 8, rowSpan: 1 },
    { id: "seenInList", colStart: 2, colSpan: 2, rowStart: 8, rowSpan: 1 },
    { id: "mediaLibs", colStart: 0, colSpan: 4, rowStart: 9, rowSpan: 2 },
    { id: "collections", colStart: 0, colSpan: 4, rowStart: 11, rowSpan: 2 },
    { id: "profiles", colStart: 0, colSpan: 4, rowStart: 13, rowSpan: 2 },
    { id: "name", colStart: 4, colSpan: 8, rowStart: 0, rowSpan: 1 },
    { id: "hierarchy", colStart: 4, colSpan: 8, rowStart: 1, rowSpan: 1 },
    { id: "playedAt", colStart: 4, colSpan: 8, rowStart: 2, rowSpan: 1 },
    { id: "basicInfo", colStart: 4, colSpan: 8, rowStart: 3, rowSpan: 2 },
    { id: "introduction", colStart: 4, colSpan: 8, rowStart: 5, rowSpan: 2 },
    { id: "properties", colStart: 4, colSpan: 8, rowStart: 7, rowSpan: 7 },
    { id: "acquisition", colStart: 4, colSpan: 8, rowStart: 14, rowSpan: 3 },
    { id: "relatedDataCards", colStart: 4, colSpan: 8, rowStart: 17, rowSpan: 4 },
  ],
  hidden: [],
};

/**
 * Preset A (v2): Ultra-wide 3-column cockpit (3 : 6 : 3).
 * Left rail: cover, primary actions, rating & likes.
 * Center: title, hierarchy, intro, properties & related cards.
 * Right rail: playback status, libraries, collections, profiles & timestamps.
 */
export const THREE_COLUMN_LAYOUT: DetailLayoutConfig = {
  modalWidthPercent: 88,
  modalHeightPercent: 86,
  gridCols: 12,
  gap: 14,
  blocks: [
    { id: "cover", colStart: 0, colSpan: 3, rowStart: 0, rowSpan: 5 },
    { id: "actions", colStart: 0, colSpan: 3, rowStart: 5, rowSpan: 2 },
    { id: "rating", colStart: 0, colSpan: 3, rowStart: 7, rowSpan: 1 },
    { id: "likeCount", colStart: 0, colSpan: 3, rowStart: 8, rowSpan: 1 },
    { id: "name", colStart: 3, colSpan: 6, rowStart: 0, rowSpan: 1 },
    { id: "hierarchy", colStart: 3, colSpan: 6, rowStart: 1, rowSpan: 1 },
    { id: "introduction", colStart: 3, colSpan: 6, rowStart: 2, rowSpan: 2 },
    { id: "properties", colStart: 3, colSpan: 6, rowStart: 4, rowSpan: 7 },
    { id: "acquisition", colStart: 3, colSpan: 6, rowStart: 11, rowSpan: 3 },
    { id: "relatedDataCards", colStart: 3, colSpan: 6, rowStart: 14, rowSpan: 4 },
    { id: "playedAt", colStart: 9, colSpan: 3, rowStart: 0, rowSpan: 1 },
    { id: "seenInList", colStart: 9, colSpan: 3, rowStart: 1, rowSpan: 1 },
    { id: "mediaLibs", colStart: 9, colSpan: 3, rowStart: 2, rowSpan: 2 },
    { id: "collections", colStart: 9, colSpan: 3, rowStart: 4, rowSpan: 2 },
    { id: "profiles", colStart: 9, colSpan: 3, rowStart: 6, rowSpan: 2 },
    { id: "basicInfo", colStart: 9, colSpan: 3, rowStart: 8, rowSpan: 3 },
  ],
  hidden: [],
};

export const DETAIL_LAYOUT_PRESETS: DetailLayoutPreset[] = [
  { id: "hero", config: HERO_LAYOUT },
  { id: "splitWorkspace", config: SPLIT_WORKSPACE_LAYOUT },
  { id: "threeColumn", config: THREE_COLUMN_LAYOUT },
];

export const DEFAULT_LAYOUT: DetailLayoutConfig = HERO_LAYOUT;

export function cloneDetailLayoutConfig(config: DetailLayoutConfig): DetailLayoutConfig {
  return {
    ...config,
    blocks: config.blocks.map((b) => ({ ...b })),
    hidden: config.hidden.map((h) => ({ ...h })),
    ...(config.compact
      ? {
          compact: {
            ...config.compact,
            blocks: config.compact.blocks.map((b) => ({ ...b })),
            hidden: config.compact.hidden.map((h) => ({ ...h })),
            overriddenSections: [...config.compact.overriddenSections],
          },
        }
      : {}),
  };
}

function samePlacements(a: BlockPlacement[], b: BlockPlacement[]): boolean {
  if (a.length !== b.length) return false;
  const sortKey = (x: BlockPlacement) =>
    `${x.id}:${x.colStart}:${x.colSpan}:${x.rowStart}:${x.rowSpan}:${!!x.autoExpand}`;
  const sa = a.map(sortKey).sort();
  const sb = b.map(sortKey).sort();

  return sa.every((v, idx) => v === sb[idx]);
}

export function matchDetailLayoutPreset(config: DetailLayoutConfig): DetailLayoutPresetId | null {
  if (hasCompactCustomization(config)) return null;

  for (const preset of DETAIL_LAYOUT_PRESETS) {
    const p = preset.config;

    if (
      config.modalWidthPercent === p.modalWidthPercent &&
      config.modalHeightPercent === p.modalHeightPercent &&
      config.gridCols === p.gridCols &&
      config.gap === p.gap &&
      samePlacements(config.blocks, p.blocks) &&
      samePlacements(config.hidden, p.hidden)
    ) {
      return preset.id;
    }
  }

  return null;
}

function normalizeCompactOverride(raw: unknown): CompactLayoutOverride | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const c = raw as Partial<CompactLayoutOverride>;
  const gridCols = Math.max(1, Math.min(12, Number(c.gridCols) || COMPACT_DEFAULT_GRID_COLS));
  const gap = Math.max(0, Number.isFinite(c.gap) ? Number(c.gap) : COMPACT_DEFAULT_GAP);

  const sanitizePlacement = (b: BlockPlacement): BlockPlacement => {
    const colSpan = Math.max(1, Math.min(gridCols, b.colSpan ?? gridCols));
    const colStart = Math.max(0, Math.min(gridCols - colSpan, b.colStart ?? 0));

    return {
      id: b.id,
      colStart,
      colSpan,
      rowStart: Math.max(0, b.rowStart ?? 0),
      rowSpan: Math.max(1, b.rowSpan ?? 1),
      ...(b.id === "introduction" && b.autoExpand === true ? { autoExpand: true } : {}),
    };
  };

  const blocks: BlockPlacement[] = Array.isArray(c.blocks)
    ? c.blocks.filter((b) => b && VALID_SECTION_IDS.has(b.id)).map(sanitizePlacement)
    : [];

  const hidden: BlockPlacement[] = Array.isArray(c.hidden)
    ? c.hidden.filter((h) => h && VALID_SECTION_IDS.has(h.id)).map(sanitizePlacement)
    : [];

  const overriddenSections: SectionId[] = Array.isArray(c.overriddenSections)
    ? Array.from(
        new Set(c.overriddenSections.filter((id): id is SectionId => VALID_SECTION_IDS.has(id))),
      )
    : [];

  const modalWidthPercent =
    typeof c.modalWidthPercent === "number" && Number.isFinite(c.modalWidthPercent)
      ? Math.max(30, Math.min(100, Math.round(c.modalWidthPercent)))
      : undefined;
  const modalHeightPercent =
    typeof c.modalHeightPercent === "number" && Number.isFinite(c.modalHeightPercent)
      ? Math.max(30, Math.min(100, Math.round(c.modalHeightPercent)))
      : undefined;

  const normalized: CompactLayoutOverride = {
    ...(modalWidthPercent != null ? { modalWidthPercent } : {}),
    ...(modalHeightPercent != null ? { modalHeightPercent } : {}),
    gridCols,
    gap,
    blocks,
    hidden,
    overriddenSections,
  };

  const hasCustom =
    overriddenSections.length > 0 ||
    gap !== COMPACT_DEFAULT_GAP ||
    gridCols !== COMPACT_DEFAULT_GRID_COLS ||
    modalWidthPercent != null ||
    modalHeightPercent != null;

  return hasCustom ? normalized : undefined;
}

// Tolerant reader for stored layouts. Sanitizes block/hidden entries, drops
// unknown section ids, and falls back to DEFAULT_LAYOUT for empty legacy
// configurations. A layout with only hidden blocks is an intentional choice.
export function normalizeLayoutConfig(raw: unknown): DetailLayoutConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_LAYOUT;
  const r = raw as Partial<DetailLayoutConfig>;
  const gridCols = r.gridCols ?? DEFAULT_LAYOUT.gridCols;

  const blocks: BlockPlacement[] = Array.isArray(r.blocks)
    ? r.blocks
        .filter((b) => b && VALID_SECTION_IDS.has(b.id))
        .map((b) => ({
          id: b.id,
          colStart: Math.max(0, Math.min(gridCols - 1, b.colStart ?? 0)),
          colSpan: Math.max(1, Math.min(gridCols, b.colSpan ?? 1)),
          rowStart: Math.max(0, b.rowStart ?? 0),
          rowSpan: Math.max(1, b.rowSpan ?? 1),
          ...(b.id === "introduction" && b.autoExpand === true ? { autoExpand: true } : {}),
        }))
    : [];

  const hidden: BlockPlacement[] = Array.isArray(r.hidden)
    ? r.hidden
        .filter((h) => h && VALID_SECTION_IDS.has(h.id))
        .map((h) => ({
          id: h.id,
          colStart: h.colStart ?? 0,
          colSpan: h.colSpan ?? 4,
          rowStart: h.rowStart ?? 0,
          rowSpan: h.rowSpan ?? 2,
          ...(h.id === "introduction" && h.autoExpand === true ? { autoExpand: true } : {}),
        }))
    : [];

  if (blocks.length === 0 && hidden.length === 0) return DEFAULT_LAYOUT;

  const compact = normalizeCompactOverride(r.compact);

  return {
    modalWidthPercent: r.modalWidthPercent ?? DEFAULT_LAYOUT.modalWidthPercent,
    modalHeightPercent: r.modalHeightPercent ?? DEFAULT_LAYOUT.modalHeightPercent,
    gridCols,
    gap: r.gap ?? DEFAULT_LAYOUT.gap,
    blocks,
    hidden,
    ...(compact ? { compact } : {}),
  };
}
