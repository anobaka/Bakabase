import type { Meta, StoryObj } from "@storybook/react-vite";
import type { Area, Entry } from "virtual:bakaui-inventory";

import { useEffect, useRef, useState } from "react";
import {
  LuSearch,
  LuArrowDownWideNarrow,
  LuArrowDownAZ,
  LuFileCode2,
  LuChevronDown,
  LuChevronUp,
} from "react-icons/lu";
import report from "virtual:bakaui-inventory";

import { Button, Chip, Input, Select, useBakaUI } from "@/components/bakaui-next";

import "./inventory.css";

const copy = {
  cn: {
    heading: "现有组件盘点",
    intro: "选择导出项，查看实际实现和迁移注意事项。统计在构建时从源码生成。",
    modules: "旧版组件目录",
    exports: "旧版运行时导出",
    consumers: "旧 BakaUI",
    hero: "直接引入 HeroUI",
    total: "业务文件去重合计",
    distribution: "按目录查看引用",
    folder: "源码目录",
    distinct: "去重",
    legacy: "旧版",
    bindings: "Next 具名导入 · 文件数",
    context: `其中 ${report.nextComponentFiles} 个文件直接按名称引入 Next 组件，${report.nextContextOnly} 个文件仅引入 BakaUIProvider 或 useBakaUI。仅继承主题或兼容样式不计入 Next。引用数不能直接推算迁移进度。`,
    grouping: "按 src/pages 下一级目录及 src 下其他顶级目录分组。点击数字列的标题可排序。",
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
    definition: `按文件统计三类静态运行时导入，排除类型、组件库内部、SDK、测试和示例。同一文件可计入多列，其中 ${report.overlap} 个文件同时引入旧 BakaUI 和 HeroUI。`,
    explanation: "风险等级表示迁移时建议投入的验证力度。",
    riskLabel: "风险",
    directUsage: (count: number) => `直接引用对应 HeroUI 导出的文件 · ${count}`,
  },
  en: {
    heading: "Existing components",
    intro:
      "Select an export to inspect its implementation and migration notes. Counts come from source at build time.",
    modules: "Legacy folders",
    exports: "Legacy exports",
    consumers: "Legacy BakaUI",
    hero: "Direct HeroUI",
    total: "Distinct app files",
    distribution: "Usage by folder",
    folder: "Source folder",
    distinct: "Total",
    legacy: "Legacy",
    bindings: "Named Next imports · files",
    context: `Direct named Next component imports in ${report.nextComponentFiles} files. Provider or hook only · ${report.nextContextOnly}. A theme or compatibility style alone does not count as a Next import. File counts alone cannot measure migration progress.`,
    grouping:
      "Grouped by folder under src/pages and by other top-level folders under src. Select a numeric column heading to sort.",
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
    definition: `Files with static runtime imports, excluding types, library internals, SDK, tests and examples. All three categories can overlap. ${report.overlap} files import both legacy BakaUI and HeroUI.`,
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

function UsageByFolder() {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<{ key: Exclude<keyof Area, "path">; ascending: boolean }>({
    key: "files",
    ascending: false,
  });
  const rows = [...report.areas].sort(
    (a, b) =>
      (a[sort.key] - b[sort.key]) * (sort.ascending ? 1 : -1) || a.path.localeCompare(b.path, "en"),
  );
  const columns = [
    ["files", t.distinct],
    ["legacy", t.legacy],
    ["next", "Next"],
    ["hero", "HeroUI"],
  ] as const;

  return (
    <>
      <div className="inv-summary">
        <p className="inv-footnote">{t.definition}</p>
        <Button aria-expanded={open} size="sm" onPress={() => setOpen(!open)}>
          {t.distribution}
          {open ? <LuChevronUp aria-hidden /> : <LuChevronDown aria-hidden />}
        </Button>
      </div>
      {open && (
        <section aria-label={t.distribution} className="inv-detail inv-areas">
          <strong>{t.bindings}</strong>
          <div className="inv-tags">
            {report.nextExports.map(({ name, files }) => (
              <Chip key={name} tone="violet">
                {name} · {files}
              </Chip>
            ))}
          </div>
          <p>{t.context}</p>
          <p className="inv-footnote">{t.grouping}</p>
          <div className="inv-table">
            <table aria-label={t.distribution}>
              <thead>
                <tr>
                  <th scope="col">{t.folder}</th>
                  {columns.map(([key, label]) => (
                    <th
                      key={key}
                      aria-sort={
                        key === sort.key ? (sort.ascending ? "ascending" : "descending") : undefined
                      }
                      scope="col"
                    >
                      <Button
                        intent="ghost"
                        size="sm"
                        onPress={() =>
                          setSort({ key, ascending: key === sort.key && !sort.ascending })
                        }
                      >
                        {label}
                        {key === sort.key &&
                          (sort.ascending ? (
                            <LuChevronUp aria-hidden />
                          ) : (
                            <LuChevronDown aria-hidden />
                          ))}
                      </Button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.path}>
                    <th scope="row">{row.path}</th>
                    {columns.map(([key]) => (
                      <td key={key}>{row[key]}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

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
    [report.distinctFiles, t.total],
    [report.bakauiFiles, t.consumers],
    [report.nextFiles, "BakaUI Next"],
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
      <UsageByFolder />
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
