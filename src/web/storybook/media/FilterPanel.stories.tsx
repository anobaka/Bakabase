import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Filters } from "./catalog";

import { useState } from "react";

import { catalog, filterGroups, match } from "./catalog";

import { Chip, useBakaUI } from "@/components/bakaui-next";
import { FilterPanel } from "@/components/bakaui-next/media";

import "./screens.css";

export default {
  title: "04 Patterns/FilterPanel",
  component: FilterPanel,
  parameters: { implementation: ["FilterPanel", "Input", "Button"] },
} satisfies Meta<typeof FilterPanel>;
function Example() {
  const { locale } = useBakaUI();
  const [conditions, setConditions] = useState<Filters>({
    query: "",
    selected: { quality: ["4K"] },
  });
  const [applied, setApplied] = useState<Filters>(conditions);
  const rows = catalog(locale);
  const results = rows.filter((m) => match(m, applied));

  return (
    <div className="bk-media-pattern">
      <div className="bk-media-pattern-filter">
        <FilterPanel
          {...conditions}
          groups={filterGroups(rows, locale)}
          onApply={() => setApplied(conditions)}
          onChange={(query, selected) => setConditions({ query, selected })}
        />
      </div>
      <section aria-live="polite" className="bk-stack bk-media-pattern-results">
        <h2 className="bk-section-head">
          {locale === "cn" ? "搜索结果" : "Results"}
          <Chip tone="violet">{results.length}</Chip>
        </h2>
        {results.length ? (
          results.map((m) => <span key={m.id}>{m.title}</span>)
        ) : (
          <p className="bk-note">{locale === "cn" ? "没有符合条件的作品" : "No matching titles"}</p>
        )}
      </section>
    </div>
  );
}
export const Search: StoryObj<typeof FilterPanel> = { name: "组合筛选", render: () => <Example /> };
