export type SectionId =
  | "cover"
  | "name"
  | "rating"
  | "likeCount"
  | "seenInList"
  | "actions"
  | "acquisition"
  | "basicInfo"
  | "hierarchy"
  | "introduction"
  | "playedAt"
  | "properties"
  | "relatedDataCards"
  | "mediaLibs"
  | "collections"
  | "profiles";

export type DetailLayoutBreakpoint = "wide" | "compact";

// A single section placed on the grid. Width (colSpan) and column position
// (colStart) are stable — they are honored exactly at runtime. Row position
// (rowStart) sets stacking priority. The runtime packer measures each block
// at its natural height. The introduction also uses rowSpan as a preview limit.
export type BlockPlacement = {
  id: SectionId;
  colStart: number;
  colSpan: number;
  rowStart: number;
  rowSpan: number;
  /** Show the full introduction on open. Older layouts default to the grid height. */
  autoExpand?: boolean;
};

export type CompactLayoutOverride = {
  modalWidthPercent?: number;
  modalHeightPercent?: number;
  gridCols: number;
  gap: number;
  blocks: BlockPlacement[];
  hidden: BlockPlacement[];
  // Section IDs explicitly detached from auto-following the wide layout.
  // Any section NOT in this list automatically inherits visibility and derived
  // placement from the wide layout.
  overriddenSections: SectionId[];
};

export type DetailLayoutConfig = {
  modalWidthPercent: number;
  modalHeightPercent: number;
  gridCols: number;
  gap: number;
  blocks: BlockPlacement[];
  // Hidden blocks keep their col/row info so restore snaps back to the same
  // spot. If that spot is now occupied, the restore logic bumps neighbors.
  hidden: BlockPlacement[];
  compact?: CompactLayoutOverride;
};

// Whether a section's height is driven by its content (dynamic) or roughly
// fixed regardless of data (fixed). Used to flag that the designer's
// stacking is approximate — at runtime, dynamic blocks may shift below
// their designer position.
export type SectionHeightBehavior = "fixed" | "dynamic";

export type SectionMeta = {
  id: SectionId;
  label: string;
  heightBehavior: SectionHeightBehavior;
};

export type ComputedPosition = {
  top: number;
  left: number;
  width: number;
  height: number;
};
