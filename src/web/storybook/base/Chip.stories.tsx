import type { Meta, StoryObj } from "@storybook/react-vite";

import { Chips } from "./Demos";

const meta = {
  title: "03 Components/Chip",
  component: Chips,
  parameters: { implementation: ["Chip"] },
} satisfies Meta<typeof Chips>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
