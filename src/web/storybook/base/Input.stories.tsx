import type { Meta, StoryObj } from "@storybook/react-vite";

import { Inputs } from "./Demos";

const meta = {
  title: "03 Components/Input",
  component: Inputs,
  parameters: { implementation: ["Input"] },
} satisfies Meta<typeof Inputs>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
