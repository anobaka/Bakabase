import type { StorybookConfig } from "@storybook/react-vite";

const config: StorybookConfig = {
  stories: ["../storybook/**/*.mdx", "../storybook/**/*.stories.tsx"],
  staticDirs: ["../storybook/public", { from: "../src/assets/brand", to: "/brand" }],
  addons: ["@storybook/addon-docs", "@storybook/addon-a11y"],
  framework: {
    name: "@storybook/react-vite",
    options: {
      builder: { viteConfigPath: "./.storybook/vite.config.ts" },
    },
  },
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true, disableProjectJson: true },
};

export default config;
