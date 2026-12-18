import type { Meta, StoryObj } from "@storybook/react-vite";

import { Pair } from "./Demos";

const meta = {
  title: "02 Foundations/BakaUIProvider",
  component: Pair,
  parameters: { implementation: ["BakaUIProvider"] },
} satisfies Meta<typeof Pair>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
