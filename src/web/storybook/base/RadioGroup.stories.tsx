import type { Meta, StoryObj } from "@storybook/react-vite";

import { Radios } from "./Demos";

const meta = {
  title: "03 Components/RadioGroup",
  component: Radios,
  parameters: { implementation: ["RadioGroup"] },
} satisfies Meta<typeof Radios>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
