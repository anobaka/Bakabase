import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Entry } from "virtual:bakaui-inventory";

import { useEffect, useRef, useState } from "react";
import { LuSearch, LuArrowDownWideNarrow, LuArrowDownAZ, LuFileCode2 } from "react-icons/lu";
import report from "virtual:bakaui-inventory";

import { Button, Chip, Input, Select, useBakaUI } from "@/components/bakaui-next";

import "./inventory.css";

const copy = {
  cn: {
    heading: "现有组件盘点",
    intro: "选择导出项，查看实际实现和迁移注意事项。统计在构建时从源码生成。",
    modules: "组件目录",
    exports: "运行时导出",
    consumers: "引用旧 BakaUI 的文件",
    hero: "直接引入 HeroUI 的文件",
    keyword: "查找组件",
    hint: "组件名、依赖或目录",
    implementation: "实现方式",
    risk: "迁移风险",
    types: {
      all: "全部实现",
      direct: "HeroUI 直出",
      light: "轻封装",
      deep: "深封装",
      custom: "自研",
      external: "其他组件库",
    },
    risks: { all: "全部风险", high: "高", medium: "中", low: "低" },
    results: "匹配",
    sort: "按名称排序",
    popular: "按引用数排序",
    name: "导出项",
    source: "实现来源",
    files: "文件数",
    details: "实现详情",
    module: "同目录下的其他导出",
    dependencies: "文件内运行时依赖",
    attention: "实现与迁移建议",
    none: "没有符合条件的导出项",
    reset: "重置",
    definition: "统计业务源码中含运行时导入的不同文件。排除组件库内部、SDK、测试及示例。重叠文件数",
    explanation: "风险等级表示迁移时建议投入的验证力度。",
    riskLabel: "风险",
    directUsage: (count: number) => `直接引用对应 HeroUI 导出的文件 · ${count}`,
  },
  en: {
    heading: "Existing components",
    intro:
      "Select an export to inspect its implementation and migration notes. Counts come from source at build time.",
    modules: "Component folders",
    exports: "Runtime exports",
    consumers: "Files using legacy BakaUI",
    hero: "Files importing HeroUI directly",
    keyword: "Find a component",
    hint: "Name, package or folder",
    implementation: "Approach",
    risk: "Migration risk",
    types: {
      all: "All implementations",
      direct: "Direct HeroUI",
      light: "Light adapter",
      deep: "Deep adapter",
      custom: "In-house",
      external: "Other library",
    },
    risks: { all: "All risks", high: "High", medium: "Medium", low: "Low" },
    results: "Matches",
    sort: "Sort by name",
    popular: "Sort by usage",
    name: "Export",
    source: "Provider",
    files: "Files",
    details: "Implementation details",
    module: "Other exports in this folder",
    dependencies: "Runtime imports in file",
    attention: "Implementation and migration",
    none: "No matching exports",
    reset: "Reset",
    definition:
      "Counts distinct source files with runtime imports, excluding library internals, SDK, tests and examples. Files using both",
    explanation: "Risk estimates the depth of testing recommended during migration.",
    riskLabel: "risk",
    directUsage: (count: number) =>
      `Direct HeroUI imports in ${count} ${count === 1 ? "file" : "files"}.`,
  },
};

const tone = { low: "success", medium: "warning", high: "danger" } as const;
const options = (translated: Record<string, string>) =>
  Object.entries(translated).map(([value, label]) => ({ value, label }));
const visibleProvider = (provider: string) => (provider === "@heroui/react" ? "HeroUI" : provider);

