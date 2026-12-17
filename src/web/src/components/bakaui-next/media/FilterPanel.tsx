import { LuFilter, LuRotateCcw, LuSearch } from "react-icons/lu";

import { Button, Input } from "../base";
import { useBakaUI } from "../provider";

import "./media.css";

export interface FilterGroup {
  id: string;
  label: string;
  options: ReadonlyArray<{ value: string; label: string; count?: number }>;
}

type Selection = Readonly<Record<string, readonly string[]>>;

export interface FilterPanelProps {
  groups: readonly FilterGroup[];
  query: string;
  selected: Selection;
  onChange: (query: string, next: Selection) => void;
  onApply: () => void;
}

const copy = {
  cn: {
    title: "筛选资源",
    clear: "清空筛选",
    query: "搜索标题或作者",
    any: "属于",
    selected: "已选条件",
    apply: "搜索",
    group: "同组满足任一项，跨组全部满足",
  },
  en: {
    title: "Filter resources",
    clear: "Clear filters",
    query: "Search titles or creators",
    any: "Any of",
    selected: "Selected",
    apply: "Search",
    group: "Any within each group, all across groups",
  },
};

export function FilterPanel({ groups, query, selected, onChange, onApply }: FilterPanelProps) {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const count = Object.values(selected).reduce((n, values) => n + values.length, 0);
  const toggle = (group: string, value: string) => {
    const current = selected[group] ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];

    onChange(query, { ...selected, [group]: next });
  };

  return (
    <form
      aria-label={t.title}
      className="bk-media-filters"
      onSubmit={(e) => {
        e.preventDefault();
        onApply();
      }}
    >
      <div className="bk-media-filter-heading">
        <LuFilter aria-hidden size={16} />
        <strong>{t.title}</strong>
        <Button
          iconOnly
          aria-label={t.clear}
          intent="ghost"
          size="sm"
          type="button"
          onPress={() => onChange("", {})}
        >
          <LuRotateCcw aria-hidden size={16} />
        </Button>
      </div>
      <Input
        aria-label={t.query}
        placeholder={t.query}
        value={query}
        onValueChange={(q) => onChange(q, selected)}
      />
      {groups.map((g) => (
        <fieldset key={g.id} className="bk-media-group">
          <legend>
            {g.label}
            <span>{t.any}</span>
          </legend>
          <div>
            {g.options.map((option) => {
              const active = selected[g.id]?.includes(option.value) ?? false;

              return (
                <Button
                  key={option.value}
                  aria-pressed={active}
                  className={`bk-media-option${active ? " is-active" : ""}`}
                  intent="secondary"
                  size="sm"
                  type="button"
                  onPress={() => toggle(g.id, option.value)}
                >
                  {option.label} {option.count != null && <span>{option.count}</span>}
                </Button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="bk-media-filter-submit">
        <small>{t.group}</small>
        <Button intent="primary" type="submit">
          <LuSearch aria-hidden size={16} />
          {t.apply}
          {count > 0 && <span aria-label={t.selected}>({count})</span>}
        </Button>
      </div>
    </form>
  );
}
