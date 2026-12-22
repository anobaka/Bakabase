import type {
  BlockPlacement,
  CompactLayoutOverride,
  DetailLayoutBreakpoint,
  DetailLayoutConfig,
  SectionId,
} from "./types";

import { clampSpan, settleLayout } from "./masonry";

export const COMPACT_BREAKPOINT_PX = 880;
export const MOBILE_BREAKPOINT_PX = 600;
export const COMPACT_DEFAULT_GRID_COLS = 4;
export const COMPACT_DEFAULT_GAP = 10;
export const COMPACT_TABLET_MODAL_WIDTH_PERCENT = 94;
export const COMPACT_TABLET_MODAL_HEIGHT_PERCENT = 90;
export const COMPACT_MOBILE_MODAL_WIDTH_PERCENT = 98;
export const COMPACT_MOBILE_MODAL_HEIGHT_PERCENT = 94;

// Auto-derived compact row spans. The introduction inherits its preview
// height and display mode from wide until explicitly customized.
const COMPACT_DEFAULT_ROW_SPAN: Record<SectionId, number> = {
  cover: 2,
  name: 1,
  hierarchy: 1,
  rating: 1,
  likeCount: 1,
  seenInList: 1,
  playedAt: 1,
  actions: 1,
  introduction: 2,
  properties: 4,
  acquisition: 2,
  mediaLibs: 2,
  collections: 2,
  profiles: 2,
  basicInfo: 2,
  relatedDataCards: 3,
};

// Lightweight always-present status chips that pair cleanly side-by-side (2+2)
// on narrow viewports when adjacent in reading order.
const COMPACT_PAIRABLE_SECTIONS = new Set<SectionId>(["likeCount", "seenInList"]);

export type ResolvedResponsiveDetailLayout = {
  breakpoint: DetailLayoutBreakpoint;
  isCompact: boolean;
  isMobile: boolean;
  layout: DetailLayoutConfig;
  modalWidthPercent: number;
  modalHeightPercent: number;
};

export function getCompactDefaultSpan(
  id: SectionId,
  gridCols = COMPACT_DEFAULT_GRID_COLS,
): { colSpan: number; rowSpan: number } {
  const halfSpan = Math.floor(gridCols / 2);
  const colSpan =
    COMPACT_PAIRABLE_SECTIONS.has(id) && gridCols >= 2 && halfSpan >= 1 ? halfSpan : gridCols;

  return {
    colSpan: clampSpan(colSpan, gridCols),
    rowSpan: COMPACT_DEFAULT_ROW_SPAN[id] ?? 1,
  };
}

export function hasCompactCustomization(config: DetailLayoutConfig): boolean {
  const compact = config.compact;

  if (!compact) return false;

  return (
    compact.overriddenSections.length > 0 ||
    compact.gap !== COMPACT_DEFAULT_GAP ||
    compact.gridCols !== COMPACT_DEFAULT_GRID_COLS ||
    compact.modalWidthPercent != null ||
    compact.modalHeightPercent != null
  );
}

export function pruneCompactIfDefault(config: DetailLayoutConfig): DetailLayoutConfig {
  if (!hasCompactCustomization(config)) {
    const { compact: _removed, ...rest } = config;

    return rest;
  }

  return config;
}

export function getOverriddenCompactSections(config: DetailLayoutConfig): Set<SectionId> {
  return new Set(config.compact?.overriddenSections ?? []);
}

/**
 * Derive natural top-to-bottom reading order from any wide layout while
 * neutralizing pure visual height inflation (e.g. a 5-row cover block pushing
 * the actions block directly underneath it below properties in sidebars).
 */
