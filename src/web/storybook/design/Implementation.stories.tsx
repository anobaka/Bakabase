import type { Meta, StoryObj } from "@storybook/react-vite";

import { LuArrowUpRight } from "react-icons/lu";

import { names, kinds, implementations } from "../implementation";

import { useStoryHref } from "./useStoryHref";

import { Chip, useBakaUI } from "@/components/bakaui-next";

import "./reference.css";

function Catalog() {
  const { locale } = useBakaUI();
  const url = useStoryHref();
  const i = locale === "cn" ? 0 : 1;

  return (
    <div className="bk-stack">
      <div>
        <h1 className="bk-heading">{i ? "Implementation guide" : "新版实现清单"}</h1>
        <p className="bk-lead">
          {i
            ? "Select a component to try it. Reuse behavior when public slots work. Keep layout and product semantics in BakaUI."
            : "点组件名称进入示例。使用 HeroUI 的公开接口接入交互行为，组件的布局和业务含义由 BakaUI 控制。"}
        </p>
      </div>
      <div className="bk-impl-list">
        {names.map((k) => {
          const rec = implementations[k];
          const id =
            k === "BakaUIProvider"
              ? "02-foundations-bakauiprovider--playground"
              : rec.strategy === "compound"
                ? "04-patterns-" +
                  k.toLowerCase() +
                  "--" +
                  (k === "FilterPanel" ? "search" : "states")
                : "03-components-" + k.toLowerCase() + "--playground";

          return (
            <div key={k}>
              <div>
                <a href={url(id)} target="_top">
                  {k} <LuArrowUpRight />
                </a>
                <Chip
                  tone={
                    rec.strategy === "adapter"
                      ? "violet"
                      : rec.strategy === "compound"
                        ? "success"
                        : "accent"
                  }
                >
                  {kinds[rec.strategy][i]}
                </Chip>
              </div>
              <div>
                <b>{rec.uses}</b>
                <code>{rec.source}</code>
              </div>
              <p>{rec.note[i]}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
const meta = { title: "01 Design/新版实现", component: Catalog } satisfies Meta<typeof Catalog>;

export default meta;
export const Index: StoryObj<typeof meta> = { name: "实现与依赖" };
