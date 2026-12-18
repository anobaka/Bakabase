import type { Meta, StoryObj } from "@storybook/react-vite";

import { useBakaUI } from "@/components/bakaui-next";
import { PathMark } from "@/components/bakaui-next/media";

import "./screens.css";

export default {
  title: "04 Patterns/PathMark",
  component: PathMark,
  parameters: { implementation: ["PathMark", "Chip"] },
} satisfies Meta<typeof PathMark>;
function StatesMatrix() {
  const { locale } = useBakaUI();
  const cn = locale === "cn";

  return (
    <div className="bk-media-states">
      {(["ready", "preview", "queued", "syncing", "error"] as const).map((state, i) => (
        <div key={state} className="bk-media-pattern-marks">
          <span>
            {
              (cn
                ? ["已同步", "待新增", "待同步", "同步中", "同步失败"]
                : ["Synced", "To add", "Pending", "Syncing", "Sync failed"])[i]
            }
          </span>
          <PathMark kind="resource" state={state} />
          <PathMark kind="property" name={cn ? "作者" : "Creator"} state={state} />
          <PathMark kind="library" name={cn ? "插画" : "Artwork"} state={state} />
        </div>
      ))}
    </div>
  );
}
export const States: StoryObj<typeof PathMark> = {
  name: "类型与同步状态",
  render: () => <StatesMatrix />,
};
