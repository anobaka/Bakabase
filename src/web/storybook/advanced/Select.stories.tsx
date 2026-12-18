import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";

import { Specimen, useCopy, useLibraries } from "./specimen";

import { Select } from "@/components/bakaui-next/advanced";

function Preview({ clearable = true }: { clearable?: boolean }) {
  const copy = useCopy();
  const options = useLibraries();
  const [single, setSingle] = useState("art");
  const [multiple, setMultiple] = useState(["anime", "audio"]);

  return (
    <Specimen tip={copy.selectTip} title={copy.select}>
      <Select
        clearable={clearable}
        label={copy.library}
        options={options}
        value={single}
        onValueChange={setSingle}
      />
      <Select
        multiple
        clearable={clearable}
        label={copy.labels}
        options={options}
        value={multiple}
        onValueChange={setMultiple}
      />
    </Specimen>
  );
}

const meta = {
  title: "03 Components/Select",
  component: Preview,
  parameters: { implementation: ["Select"] },
  args: { clearable: true },
} satisfies Meta<typeof Preview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

function StatesPreview() {
  const copy = useCopy();
  const options = useLibraries();
  const [value, setValue] = useState("");

  return (
    <Specimen tip={copy.selectTip} title={copy.select}>
      <Select
        isDisabled
        label={copy.disabled}
        options={options}
        value="art"
        onValueChange={setValue}
      />
      <Select
        error={value ? undefined : copy.missing}
        label={copy.library}
        options={options}
        value={value}
        onValueChange={setValue}
      />
      <Select label={copy.none} options={[]} value="" onValueChange={setValue} />
    </Specimen>
  );
}

export const States: Story = { render: () => <StatesPreview /> };
