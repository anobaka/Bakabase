import type { Preview } from "@storybook/react-vite";

import { INITIAL_VIEWPORTS } from "storybook/viewport";

import { Evidence } from "../storybook/Evidence";

import { BakaUIProvider } from "@/components/bakaui-next";
import "../storybook/lab.css";

const preview: Preview = {
  globalTypes: {
    bkTheme: {
      description: "色彩主题 · Theme",
      toolbar: {
        icon: "mirror",
        dynamicTitle: true,
        items: [
          { value: "dark", title: "深色 / Dark" },
          { value: "light", title: "浅色 / Light" },
        ],
      },
    },
    bkDensity: {
      description: "信息密度 · Density",
      toolbar: {
        icon: "component",
        dynamicTitle: true,
        items: [
          { value: "compact", title: "紧凑 / Compact" },
          { value: "standard", title: "标准 / Standard" },
          { value: "comfortable", title: "宽松 / Comfortable" },
        ],
      },
    },
    bkLocale: {
      description: "语言 · Language",
      toolbar: {
        icon: "globe",
        dynamicTitle: true,
        items: [
          { value: "cn", title: "中文" },
          { value: "en", title: "English" },
        ],
      },
    },
  },
  initialGlobals: { bkTheme: "dark", bkDensity: "standard", bkLocale: "cn" },
  parameters: {
    layout: "fullscreen",
    viewport: { options: INITIAL_VIEWPORTS },
    backgrounds: { disable: true },
    options: {
      storySort: {
        order: [
          "00 Start",
          "01 Design",
          "02 Foundations",
          "03 Components",
          "04 Patterns",
          "05 Screens",
          "06 QA",
        ],
      },
    },
    controls: { expanded: true },
    a11y: { test: "error" },
  },
  decorators: [
    (Story, { parameters, globals }) => (
      <BakaUIProvider density={globals.bkDensity} locale={globals.bkLocale} theme={globals.bkTheme}>
        <div className="bk-lab">
          {parameters.implementation?.length > 0 && <Evidence items={parameters.implementation} />}
          <div className={parameters.screen ? "bk-screen" : "bk-canvas"}>
            <Story />
          </div>
        </div>
      </BakaUIProvider>
    ),
  ],
};

export default preview;
