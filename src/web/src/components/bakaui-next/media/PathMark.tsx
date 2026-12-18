import { LuClock, LuRefreshCw, LuAlertTriangle, LuPlus } from "react-icons/lu";

import { Chip } from "../base";
import { useBakaUI } from "../provider";

import "./media.css";

export interface PathMarkProps {
  kind: "resource" | "property" | "library";
  name?: string;
  state?: "ready" | "queued" | "syncing" | "error" | "preview";
}

const copy = {
  cn: {
    resource: "资源",
    property: "属性",
    library: "媒体库",
    ready: "已同步",
    queued: "待同步",
    syncing: "同步中",
    error: "同步失败",
    preview: "待新增",
  },
  en: {
    resource: "Resource",
    property: "Field",
    library: "Library",
    ready: "Synced",
    queued: "Pending",
    syncing: "Syncing",
    error: "Sync failed",
    preview: "To add",
  },
};
const tones = { resource: "success", property: "neutral", library: "violet" } as const;
const badges = { queued: LuClock, syncing: LuRefreshCw, error: LuAlertTriangle, preview: LuPlus };

export function PathMark({ kind, name, state = "ready" }: PathMarkProps) {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const text = [t[kind], name].filter(Boolean).join(" · ");
  const Status = state === "ready" ? null : badges[state];

  return (
    <span className="bk-media-mark" title={`${text} · ${t[state]}`}>
      <Chip tone={tones[kind]}>
        <span className="bk-media-mark-text">{text}</span>
      </Chip>
      {Status && (
        <span className="bk-media-flag" data-status={state}>
          <Status aria-hidden size={12} />
        </span>
      )}
      <span className="bk-media-sr">{t[state]}</span>
    </span>
  );
}