export function orderWideBlocksForCompact(blocks: BlockPlacement[]): BlockPlacement[] {
  if (blocks.length <= 1) return [...blocks];

  const compressed = settleLayout(
    blocks.map((b) => ({
      ...b,
      rowSpan: Math.min(Math.max(1, b.rowSpan), 2),
    })),
  );
  const virtualPos = new Map<SectionId, BlockPlacement>();

  for (const b of compressed) {
    virtualPos.set(b.id, b);
  }

  return [...blocks].sort((a, b) => {
    const va = virtualPos.get(a.id) ?? a;
    const vb = virtualPos.get(b.id) ?? b;

    return va.rowStart - vb.rowStart || va.colStart - vb.colStart;
  });
}

type DeriveCompactOptions = {
  excludeFromDerived?: ReadonlySet<SectionId>;
  gridCols?: number;
  gap?: number;
};

/**
 * Auto-derive a clean 4-column compact layout from a wide layout config.
 * Adjacent pairable status chips share a row (2+2); content sections span full width.
 */
export function deriveCompactLayout(
  wide: DetailLayoutConfig,
  options?: DeriveCompactOptions,
): DetailLayoutConfig {
  const gridCols = Math.max(1, options?.gridCols ?? wide.compact?.gridCols ?? COMPACT_DEFAULT_GRID_COLS);
  const gap = Math.max(0, options?.gap ?? wide.compact?.gap ?? COMPACT_DEFAULT_GAP);
  const exclude = options?.excludeFromDerived;

  const orderedVisible = orderWideBlocksForCompact(wide.blocks).filter(
    (b) => !exclude || !exclude.has(b.id),
  );

  const blocks: BlockPlacement[] = [];
  const halfSpan = Math.floor(gridCols / 2);
  let cursorRow = 0;
  let i = 0;

  while (i < orderedVisible.length) {
    const current = orderedVisible[i]!;
    const next = orderedVisible[i + 1];

    if (
      gridCols >= 2 &&
      halfSpan >= 1 &&
      COMPACT_PAIRABLE_SECTIONS.has(current.id) &&
      next &&
      COMPACT_PAIRABLE_SECTIONS.has(next.id)
    ) {
      const rowSpan = Math.max(
        COMPACT_DEFAULT_ROW_SPAN[current.id] ?? 1,
        COMPACT_DEFAULT_ROW_SPAN[next.id] ?? 1,
      );

      blocks.push(
        { id: current.id, colStart: 0, colSpan: halfSpan, rowStart: cursorRow, rowSpan },
        {
          id: next.id,
          colStart: halfSpan,
          colSpan: gridCols - halfSpan,
          rowStart: cursorRow,
          rowSpan,
        },
      );
      cursorRow += rowSpan;
      i += 2;
      continue;
    }

    const rowSpan =
      current.id === "introduction" ? current.rowSpan : (COMPACT_DEFAULT_ROW_SPAN[current.id] ?? 1);

    blocks.push({
      ...current,
      colStart: 0,
      colSpan: gridCols,
      rowStart: cursorRow,
      rowSpan,
    });
    cursorRow += rowSpan;
    i += 1;
  }

  const hidden: BlockPlacement[] = wide.hidden
    .filter((h) => !exclude || !exclude.has(h.id))
    .map((h) => {
      const span = getCompactDefaultSpan(h.id, gridCols);

      return {
        ...h,
        colStart: 0,
        colSpan: span.colSpan,
        rowStart: 0,
        rowSpan: h.id === "introduction" ? h.rowSpan : span.rowSpan,
      };
    });

  return {
    modalWidthPercent: wide.compact?.modalWidthPercent ?? COMPACT_TABLET_MODAL_WIDTH_PERCENT,
    modalHeightPercent: wide.compact?.modalHeightPercent ?? COMPACT_TABLET_MODAL_HEIGHT_PERCENT,
    gridCols,
    gap,
    blocks,
    hidden,
  };
}

