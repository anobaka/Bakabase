import type { PathMarkProps } from "@/components/bakaui-next/media";

import { useState } from "react";
import { LuCheck, LuChevronRight, LuFolder, LuMonitor, LuRefreshCw } from "react-icons/lu";

import { artwork } from "./catalog";

import {
  Button,
  NavigationIcon,
  Checkbox,
  Chip,
  Input,
  Switch,
  useBakaUI,
} from "@/components/bakaui-next";
import { PathMark } from "@/components/bakaui-next/media";

const copy = {
  cn: {
    title: "收录与归类",
    subtitle: "选中目录并添加标记。同步会按此规则生成资源、填写属性和归类，原文件留在原处。",
    file: "按文件收录",
    folder: "按文件夹收录",
    example: "收录示例",
    source: "插画库",
    sample: "春日画册",
    cover: "封面.png",
    page: "内页.png",
    resource: "识别资源",
    property: "填写属性",
    library: "关联媒体库",
    author: "作者",
    art: "插画",
    pending: "待同步",
    sync: "同步标记",
    synced: "已同步",
    name: "名称",
    tag: "路径标记",
    count: "子目录",
    found: "条资源",
    byName: "筛选目录名称",
    more: "仅显示已标记",
    none: "此目录暂无标记",
    missing: "未找到匹配的目录",
    hint: "仅在此示例中模拟同步。",
    authors: ["林溪", "江映", "白桦", "叶青", "拾光工作室", "往期画册", "未分类"],
    rules: ["下一级的每个文件夹收为一条资源", "将当前目录名写入作者属性", "将收录的资源归入插画库"],
  },
  en: {
    title: "Add & organize",
    subtitle:
      "Mark a folder to index items, fill fields and assign a library when synced. Your files stay in place.",
    file: "By file",
    folder: "By folder",
    example: "Indexing example",
    source: "Art books",
    sample: "Spring album",
    cover: "Cover.png",
    page: "Page.png",
    resource: "Index resources",
    property: "Fill a field",
    library: "Assign a library",
    author: "Creator",
    art: "Art",
    pending: "Pending",
    sync: "Sync marks",
    synced: "Synced",
    name: "Name",
    tag: "Path marks",
    count: "Folders",
    found: "items",
    byName: "Find a folder",
    more: "Marked only",
    none: "No marks yet",
    missing: "No matching folders",
    hint: "Sync is simulated in this example.",
    authors: ["Lin Xi", "Jiang Ying", "Birch", "Ye Qing", "Lumi Studio", "Archive", "Unsorted"],
    rules: [
      "Index each immediate subfolder as one item",
      "Use the current folder name as creator",
      "Assign indexed items to the art library",
    ],
  },
};
const kinds = ["resource", "property", "library"] as const;
const defaults = [7, 3, 1, 5, 5, 0, 0];
const counts = [3, 2, 3, 4, 2, 3, 2];
const pendingAtStart = [3, 3, 1, 4, 5, 0, 0];

