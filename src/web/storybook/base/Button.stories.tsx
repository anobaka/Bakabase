import type { Meta, StoryObj } from "@storybook/react-vite";

import { Buttons } from "./Demos";

const meta = {
  title: "03 Components/Button",
  component: Buttons,
  parameters: { implementation: ["Button"] },
  args: { intent: "primary", size: "md", isDisabled: false, isLoading: false },
  argTypes: {
    intent: { control: "inline-radio", options: ["primary", "secondary", "ghost", "danger"] },
    size: { control: "inline-radio", options: ["sm", "md", "lg"] },
  },
} satisfies Meta<typeof Buttons>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
