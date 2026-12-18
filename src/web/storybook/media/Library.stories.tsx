import type { Meta, StoryObj } from "@storybook/react-vite";

import { Workspace } from "./Workspace";

const meta = {
  title: "05 Screens/资源浏览",
  parameters: {
    screen: true,
    implementation: ["ResourceCard", "FilterPanel", "Button", "Input", "Progress", "Chip"],
  },
} satisfies Meta;

export default meta;
export const Review: StoryObj<typeof meta> = {
  name: "资源浏览",
  render: () => <Workspace initial="library" />,
};