export function Ingest() {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [marks, setMarks] = useState(defaults);
  const [saved, setSaved] = useState(pendingAtStart);
  const [active, setActive] = useState(0);
  const [folder, setFolder] = useState(false);
  const [query, setQuery] = useState("");
  const [markedOnly, setMarkedOnly] = useState(false);
  const rows = t.authors
    .map((name, id) => ({ name, id }))
    .filter(
      ({ name, id }) =>
        name.toLowerCase().includes(query.trim().toLowerCase()) && (!markedOnly || marks[id] !== 0),
    );
  const selected = rows.find((r) => r.id === active) ?? rows[0];
  const pending = marks.filter((row, i) => row !== saved[i]).length;
  const ruleProps = (id: number, i: number): PathMarkProps => ({
    kind: kinds[i],
    name: [undefined, t.author, t.art][i],
    state: (marks[id] ^ saved[id]) & (1 << i) ? "queued" : "ready",
  });

  return (
    <div className="bk-media-ingest">
      <div className="bk-media-heading">
        <h1>{t.title}</h1>
        <Button intent="primary" isDisabled={!pending} onPress={() => setSaved(marks)}>
          {pending ? <LuRefreshCw /> : <LuCheck />}
          {pending ? `${t.sync} (${pending})` : t.synced}
        </Button>
      </div>
      <p>{t.subtitle}</p>
      <div className="bk-media-example">
        <div>
          <div aria-label={t.example} className="bk-media-actions" role="group">
            {[t.file, t.folder].map((s, i) => (
              <Button
                key={s}
                aria-pressed={folder === Boolean(i)}
                intent="ghost"
                size="sm"
                onPress={() => setFolder(Boolean(i))}
              >
                {s}
              </Button>
            ))}
          </div>
          <strong>
            <LuFolder /> {t.authors[0]} / {t.sample}
          </strong>
          <small>
            {t.cover}　{t.page}
          </small>
        </div>
        <div aria-live="polite">
          <strong>{t.resource}</strong>
          <div className="bk-media-example-count">
            <img alt="" src={artwork("day.png")} />
            {!folder && <img alt="" src={artwork("night.png")} />}
            {folder ? 1 : 2} {folder && locale === "en" ? "item" : t.found}
          </div>
        </div>
        <div>
          <strong>{t.property}</strong>
          {t.author} · {t.authors[0]}
        </div>
        <div>
          <strong>{t.library}</strong>
          {t.art}
        </div>
      </div>
      <div className="bk-media-explorer">
        <section>
          <div className="bk-media-files-bar">
            <strong>
              <LuMonitor />
              {t.source}
            </strong>
            <Input
              aria-label={t.byName}
              placeholder={t.byName}
              value={query}
              onValueChange={setQuery}
            />
            <Switch isSelected={markedOnly} onValueChange={setMarkedOnly}>
              {t.more}
            </Switch>
          </div>
          <div aria-hidden className="bk-media-labels">
            <span>{t.name}</span>
            <span>{t.tag}</span>
            <span>{t.count}</span>
          </div>
          {rows.length ? (
            rows.map(({ name, id }) => (
              <div key={id} className="bk-media-entry" data-active={selected?.id === id}>
                <Button
                  aria-pressed={selected?.id === id}
                  intent="ghost"
                  onPress={() => setActive(id)}
                >
                  <LuFolder />
                  {name}
                </Button>
                <div className="bk-media-marks">
                  {kinds.map((kind, i) =>
                    marks[id] & (1 << i) ? <PathMark key={kind} {...ruleProps(id, i)} /> : null,
                  )}
                  {marks[id] === 0 && <small>{t.none}</small>}
                </div>
                <span>
                  {counts[id]} <LuChevronRight size={13} />
                </span>
              </div>
            ))
          ) : (
            <div className="bk-media-empty">{t.missing}</div>
          )}
        </section>
        {selected && (
          <aside>
            <div className="bk-media-heading">
              <h2>{t.tag}</h2>
              {saved[selected.id] !== marks[selected.id] && <Chip tone="warning">{t.pending}</Chip>}
            </div>
            <div className="bk-media-directory">
              <NavigationIcon name="media" size={36} />
              <div>
                <strong>{selected.name}</strong>
                <small>
                  /{t.source}/{selected.name}
                </small>
              </div>
            </div>
            {kinds.map((kind, i) => (
              <div key={kind} className="bk-media-rule">
                <Checkbox
                  isSelected={Boolean(marks[selected.id] & (1 << i))}
                  onValueChange={() =>
                    setMarks((rows) =>
                      rows.map((row, id) => (id === selected.id ? row ^ (1 << i) : row)),
                    )
                  }
                >
                  {t[kind]}
                </Checkbox>
                <small>{t.rules[i]}</small>
              </div>
            ))}
            <p>{t.hint}</p>
          </aside>
        )}
      </div>
    </div>
  );
}
