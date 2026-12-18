import { useState } from "react";

import { SegmentedControl, useBakaUI } from "@/components/bakaui-next";

export default {
  title: "04 Patterns/SegmentedControl",
  parameters: { implementation: ["SegmentedControl", "Button"] },
};

function Example() {
  const [cover, setCover] = useState(false);
  const en = useBakaUI().locale === "en";
  return (
    <SegmentedControl
      label={en ? "Cover fit" : "封面显示方式"}
      options={[
        { value: false, label: en ? "Fit" : "完整显示" },
        { value: true, label: en ? "Fill" : "填满区域" },
      ]}
      value={cover}
      onValueChange={setCover}
    />
  );
}
export const States = { render: () => <Example /> };
