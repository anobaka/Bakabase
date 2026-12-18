import type { ComponentName } from "./implementation";

import { implementations, kinds } from "./implementation";

import { useBakaUI } from "@/components/bakaui-next";

export function Evidence({ items }: { items: ComponentName[] }) {
  const { locale } = useBakaUI(),
    en = locale === "en",
    i = en ? 1 : 0;

  return (
    <details className="bk-evidence">
      <summary>
        <b>{en ? "Implementation" : "实现方式"}</b>
        {items.map((k) => (
          <span key={k}>
            {k} · {kinds[implementations[k].strategy][i]}
          </span>
        ))}
        <em>{en ? "Inspect dependencies" : "查看依赖与注意事项"}</em>
      </summary>
      {items.map((k) => {
        const item = implementations[k];

        return (
          <div key={k}>
            <strong>{k}</strong>　{item.uses}
            <p>{item.note[i]}</p>
            <code>src/components/bakaui-next/{item.source}</code>
          </div>
        );
      })}
    </details>
  );
}