function settleCompactMerged(
  blocks: BlockPlacement[],
  overriddenSet: ReadonlySet<SectionId>,
): BlockPlacement[] {
  const sorted = [...blocks].sort((a, b) => {
    const dr = a.rowStart - b.rowStart;

    if (dr !== 0) return dr;
    const ao = overriddenSet.has(a.id) ? 0 : 1;
    const bo = overriddenSet.has(b.id) ? 0 : 1;

    if (ao !== bo) return ao - bo;

    return a.colStart - b.colStart;
  });

  const settled: BlockPlacement[] = [];

  for (const b of sorted) {
    let minRow = 0;

    for (const p of settled) {
      const overlap = b.colStart < p.colStart + p.colSpan && p.colStart < b.colStart + b.colSpan;

      if (overlap) {
        minRow = Math.max(minRow, p.rowStart + p.rowSpan);
      }
    }

    settled.push({ ...b, rowStart: minRow });
  }

  return settled;
}

/**
 * Resolve the active compact layout by merging per-section compact overrides
 * with auto-derived placements for every section that still follows wide.
 */
export function resolveCompactLayout(wide: DetailLayoutConfig): DetailLayoutConfig {
  const compact = wide.compact;
  const gridCols = Math.max(1, compact?.gridCols ?? COMPACT_DEFAULT_GRID_COLS);
  const gap = Math.max(0, compact?.gap ?? COMPACT_DEFAULT_GAP);
  const rawOverridden = compact?.overriddenSections ?? [];

  if (!compact || rawOverridden.length === 0) {
    return deriveCompactLayout(wide, { gridCols, gap });
  }

  const overriddenBlocksById = new Map<SectionId, BlockPlacement>();
  const overriddenHiddenById = new Map<SectionId, BlockPlacement>();

  for (const b of compact.blocks) {
    const colSpan = clampSpan(b.colSpan, gridCols);
    const colStart = Math.max(0, Math.min(gridCols - colSpan, b.colStart));

    overriddenBlocksById.set(b.id, {
      ...b,
      colStart,
      colSpan,
      rowStart: Math.max(0, b.rowStart),
      rowSpan: Math.max(1, b.rowSpan),
    });
  }
  for (const h of compact.hidden) {
    if (overriddenBlocksById.has(h.id)) continue;
    const colSpan = clampSpan(h.colSpan, gridCols);
    const colStart = Math.max(0, Math.min(gridCols - colSpan, h.colStart));

    overriddenHiddenById.set(h.id, {
      ...h,
      colStart,
      colSpan,
      rowStart: Math.max(0, h.rowStart),
      rowSpan: Math.max(1, h.rowSpan),
    });
  }

  // Only treat an id as overridden if it actually has a stored compact state;
  // malformed ids safely fall back to auto-following wide.
  const effectiveOverridden = new Set<SectionId>();

  for (const id of rawOverridden) {
    if (overriddenBlocksById.has(id) || overriddenHiddenById.has(id)) {
      effectiveOverridden.add(id);
    }
  }

  if (effectiveOverridden.size === 0) {
    return deriveCompactLayout(wide, { gridCols, gap });
  }

  const autoDerived = deriveCompactLayout(wide, {
    excludeFromDerived: effectiveOverridden,
    gridCols,
    gap,
  });

  const overriddenVisible: BlockPlacement[] = [];
  const overriddenHidden: BlockPlacement[] = [];

  for (const id of effectiveOverridden) {
    const visible = overriddenBlocksById.get(id);

    if (visible) {
      overriddenVisible.push(visible);
      continue;
    }
    const hidden = overriddenHiddenById.get(id);

    if (hidden) {
      overriddenHidden.push(hidden);
    }
  }

  const mergedVisible = settleCompactMerged(
    [...overriddenVisible, ...autoDerived.blocks],
    effectiveOverridden,
  );
  const mergedHidden = [...overriddenHidden, ...autoDerived.hidden];

  return {
    modalWidthPercent: compact.modalWidthPercent ?? COMPACT_TABLET_MODAL_WIDTH_PERCENT,
    modalHeightPercent: compact.modalHeightPercent ?? COMPACT_TABLET_MODAL_HEIGHT_PERCENT,
    gridCols,
    gap,
    blocks: mergedVisible,
    hidden: mergedHidden,
  };
}

