import { describe, expect, it } from "vitest";

import {
  ALL_SECTIONS,
  DEFAULT_LAYOUT,
  DETAIL_LAYOUT_PRESETS,
  HERO_LAYOUT,
  SPLIT_WORKSPACE_LAYOUT,
  THREE_COLUMN_LAYOUT,
  cloneDetailLayoutConfig,
  matchDetailLayoutPreset,
  normalizeLayoutConfig,
} from "../defaultLayout";
import { blocksOverlap, packRuntime } from "../masonry";
import { toggleCompactSectionVisibility } from "../responsive";

describe("ResourceDetailLayoutEditor presets & runtime packing", () => {
  it("exposes the 3 built-in presets with widescreen hero as default", () => {
    expect(DETAIL_LAYOUT_PRESETS.map((p) => p.id)).toEqual([
      "hero",
      "splitWorkspace",
      "threeColumn",
    ]);
    expect(DEFAULT_LAYOUT).toBe(HERO_LAYOUT);
    expect(normalizeLayoutConfig(null)).toBe(HERO_LAYOUT);
    expect(HERO_LAYOUT.modalWidthPercent).toBe(86);
    expect(SPLIT_WORKSPACE_LAYOUT.modalWidthPercent).toBe(84);
    expect(THREE_COLUMN_LAYOUT.modalWidthPercent).toBe(88);
  });

  it("includes every section exactly once with valid non-overlapping 12-col bounds in every preset", () => {
    const expectedIds = ALL_SECTIONS.map((s) => s.id).sort();

    for (const preset of DETAIL_LAYOUT_PRESETS) {
      const { config } = preset;

      expect(config.gridCols).toBe(12);
      const ids = config.blocks.map((b) => b.id).sort();

      expect(ids).toEqual(expectedIds);

      for (const b of config.blocks) {
        expect(Number.isInteger(b.colStart)).toBe(true);
        expect(Number.isInteger(b.colSpan)).toBe(true);
        expect(Number.isInteger(b.rowStart)).toBe(true);
        expect(Number.isInteger(b.rowSpan)).toBe(true);
        expect(b.colStart).toBeGreaterThanOrEqual(0);
        expect(b.colSpan).toBeGreaterThanOrEqual(1);
        expect(b.colStart + b.colSpan).toBeLessThanOrEqual(config.gridCols);
      }

      for (let i = 0; i < config.blocks.length; i++) {
        for (let j = i + 1; j < config.blocks.length; j++) {
          expect(
            blocksOverlap(config.blocks[i]!, config.blocks[j]!),
            `preset ${preset.id}: ${config.blocks[i]!.id} overlaps ${config.blocks[j]!.id}`,
          ).toBe(false);
        }
      }
    }
  });

  it("matches presets accurately and returns null after wide or compact customization", () => {
    expect(matchDetailLayoutPreset(cloneDetailLayoutConfig(HERO_LAYOUT))).toBe("hero");
    expect(matchDetailLayoutPreset(cloneDetailLayoutConfig(SPLIT_WORKSPACE_LAYOUT))).toBe(
      "splitWorkspace",
    );
    expect(matchDetailLayoutPreset(cloneDetailLayoutConfig(THREE_COLUMN_LAYOUT))).toBe(
      "threeColumn",
    );

    const tweakedWide = cloneDetailLayoutConfig(HERO_LAYOUT);

    tweakedWide.modalWidthPercent = 90;
    expect(matchDetailLayoutPreset(tweakedWide)).toBeNull();

    const tweakedCompact = toggleCompactSectionVisibility(
      cloneDetailLayoutConfig(HERO_LAYOUT),
      "basicInfo",
    );

    expect(matchDetailLayoutPreset(tweakedCompact)).toBeNull();
  });

  it("skips ghost vertical gaps when empty sections have height 0", () => {
    const result = packRuntime({
      config: HERO_LAYOUT,
      containerWidth: 1200,
      heights: {
        cover: 210,
        name: 36,
        hierarchy: 0, // absent
        rating: 40,
        likeCount: 40,
        seenInList: 40,
        playedAt: 0, // absent
        actions: 40,
        introduction: 36,
        properties: 300,
        acquisition: 0, // absent
        mediaLibs: 72,
        collections: 72,
        profiles: 72,
        basicInfo: 0, // hidden
        relatedDataCards: 0, // absent
      },
    });

    // rating sits directly below name with exactly 1 gap (14px), not 2 gaps (28px).
    expect(result.positions.rating!.top).toBe(36 + 14);
    // actions sits directly below rating with 1 gap.
    expect(result.positions.actions!.top).toBe(36 + 14 + 40 + 14);
    // containerHeight does not include trailing gaps for 0-height bottom blocks.
    const propsBottom = result.positions.properties!.top + 300;
    const profilesBottom = result.positions.profiles!.top + 72;

    expect(result.containerHeight).toBe(Math.max(propsBottom, profilesBottom));
  });
});
