import { addons } from "storybook/manager-api";
import { create } from "storybook/theming";

addons.setConfig({
  theme: create({
    base: "dark",
    brandTitle: "BakaUI · 021-A",
    brandImage: "./brand/wordmark.svg",
    brandUrl: "./",
    brandTarget: "_self",
    appBg: "#10101c",
    appContentBg: "#0e0d19",
    appPreviewBg: "#0e0d19",
    appBorderColor: "#343149",
    appBorderRadius: 7,
    barBg: "#171625",
    barTextColor: "#c5c2db",
    barSelectedColor: "#baf600",
    barHoverColor: "#c69bff",
    colorPrimary: "#a84cf7",
    colorSecondary: "#ac87f7",
    textColor: "#f7f7ff",
    fontBase: '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
  }),
  layoutCustomisations: {
    showPanel(state, defaultValue) {
      if (state.storyId?.startsWith("03-components-")) return defaultValue;

      return false;
    },
  },
  sidebar: { showRoots: true },
});