/**
 * Commit an edit made on the compact canvas (drag, resize, hide, add).
 * Only the explicitly touched section(s) are added to overriddenSections;
 * all already-overridden sections also refresh their settled positions, while
 * untouched auto-following sections stay linked to wide.
 */
export function applyCompactEdit(
  wideConfig: DetailLayoutConfig,
  editedCompact: DetailLayoutConfig,
  touchedIds: SectionId[],
): DetailLayoutConfig {
  const nextOverridden = new Set<SectionId>(wideConfig.compact?.overriddenSections ?? []);

  for (const id of touchedIds) {
    nextOverridden.add(id);
  }

  const visibleById = new Map<SectionId, BlockPlacement>();
  const hiddenById = new Map<SectionId, BlockPlacement>();

  for (const b of editedCompact.blocks) {
    visibleById.set(b.id, { ...b });
  }
  for (const h of editedCompact.hidden) {
    if (!visibleById.has(h.id)) {
      hiddenById.set(h.id, { ...h });
    }
  }

  const storedBlocks: BlockPlacement[] = [];
  const storedHidden: BlockPlacement[] = [];
  const finalOverridden: SectionId[] = [];

  for (const id of nextOverridden) {
    const visible = visibleById.get(id);

    if (visible) {
      storedBlocks.push(visible);
      finalOverridden.push(id);
      continue;
    }
    const hidden = hiddenById.get(id);

    if (hidden) {
      storedHidden.push(hidden);
      finalOverridden.push(id);
    }
  }

  const nextCompact: CompactLayoutOverride = {
    modalWidthPercent: wideConfig.compact?.modalWidthPercent,
    modalHeightPercent: wideConfig.compact?.modalHeightPercent,
    gridCols: editedCompact.gridCols,
    gap: editedCompact.gap,
    blocks: storedBlocks,
    hidden: storedHidden,
    overriddenSections: finalOverridden,
  };

  return pruneCompactIfDefault({
    ...wideConfig,
    compact: nextCompact,
  });
}

export function toggleCompactSectionVisibility(
  wideConfig: DetailLayoutConfig,
  sectionId: SectionId,
): DetailLayoutConfig {
  const resolved = resolveCompactLayout(wideConfig);
  const existingVisible = resolved.blocks.find((b) => b.id === sectionId);

  if (existingVisible) {
    const nextEdited: DetailLayoutConfig = {
      ...resolved,
      blocks: settleLayout(resolved.blocks.filter((b) => b.id !== sectionId)),
      hidden: [...resolved.hidden.filter((h) => h.id !== sectionId), existingVisible],
    };

    return applyCompactEdit(wideConfig, nextEdited, [sectionId]);
  }

  const remembered = resolved.hidden.find((h) => h.id === sectionId);
  const fallbackSpan = getCompactDefaultSpan(sectionId, resolved.gridCols);
  const colSpan = clampSpan(remembered?.colSpan ?? fallbackSpan.colSpan, resolved.gridCols);
  const rowSpan = Math.max(1, remembered?.rowSpan ?? fallbackSpan.rowSpan);
  const bottomRow = resolved.blocks.reduce((m, b) => Math.max(m, b.rowStart + b.rowSpan), 0);

  const restored: BlockPlacement = {
    ...remembered,
    id: sectionId,
    colStart: Math.max(0, Math.min(resolved.gridCols - colSpan, remembered?.colStart ?? 0)),
    colSpan,
    rowStart: bottomRow,
    rowSpan,
  };

  const nextEdited: DetailLayoutConfig = {
    ...resolved,
    blocks: settleLayout([...resolved.blocks, restored], { movedId: sectionId }),
    hidden: resolved.hidden.filter((h) => h.id !== sectionId),
  };

  return applyCompactEdit(wideConfig, nextEdited, [sectionId]);
}

/**
 * Explicitly detach a section from auto-following wide, freezing its current
 * compact placement and visibility as an independent override.
 */
