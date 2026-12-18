import { useState } from "react";

import { Button, Drawer, Select, useBakaUI } from "@/components/bakaui-next";

export default {
  title: "03 Components/Drawer",
  parameters: { implementation: ["Drawer", "Button", "Select"] },
};

function Example() {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const en = useBakaUI().locale === "en";
  const title = en ? "Notifications" : "通知";

  return (
    <>
      <Button onPress={() => setOpen(true)}>{title}</Button>
      <Drawer title={title} isOpen={open} onClose={() => setOpen(false)}>
        <Select
          label={en ? "Show" : "显示"}
          value={filter}
          options={[
            { value: "all", label: en ? "All" : "全部" },
            { value: "new", label: en ? "Unread" : "未读" },
          ]}
          onValueChange={setFilter}
        />
      </Drawer>
    </>
  );
}
export const Playground = { render: () => <Example /> };
