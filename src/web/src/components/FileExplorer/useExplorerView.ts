import { useState } from "react";
import { defaultThumbnailSize, minThumbnailSize, maxThumbnailSize } from "./components/ThumbnailBrowser";

export type ExplorerView = "list" | "grid";

export type ExplorerViewContext = "filesystem" | "recorded" | "picker" | "coverPicker" | "virtual";

export default function useExplorerView(context: ExplorerViewContext, defaultView: ExplorerView, remember = true) {
  const key = `bakabase-file-explorer:${context}:view`;
  const [settings, setSettings] = useState(() => {
    const initial: { view: ExplorerView; size: number } = { view: defaultView, size: defaultThumbnailSize };
    if (!remember) return initial;
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "null");
      if (saved?.view === "list" || saved?.view === "grid") initial.view = saved.view;
      if ([minThumbnailSize, defaultThumbnailSize, maxThumbnailSize].includes(saved?.size)) initial.size = saved.size;
    } catch { /* Storage can be unavailable in private windows. */ }
    return initial;
  });
  const [gridMounted, setGridMounted] = useState(settings.view === "grid");
  const update = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (next.view === "grid") setGridMounted(true);
    if (!remember) return;
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the session preference. */ }
  };
  return { ...settings, gridMounted, update };
}
