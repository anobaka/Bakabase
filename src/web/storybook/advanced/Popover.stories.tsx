import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";
import { LuArrowDownWideNarrow } from "react-icons/lu";

import { Specimen, useCopy } from "./specimen";

import { Popover } from "@/components/bakaui-next/advanced";
import { Button, RadioGroup } from "@/components/bakaui-next/base";

function Preview() {
  const copy = useCopy();
  const [value, setValue] = useState("recent");
  const options = [
    { label: copy.newest, value: "recent" },
    { label: copy.year, value: "year" },
    { label: copy.title, value: "title" },
  ];

  return (
    <Specimen tip={copy.sortTip} title={copy.order}>
      <div className="bk-examples-row">
        <Popover
          label={copy.sort}
          trigger={
            <Button>
              <LuArrowDownWideNarrow aria-hidden />
              {copy.sort}
            </Button>
          }
        >
          <RadioGroup label={copy.sort} options={options} value={value} onValueChange={setValue} />
        </Popover>
        <span role="status">{options.find((opt) => opt.value === value)?.label}</span>
      </div>
    </Specimen>
  );
}

const meta = {
  title: "03 Components/Popover",
  component: Preview,
  parameters: { implementation: ["Popover", "Button", "RadioGroup"] },
} satisfies Meta<typeof Preview>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
