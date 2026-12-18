import { NavigationIcon } from "@/components/bakaui-next";

export default {
  title: "03 Components/NavigationIcon",
  parameters: { implementation: ["NavigationIcon"] },
};

const icons = [
  "resource",
  "media",
  "collection",
  "data",
  "world",
  "devices",
  "tools",
  "ai",
  "settings",
  "video",
] as const;

export const Playground = {
  render: () => (
    <div className="bk-page-toolbar">
      {icons.map((name) => (
        <NavigationIcon key={name} name={name} />
      ))}
    </div>
  ),
};
