import type { Meta, StoryObj } from "@storybook/react-vite";

import { Meter } from "./Demos";

const meta = {
  title: "03 Components/Progress",
  component: Meter,
  parameters: { implementation: ["Progress"] },
  args: { value: 42 },
  argTypes: { value: { control: { type: "range", min: 0, max: 100 } } },
} satisfies Meta<typeof Meter>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
