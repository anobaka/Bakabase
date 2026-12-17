import type { Meta, StoryObj } from "@storybook/react-vite";

import { Workspace } from "./Workspace";

const meta = {
  title: "05 Screens/资源详情",
  parameters: { screen: true, implementation: ["Button", "Chip", "Progress"] },
} satisfies Meta;

export default meta;
export const Review: StoryObj<typeof meta> = {
  name: "资源详情",
  render: () => <Workspace initial="detail" />,
};