function Inventory() {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [risk, setRisk] = useState("all");
  const [sorted, setSorted] = useState(false);
  const [selected, setSelected] = useState("Modal");
  const list = useRef<HTMLDivElement>(null);
  const matches = report.components.filter((item) => {
    const parts = [
      item.name,
      item.directory,
      item.provider,
      visibleProvider(item.provider),
      ...item.imports,
      ...item.bindings,
    ];

    return (
      (kind === "all" || item.kind === kind) &&
      (risk === "all" || item.risk === risk) &&
      parts.some((s) => s.toLowerCase().includes(query.trim().toLowerCase()))
    );
  });

  if (sorted) matches.sort((a, b) => a.name.localeCompare(b.name, "en"));
  const current = matches.find((item) => item.name === selected) ?? matches[0];
  const siblings = report.components.filter(
    (row) => row.directory === current?.directory && row !== current,
  );

  useEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [query, kind, risk, sorted]);
  const metrics = [
    [report.modules, t.modules],
    [report.components.length, t.exports],
    [report.bakauiFiles, t.consumers],
    [report.heroFiles, t.hero],
  ] as const;

  function reset() {
    setRisk("all");
    setKind("all");
    setQuery("");
  }
  function related(item: Entry) {
    reset();
    setSelected(item.name);
  }

  return (
    <section aria-label={t.heading} className="inv-screen">
      <div className="inv-intro">
        <h1>{t.heading}</h1>
        <p>{t.intro}</p>
      </div>
      <dl className="inv-metrics">
        {metrics.map(([count, name]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
      <p className="inv-footnote">
        {t.definition} · {report.overlap}
      </p>
      <div className="inv-controls">
        <Input
          label={t.keyword}
          placeholder={t.hint}
          startContent={<LuSearch aria-hidden size={16} />}
          type="search"
          value={query}
          onValueChange={setQuery}
        />
        <Select
          label={t.implementation}
          options={options(t.types)}
          value={kind}
          onValueChange={setKind}
        />
        <Select label={t.risk} options={options(t.risks)} value={risk} onValueChange={setRisk} />
        <Button
          intent="secondary"
          isDisabled={!query && kind === "all" && risk === "all"}
          onPress={reset}
        >
          {t.reset}
        </Button>
      </div>
      <div className="inv-grid">
        <div className="inv-results">
          <div className="inv-result-count">
            <strong aria-live="polite">
              {t.results} · {matches.length}
            </strong>
            <Button intent="ghost" size="sm" onPress={() => setSorted(!sorted)}>
              {sorted ? <LuArrowDownWideNarrow aria-hidden /> : <LuArrowDownAZ aria-hidden />}
              {sorted ? t.popular : t.sort}
            </Button>
          </div>
          {current ? (
            <div ref={list} className="inv-items">
              <div className="inv-head">
                <span>{t.name}</span>
                <span>{t.implementation}</span>
                <span>{t.risk}</span>
                <span>{t.files}</span>
              </div>
              {matches.map((item) => (
                <Button
                  key={item.name}
                  aria-pressed={current === item}
                  className="inv-row"
                  intent="ghost"
                  onPress={() => setSelected(item.name)}
                >
                  <strong>{item.name}</strong>
                  <span>{t.types[item.kind]}</span>
                  <span className={`inv-risk inv-${item.risk}`}>{t.risks[item.risk]}</span>
                  <span>{item.consumers}</span>
                </Button>
              ))}
            </div>
          ) : (
            <div className="inv-none">{t.none}</div>
          )}
        </div>
        {current && (
          <aside aria-label={t.details} className="inv-detail">
            <div className="inv-title">
              <LuFileCode2 aria-hidden size={20} />
              <h2>{current.name}</h2>
            </div>
            <div className="inv-tags">
              <Chip tone="violet">{t.types[current.kind]}</Chip>
              <Chip tone={tone[current.risk]}>
                {t.risks[current.risk]}
                {locale === "en" ? " " : ""}
                {t.riskLabel}
              </Chip>
            </div>
            <code className="inv-path">
              {current.file.split("/").map((part, i) => (
                <span key={i}>
                  {i > 0 && (
                    <>
                      /<wbr />
                    </>
                  )}
                  {part}
                </span>
              ))}
            </code>
            {current.heroConsumers > 0 && (
              <p className="inv-usage">{t.directUsage(current.heroConsumers)}</p>
            )}
            <h3>{t.source}</h3>
            <code>
              {current.provider}
              {current.name === "Icon"
                ? " → icons/[type].js"
                : current.bindings.length > 0 && " → " + current.bindings.join(", ")}
            </code>
            <h3>{t.attention}</h3>
            <p>{current.note[locale === "cn" ? 0 : 1]}</p>
            {current.imports.length > 0 && (
              <>
                <h3>{t.dependencies}</h3>
                <code>{current.imports.join(" · ")}</code>
              </>
            )}
            {siblings.length > 0 && (
              <>
                <h3>{t.module}</h3>
                <div className="inv-siblings">
                  {siblings.map((item) => (
                    <Button key={item.name} size="sm" onPress={() => related(item)}>
                      {item.name}
                    </Button>
                  ))}
                </div>
              </>
            )}
            <p className="inv-footnote">{t.explanation}</p>
          </aside>
        )}
      </div>
    </section>
  );
}

const meta = {
  title: "01 Design/现有组件盘点",
  component: Inventory,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Inventory>;

export default meta;
export const Catalog: StoryObj<typeof meta> = { name: "实现与风险" };