export function detachCompactSection(
  wideConfig: DetailLayoutConfig,
  sectionId: SectionId,
): DetailLayoutConfig {
  const resolved = resolveCompactLayout(wideConfig);

  return applyCompactEdit(wideConfig, resolved, [sectionId]);
}

/**
 * Restore a single section back to auto-following the wide layout.
 */
export function resetCompactSectionToFollow(
  wideConfig: DetailLayoutConfig,
  sectionId: SectionId,
): DetailLayoutConfig {
  const compact = wideConfig.compact;

  if (!compact) return wideConfig;

  const nextCompact: CompactLayoutOverride = {
    ...compact,
    blocks: compact.blocks.filter((b) => b.id !== sectionId),
    hidden: compact.hidden.filter((h) => h.id !== sectionId),
    overriddenSections: compact.overriddenSections.filter((id) => id !== sectionId),
  };

  return pruneCompactIfDefault({
    ...wideConfig,
    compact: nextCompact,
  });
}

export function setCompactSettings(
  wideConfig: DetailLayoutConfig,
  patch: Partial<
    Pick<CompactLayoutOverride, "gap" | "gridCols" | "modalWidthPercent" | "modalHeightPercent">
  >,
): DetailLayoutConfig {
  const existing = wideConfig.compact;
  const gridCols = Math.max(
    1,
    Math.min(12, patch.gridCols ?? existing?.gridCols ?? COMPACT_DEFAULT_GRID_COLS),
  );
  const gap = Math.max(0, patch.gap ?? existing?.gap ?? COMPACT_DEFAULT_GAP);

  const clampBlocks = (items: BlockPlacement[]) =>
    items.map((b) => {
      const colSpan = clampSpan(b.colSpan, gridCols);
      const colStart = Math.max(0, Math.min(gridCols - colSpan, b.colStart));

      return { ...b, colStart, colSpan };
    });

  const nextCompact: CompactLayoutOverride = {
    modalWidthPercent:
      "modalWidthPercent" in patch ? patch.modalWidthPercent : existing?.modalWidthPercent,
    modalHeightPercent:
      "modalHeightPercent" in patch ? patch.modalHeightPercent : existing?.modalHeightPercent,
    gridCols,
    gap,
    blocks: settleLayout(clampBlocks(existing?.blocks ?? [])),
    hidden: clampBlocks(existing?.hidden ?? []),
    overriddenSections: [...(existing?.overriddenSections ?? [])],
  };

  return pruneCompactIfDefault({
    ...wideConfig,
    compact: nextCompact,
  });
}

export function resetAllCompactToFollow(wideConfig: DetailLayoutConfig): DetailLayoutConfig {
  if (!wideConfig.compact) return wideConfig;
  const { compact: _removed, ...rest } = wideConfig;

  return rest;
}

export function resolveEffectiveDetailLayout(
  config: DetailLayoutConfig,
  viewportWidth: number,
): ResolvedResponsiveDetailLayout {
  if (viewportWidth > 0 && viewportWidth < COMPACT_BREAKPOINT_PX) {
    const isMobile = viewportWidth < MOBILE_BREAKPOINT_PX;
    const layout = resolveCompactLayout(config);

    return {
      breakpoint: "compact",
      isCompact: true,
      isMobile,
      layout,
      modalWidthPercent:
        config.compact?.modalWidthPercent ??
        (isMobile ? COMPACT_MOBILE_MODAL_WIDTH_PERCENT : COMPACT_TABLET_MODAL_WIDTH_PERCENT),
      modalHeightPercent:
        config.compact?.modalHeightPercent ??
        (isMobile ? COMPACT_MOBILE_MODAL_HEIGHT_PERCENT : COMPACT_TABLET_MODAL_HEIGHT_PERCENT),
    };
  }

  return {
    breakpoint: "wide",
    isCompact: false,
    isMobile: false,
    layout: config,
    modalWidthPercent: config.modalWidthPercent,
    modalHeightPercent: config.modalHeightPercent,
  };
}
