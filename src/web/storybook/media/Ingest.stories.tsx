import type { Meta, StoryObj } from "@storybook/react-vite";

import { Workspace } from "./Workspace";

const meta = {
  title: "05 Screens/收录与归类",
  parameters: {
    screen: true,
    implementation: ["PathMark", "Button", "Input", "Checkbox", "Switch", "Chip"],
  },
} satisfies Meta;

export default meta;
export const Review: StoryObj<typeof meta> = {
  name: "收录与归类",
  render: () => <Workspace initial="marks" />,
};
