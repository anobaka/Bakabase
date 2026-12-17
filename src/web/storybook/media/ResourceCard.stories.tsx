import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";

import { catalog, copy } from "./catalog";
import { TitleCard } from "./Titles";

import { useBakaUI } from "@/components/bakaui-next";
import { ResourceCard } from "@/components/bakaui-next/media";

const meta = {
  title: "04 Patterns/ResourceCard",
  component: ResourceCard,
  parameters: { implementation: ["ResourceCard", "Button", "Progress"] },
} satisfies Meta<typeof ResourceCard>;

export default meta;

type Story = StoryObj<typeof ResourceCard>;

function Examples() {
  const { locale } = useBakaUI();
  const items = catalog(locale);
  const t = copy[locale];
  const [likes, setLikes] = useState([true, false, false]);
  const [last, setLast] = useState<number | null>(null);
  const toggle = (n: number, next: boolean) =>
    setLikes((value) => value.map((flag, i) => (n === i ? next : flag)));

  return (
    <div className="bk-stack">
      <div className="bk-media-pattern">
        {[0, 8].map((id, index) => (
          <div key={id} className="bk-media-pattern-card">
            <TitleCard
              liked={likes[index]}
              movie={items[id]}
              onLike={(next) => toggle(index, next)}
              onOpen={() => setLast(id)}
            />
          </div>
        ))}
        <div className="bk-media-pattern-card">
          <ResourceCard
            description="2025 · 4K"
            favorite={likes[2]}
            title={t.missing}
            onFavoriteChange={(next) => toggle(2, next)}
            onOpen={() => setLast(2)}
          />
        </div>
      </div>
      <p className="bk-note" role="status">
        {last == null
          ? locale === "cn"
            ? "封面与收藏按钮可分别聚焦。"
            : "Focus the cover and the favorite action independently."
          : t.show + " · " + (last === 2 ? t.missing : items[last].title)}
      </p>
    </div>
  );
}

export const States: Story = { name: "收藏、进度与缺图", render: () => <Examples /> };
