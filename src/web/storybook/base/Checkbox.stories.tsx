import type { Meta, StoryObj } from "@storybook/react-vite";

import { Toggles } from "./Demos";

const meta = {
  title: "03 Components/Checkbox",
  component: Toggles,
  parameters: { implementation: ["Checkbox"] },
  args: { kind: "Checkbox" },
} satisfies Meta<typeof Toggles>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
