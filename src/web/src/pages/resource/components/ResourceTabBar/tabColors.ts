export const TAB_COLOR_PRESETS = [
  "#3b82f6", // Blue
  "#6366f1", // Indigo
  "#8b5cf6", // Violet
  "#ec4899", // Pink
  "#f43f5e", // Rose
  "#f97316", // Orange
  "#f59e0b", // Amber
  "#84cc16", // Lime
  "#10b981", // Emerald
  "#14b8a6", // Teal
  "#06b6d4", // Cyan
  "#64748b", // Slate
] as const;

export const QUICK_MENU_TAB_COLORS = TAB_COLOR_PRESETS.slice(0, 8);

const HEX_3_REGEX = /^#([0-9a-fA-F]{3})$/;
const HEX_6_REGEX = /^#([0-9a-fA-F]{6})$/;

export function normalizeTabColor(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();

  if (HEX_6_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const m3 = trimmed.match(HEX_3_REGEX);

  if (m3) {
    const [r, g, b] = m3[1];

    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  return undefined;
}
