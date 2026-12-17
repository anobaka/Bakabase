import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";
import { LuLayoutGrid, LuList } from "react-icons/lu";

import { Specimen, useCopy } from "./specimen";

import { Tooltip } from "@/components/bakaui-next/advanced";
import { Button } from "@/components/bakaui-next/base";

function Preview() {
  const copy = useCopy();
  const [list, setList] = useState(false);

  return (
    <Specimen tip={copy.tooltipTip} title={copy.view}>
      <div className="bk-examples-row">
        <Tooltip content={copy.hint}>
          <Button iconOnly aria-label={copy.view} onPress={() => setList((v) => !v)}>
            {list ? <LuLayoutGrid aria-hidden /> : <LuList aria-hidden />}
          </Button>
        </Tooltip>
        <span role="status">{list ? copy.list : copy.cover}</span>
      </div>
    </Specimen>
  );
}

const meta = {
  title: "03 Components/Tooltip",
  component: Preview,
  parameters: { implementation: ["Tooltip", "Button"] },
} satisfies Meta<typeof Preview>;

export default meta;
export const Playground: StoryObj<typeof meta> = {};
