import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";

import { Specimen, useCopy } from "./specimen";

import { Tabs } from "@/components/bakaui-next/advanced";

function Preview() {
  const copy = useCopy();
  const [value, setValue] = useState("overview");
  const items = [
    { key: "overview", label: copy.summary, content: copy.synopsis },
    { key: "fields", label: copy.metadata, content: copy.fieldText },
    { key: "reviews", label: copy.reviews, disabled: true },
    { key: "collections", label: copy.collection, content: copy.setText },
  ];

  return (
    <Specimen tip={copy.tabsTip} title={copy.name}>
      <Tabs items={items} label={copy.tabs} value={value} onValueChange={setValue} />
    </Specimen>
  );
}

const meta = {
  title: "03 Components/Tabs",
  component: Preview,
  parameters: { implementation: ["Tabs"] },
} satisfies Meta<typeof Preview>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
