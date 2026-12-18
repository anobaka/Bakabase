import type { Meta, StoryObj } from "@storybook/react-vite";

import { Toggles } from "./Demos";

const meta = {
  title: "03 Components/Switch",
  component: Toggles,
  parameters: { implementation: ["Switch"] },
  args: { kind: "Switch" },
} satisfies Meta<typeof Toggles>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
