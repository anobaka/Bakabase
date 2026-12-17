import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";

import { Specimen, useCopy } from "./specimen";

import { Accordion } from "@/components/bakaui-next/advanced";
import { Switch } from "@/components/bakaui-next/base";

function Preview() {
  const copy = useCopy();
  const [multiple, setMultiple] = useState(false);
  const items = [
    { key: "index", label: copy.q1, content: copy.a1 },
    { key: "album", label: copy.q2, content: copy.a2 },
    { key: "offline", label: copy.q3, disabled: true, content: null },
  ];

  return (
    <Specimen tip={copy.accordionTip} title={copy.accordion}>
      <Switch isSelected={multiple} onValueChange={setMultiple}>
        {copy.multi}
      </Switch>
      <Accordion key={String(multiple)} items={items} multiple={multiple} />
    </Specimen>
  );
}

const meta = {
  title: "03 Components/Accordion",
  component: Preview,
  parameters: { implementation: ["Accordion", "Switch"] },
} satisfies Meta<typeof Preview>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
