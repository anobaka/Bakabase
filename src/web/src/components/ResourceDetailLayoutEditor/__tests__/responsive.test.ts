import { describe, expect, it } from "vitest";

import {
  ALL_SECTIONS,
  DETAIL_LAYOUT_PRESETS,
  HERO_LAYOUT,
  SPLIT_WORKSPACE_LAYOUT,
  THREE_COLUMN_LAYOUT,
  cloneDetailLayoutConfig,
  matchDetailLayoutPreset,
  normalizeLayoutConfig,
} from "../defaultLayout";
import { blocksOverlap, settleLayout } from "../masonry";
import {
  COMPACT_BREAKPOINT_PX,
  COMPACT_MOBILE_MODAL_HEIGHT_PERCENT,
  COMPACT_MOBILE_MODAL_WIDTH_PERCENT,
  COMPACT_TABLET_MODAL_HEIGHT_PERCENT,
  COMPACT_TABLET_MODAL_WIDTH_PERCENT,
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
} from "../responsive";

describe("ResourceDetailLayoutEditor responsive compact engine", () => {
  it("keeps the introduction mode and height through editing, hiding and restoring follow", () => {
    const wide = cloneDetailLayoutConfig(HERO_LAYOUT);
    const intro = wide.blocks.find((b) => b.id === "introduction")!;

    expect(
      normalizeLayoutConfig(wide).blocks.find((b) => b.id === intro.id)?.autoExpand,
    ).toBeFalsy();
    intro.autoExpand = true;
    expect(matchDetailLayoutPreset(wide)).toBeNull();
    intro.rowSpan = 3;
    const compact = resolveCompactLayout(normalizeLayoutConfig(wide));
    const narrowIntro = compact.blocks.find((b) => b.id === intro.id)!;

    expect(narrowIntro).toMatchObject({ autoExpand: true, rowSpan: 3 });
    narrowIntro.rowSpan = 1;
    const custom = applyCompactEdit(wide, compact, [intro.id]);
    const hidden = toggleCompactSectionVisibility(custom, intro.id);
    const restored = toggleCompactSectionVisibility(normalizeLayoutConfig(hidden), intro.id);
    const shown = resolveCompactLayout(restored).blocks.find((b) => b.id === intro.id)!;

    expect(shown).toMatchObject({ autoExpand: true, rowSpan: 1 });
    shown.autoExpand = false;
    const detached = applyCompactEdit(wide, { ...compact, blocks: [shown] }, [intro.id]);

    expect(
      resolveCompactLayout(normalizeLayoutConfig(detached)).blocks.find((b) => b.id === intro.id)
        ?.autoExpand,
    ).toBeFalsy();
    const linked = resetCompactSectionToFollow(detached, intro.id);

    expect(resolveCompactLayout(linked).blocks.find((b) => b.id === intro.id)).toMatchObject({
      autoExpand: true,
      rowSpan: 3,
    });
  });

  it("auto-derives a valid non-overlapping 4-col compact layout for every built-in preset", () => {
    const expectedIds = ALL_SECTIONS.map((s) => s.id).sort();

    for (const preset of DETAIL_LAYOUT_PRESETS) {
      const compact = deriveCompactLayout(preset.config);

      expect(compact.gridCols).toBe(4);
      expect(compact.blocks.map((b) => b.id).sort()).toEqual(expectedIds);
      expect(compact.hidden).toEqual([]);

      for (const b of compact.blocks) {
        expect(b.colStart).toBeGreaterThanOrEqual(0);
        expect(b.colSpan).toBeGreaterThanOrEqual(1);
        expect(b.colStart + b.colSpan).toBeLessThanOrEqual(compact.gridCols);
      }

      for (let i = 0; i < compact.blocks.length; i++) {
        for (let j = i + 1; j < compact.blocks.length; j++) {
          expect(
            blocksOverlap(compact.blocks[i]!, compact.blocks[j]!),
            `compact ${preset.id}: ${compact.blocks[i]!.id} overlaps ${compact.blocks[j]!.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it("pairs adjacent likeCount and seenInList side-by-side (2+2) and keeps cover/name/actions near top", () => {
    const heroCompact = deriveCompactLayout(HERO_LAYOUT);
    const like = heroCompact.blocks.find((b) => b.id === "likeCount")!;
    const seen = heroCompact.blocks.find((b) => b.id === "seenInList")!;

    expect(like.rowStart).toBe(seen.rowStart);
    expect(like.colStart).toBe(0);
    expect(like.colSpan).toBe(2);
    expect(seen.colStart).toBe(2);
    expect(seen.colSpan).toBe(2);

    // Even in splitWorkspace and threeColumn where cover has rowSpan=5, actions
    // stays above properties instead of getting buried halfway down the page.
    for (const layout of [SPLIT_WORKSPACE_LAYOUT, THREE_COLUMN_LAYOUT]) {
      const compact = deriveCompactLayout(layout);
      const actions = compact.blocks.find((b) => b.id === "actions")!;
      const properties = compact.blocks.find((b) => b.id === "properties")!;

      expect(actions.rowStart).toBeLessThan(properties.rowStart);
    }
  });

  it("propagates wide edits automatically to all non-overridden compact sections", () => {
    // Hide basicInfo only in compact, leaving all other 15 sections auto-following wide.
    let config = toggleCompactSectionVisibility(cloneDetailLayoutConfig(HERO_LAYOUT), "basicInfo");

    expect(Array.from(getOverriddenCompactSections(config))).toEqual(["basicInfo"]);

    // Now edit the WIDE layout: hide profiles and move introduction above name.
    const profilesBlock = config.blocks.find((b) => b.id === "profiles")!;

    config = {
      ...config,
      blocks: settleLayout(
        config.blocks
          .filter((b) => b.id !== "profiles")
          .map((b) =>
            b.id === "introduction" ? { ...b, colStart: 3, colSpan: 9, rowStart: 0 } : b,
          ),
        { movedId: "introduction" },
      ),
      hidden: [...config.hidden, profilesBlock],
    };

    const resolved = resolveCompactLayout(config);

    // Overridden basicInfo stays hidden in compact.
    expect(resolved.blocks.some((b) => b.id === "basicInfo")).toBe(false);
    expect(resolved.hidden.some((h) => h.id === "basicInfo")).toBe(true);

    // Auto-following profiles automatically became hidden in compact.
    expect(resolved.blocks.some((b) => b.id === "profiles")).toBe(false);
    expect(resolved.hidden.some((h) => h.id === "profiles")).toBe(true);

    // Auto-following introduction moved above name in compact too.
    const intro = resolved.blocks.find((b) => b.id === "introduction")!;
    const name = resolved.blocks.find((b) => b.id === "name")!;

    expect(intro.rowStart).toBeLessThan(name.rowStart);
  });

  it("keeps a dragged compact block pinned at its new slot while other sections continue following wide", () => {
    const base = cloneDetailLayoutConfig(HERO_LAYOUT);
    const derived = resolveCompactLayout(base);

    // Simulate dragging `actions` to row 0 (top of narrow viewport).
    const moved = settleLayout(
      derived.blocks.map((b) => (b.id === "actions" ? { ...b, colStart: 0, rowStart: 0 } : b)),
      { movedId: "actions" },
    );
    const updated = applyCompactEdit(base, { ...derived, blocks: moved }, ["actions"]);

    expect(Array.from(getOverriddenCompactSections(updated))).toEqual(["actions"]);
    expect(updated.compact?.blocks.map((b) => b.id)).toEqual(["actions"]);

    const resolved = resolveCompactLayout(updated);
    const actions = resolved.blocks.find((b) => b.id === "actions")!;
    const cover = resolved.blocks.find((b) => b.id === "cover")!;

    expect(actions.rowStart).toBe(0);
    expect(cover.rowStart).toBe(actions.rowSpan);

    // Verify no overlaps after merging overridden + auto-following blocks.
    for (let i = 0; i < resolved.blocks.length; i++) {
      for (let j = i + 1; j < resolved.blocks.length; j++) {
        expect(blocksOverlap(resolved.blocks[i]!, resolved.blocks[j]!)).toBe(false);
      }
    }
  });

  it("expands seenInList to full width when its pairable partner likeCount is overridden away", () => {
    const base = cloneDetailLayoutConfig(HERO_LAYOUT);
    const hidLike = toggleCompactSectionVisibility(base, "likeCount");
    const resolved = resolveCompactLayout(hidLike);
    const seen = resolved.blocks.find((b) => b.id === "seenInList")!;

    expect(seen.colStart).toBe(0);
    expect(seen.colSpan).toBe(4);

    // Restoring likeCount to follow wide re-pairs them 2+2 and prunes empty compact config.
    const restored = resetCompactSectionToFollow(hidLike, "likeCount");

    expect(restored.compact).toBeUndefined();
    expect(hasCompactCustomization(restored)).toBe(false);
    const reResolved = resolveCompactLayout(restored);
    const likeAgain = reResolved.blocks.find((b) => b.id === "likeCount")!;
    const seenAgain = reResolved.blocks.find((b) => b.id === "seenInList")!;

    expect(likeAgain.rowStart).toBe(seenAgain.rowStart);
    expect(likeAgain.colSpan).toBe(2);
    expect(seenAgain.colSpan).toBe(2);
  });

  it("supports detaching a section explicitly and resetting all compact overrides at once", () => {
    let config = detachCompactSection(cloneDetailLayoutConfig(HERO_LAYOUT), "mediaLibs");

    expect(getOverriddenCompactSections(config).has("mediaLibs")).toBe(true);
    config = setCompactSettings(config, { gap: 14 });
    expect(config.compact?.gap).toBe(14);

    const reset = resetAllCompactToFollow(config);

    expect(reset.compact).toBeUndefined();
    expect(hasCompactCustomization(reset)).toBe(false);
  });

  it("switches breakpoint and modal dimensions cleanly across desktop, tablet, and mobile viewports", () => {
    const base = cloneDetailLayoutConfig(HERO_LAYOUT);

    const wide = resolveEffectiveDetailLayout(base, COMPACT_BREAKPOINT_PX);

    expect(wide.breakpoint).toBe("wide");
    expect(wide.isCompact).toBe(false);
    expect(wide.isMobile).toBe(false);
    expect(wide.layout.gridCols).toBe(12);
    expect(wide.modalWidthPercent).toBe(86);

    const tablet = resolveEffectiveDetailLayout(base, COMPACT_BREAKPOINT_PX - 1);

    expect(tablet.breakpoint).toBe("compact");
    expect(tablet.isCompact).toBe(true);
    expect(tablet.isMobile).toBe(false);
    expect(tablet.layout.gridCols).toBe(4);
    expect(tablet.modalWidthPercent).toBe(COMPACT_TABLET_MODAL_WIDTH_PERCENT);
    expect(tablet.modalHeightPercent).toBe(COMPACT_TABLET_MODAL_HEIGHT_PERCENT);

    const mobile = resolveEffectiveDetailLayout(base, MOBILE_BREAKPOINT_PX - 1);

    expect(mobile.breakpoint).toBe("compact");
    expect(mobile.isCompact).toBe(true);
    expect(mobile.isMobile).toBe(true);
    expect(mobile.layout.gridCols).toBe(4);
    expect(mobile.modalWidthPercent).toBe(COMPACT_MOBILE_MODAL_WIDTH_PERCENT);
    expect(mobile.modalHeightPercent).toBe(COMPACT_MOBILE_MODAL_HEIGHT_PERCENT);
  });

  it("round-trips compact overrides through normalizeLayoutConfig and drops unknown section IDs", () => {
    const customized = toggleCompactSectionVisibility(
      cloneDetailLayoutConfig(HERO_LAYOUT),
      "basicInfo",
    );
    const rawWithGarbage = {
      ...customized,
      compact: {
        ...customized.compact!,
        overriddenSections: [...customized.compact!.overriddenSections, "unknownSection" as any],
        blocks: [
          ...customized.compact!.blocks,
          { id: "unknownSection" as any, colStart: 0, colSpan: 4, rowStart: 0, rowSpan: 1 },
        ],
      },
    };

    const normalized = normalizeLayoutConfig(rawWithGarbage);

    expect(normalized.compact?.overriddenSections).toEqual(["basicInfo"]);
    expect(normalized.compact?.blocks).toEqual([]);
    expect(normalized.compact?.hidden.map((h) => h.id)).toEqual(["basicInfo"]);
  });
});
