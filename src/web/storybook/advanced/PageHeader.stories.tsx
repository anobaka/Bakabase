import { Button, PageHeader, useBakaUI } from "@/components/bakaui-next";

export default {
  title: "04 Patterns/PageHeader",
  parameters: { implementation: ["PageHeader", "NavigationIcon", "Button"] },
};

function Example() {
  const en = useBakaUI().locale === "en";
  return (
    <PageHeader
      actions={<Button intent="primary">{en ? "Add device" : "添加设备"}</Button>}
      description={
        en
          ? "Manage the connections and access granted to your devices."
          : "管理设备连接及访问权限。"
      }
      icon="devices"
      title={en ? "Devices" : "设备管理"}
    />
  );
}

export const States = { render: () => <Example /> };
