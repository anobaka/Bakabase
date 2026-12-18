import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";

import { Specimen, useCopy, useLibraries } from "./specimen";

import { Modal, Select } from "@/components/bakaui-next/advanced";
import { Button } from "@/components/bakaui-next/base";

function Preview({ failFirst = false }: { failFirst?: boolean }) {
  const copy = useCopy();
  const options = useLibraries();
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState("");
  const [target, setTarget] = useState("anime");
  const [retry, setRetry] = useState(false);

  return (
    <Specimen tip={copy.modalTip} title={copy.dialog}>
      <div className="bk-examples-row">
        <Button
          onPress={() => {
            setRetry(false);
            setLast("");
            setOpen(true);
          }}
        >
          {copy.open}
        </Button>
        {last && (
          <span role="status">
            {copy.moved} · {options.find((o) => o.value === last)?.label}
          </span>
        )}
        {failFirst && !last && <span>{copy.failFirst}</span>}
      </div>
      <Modal
        confirmLabel={copy.approve}
        errorMessage={copy.failed}
        isOpen={open}
        title={copy.dialog}
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          await new Promise((resolve) => setTimeout(resolve, 450));
          if (failFirst && !retry) {
            setRetry(true);
            throw new Error("Simulated retry");
          }
          setLast(target);
        }}
      >
        <strong>{copy.name}</strong>
        <Select label={copy.move} options={options} value={target} onValueChange={setTarget} />
      </Modal>
    </Specimen>
  );
}
const meta = {
  title: "03 Components/Modal",
  component: Preview,
  parameters: { implementation: ["Modal", "Select", "Button"] },
  args: { failFirst: false },
} satisfies Meta<typeof Preview>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Playground: Story = {};
export const Retry: Story = { args: { failFirst: true } };
