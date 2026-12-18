import type { Meta, StoryObj } from "@storybook/react-vite";

import { LuArrowUpRight, LuArrowRight, LuSearch } from "react-icons/lu";
import report from "virtual:bakaui-inventory";
import { useState } from "react";

import { catalog, genres, copy, initialFavorites } from "../media/catalog";
import { names } from "../implementation";

import { useStoryHref } from "./useStoryHref";

import { useBakaUI, Button, Chip, Switch, Input } from "@/components/bakaui-next";
import "./overview.css";

const content = {
  cn: {
    title: "原色掌机",
    stage: "设计系统 · 评审版",
    lead: "先看真实操作，再检查组件的实现和边界。这里的示例使用本地数据，调整不会影响媒体库。",
    cta: "浏览资源页",
    tokens: "设计规范",
    quick: "评审入口",
    panel: "组件试用",
    next: "新版公开组件",
    existing: "旧版运行时导出",
    look: "每个示例顶部可以展开「实现方式」。用工具栏切换主题、密度、语言和视口。",
    accent: "仅收藏",
    filter: "片名、作者或标签",
    search: "搜索",
    synced: "已同步",
    group: "动画电影",
    links: [
      ["新版实现清单", "查底层组件、源码位置与迁移注意事项。"],
      ["现有组件盘点", "按依赖或风险查找旧组件。"],
      ["收录与归类", "看长路径、标记状态和筛选控件。"],
      ["样式隔离", "对比加载应用样式前后的控件与弹层。"],
    ],
  },
  en: {
    title: "Arcade",
    stage: "Design system · Preview",
    lead: "Try a workflow, then inspect the components behind it. The examples use local data and leave your library untouched.",
    cta: "Explore the library",
    tokens: "Design tokens",
    quick: "Review paths",
    panel: "Try the controls",
    next: "New components",
    existing: "Legacy exports",
    look: "Expand Implementation in each example. The toolbar controls theme, density, language and viewport.",
    accent: "Favorites only",
    filter: "Title, creator or tag",
    search: "Search",
    synced: "Synced",
    group: "Animated films",
    links: [
      ["New implementations", "Check dependencies, source paths and migration notes."],
      ["Legacy inventory", "Search by dependency or risk."],
      ["Add & organize", "Review paths, rule states and filters."],
      ["Style isolation", "Compare controls and overlays with and without host CSS."],
    ],
  },
};
const links = [
  "01-design-新版实现--index",
  "01-design-现有组件盘点--catalog",
  "05-screens-收录与归类--review",
  "06-qa-isolation--compare",
];
const icons = ["data", "collection", "media", "tools"];

function Overview() {
  const { theme, locale } = useBakaUI();
  const t = content[locale];
  const url = useStoryHref();
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(false);
  const [searched, setSearched] = useState(false);
  const matches = catalog(locale).filter(
    (m) =>
      (!favorites || initialFavorites.includes(m.id)) &&
      [m.title, m.creator, genres[locale][m.genre], m.quality].some((v) =>
        v.toLowerCase().includes(query.trim().toLowerCase()),
      ),
  );
  const src = new URL("art/" + (theme === "dark" ? "night" : "day") + ".png", document.baseURI)
    .href;

  return (
    <div className="bk-overview">
      <section className="bk-mast" style={{ backgroundImage: 'url("' + src + '")' }}>
        <div>
          <small>021-A　/　{t.stage}</small>
          <h1>
            BakaUI <em>{t.title}</em>
          </h1>
          <p>{t.lead}</p>
          <div className="bk-row">
            <a href={url("05-screens-资源浏览--review")} target="_top">
              {t.cta}
              <LuArrowRight />
            </a>
            <a href={url("02-foundations-tokens--palette")} target="_top">
              {t.tokens}
              <LuArrowUpRight />
            </a>
          </div>
        </div>
      </section>
      <div className="bk-start-content">
        <div className="bk-row bk-start-stats">
          <div>
            <b>{names.length}</b> {t.next}
          </div>
          <div>
            <b>{report.components.length}</b> {t.existing}
          </div>
          <span>{t.look}</span>
        </div>
        <h2 className="bk-section-head">{t.quick}</h2>
        <div className="bk-start-links">
          {links.map((id, k) => (
            <a key={id} href={url(id)} target="_top">
              <div>
                <img
                  alt=""
                  height="32"
                  src={new URL("brand/pixel/" + icons[k] + ".svg", document.baseURI).href}
                  width="32"
                />
                <LuArrowUpRight />
              </div>
              <b>{t.links[k][0]}</b>
              <span>{t.links[k][1]}</span>
            </a>
          ))}
        </div>
        <h2 className="bk-section-head">{t.panel}</h2>
        <form
          className="bk-quick-test"
          onSubmit={(e) => {
            e.preventDefault();
            setSearched(true);
          }}
        >
          <Input
            aria-label={t.search}
            placeholder={t.filter}
            startContent={<LuSearch size={16} />}
            value={query}
            onValueChange={setQuery}
          />
          <Switch isSelected={favorites} onValueChange={setFavorites}>
            {t.accent}
          </Switch>
          <Chip tone="violet">{t.group}</Chip>
          <Chip tone="success">{t.synced}</Chip>
          <Button intent="primary" type="submit">
            <LuSearch />
            {t.search}
          </Button>
        </form>
        {searched && (
          <output className="bk-row bk-results">
            {matches.length
              ? matches.map((m) => <Chip key={m.id}>{m.title}</Chip>)
              : copy[locale].empty}
          </output>
        )}
      </div>
    </div>
  );
}
const meta = {
  title: "00 Start/BakaUI",
  component: Overview,
  parameters: { screen: true },
} satisfies Meta<typeof Overview>;

export default meta;
export const Welcome: StoryObj<typeof meta> = { name: "设计系统概览" };
