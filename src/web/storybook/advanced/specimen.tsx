import type { ReactNode } from "react";

import { useBakaUI } from "@/components/bakaui-next/provider";

import "./specimen.css";

const messages = {
  cn: {
    select: "选择作品的媒体库",
    selectTip: "用方向键浏览，回车选择。清空按钮可以通过 Tab 聚焦。",
    library: "所属媒体库",
    animation: "动画电影",
    art: "插画与画册",
    audio: "音声",
    offline: "游戏（未连接）",
    disabled: "只读示例",
    missing: "选择一个媒体库后再保存。",
    labels: "作品标签",
    none: "没有可用的媒体库",
    open: "编辑收藏",
    dialog: "移动收藏",
    move: "移动到",
    name: "蓝鲸气象站",
    approve: "确认移动",
    failed: "模拟保存失败，选择仍然保留。请再次确认。",
    failFirst: "模拟第一次保存失败",
    moved: "已保存",
    modalTip: "展开弹窗中的下拉列表，按 Esc 仅关闭最上层。确认期间避免重复提交。",
    sort: "排序方式",
    sortTip: "按回车或空格打开，点击外部或按 Esc 关闭。",
    order: "资源排序",
    newest: "最近添加",
    year: "发行年份",
    title: "作品名称",
    shortcut: "查看快捷键",
    hint: "切换列表与封面视图",
    tooltipTip: "悬停或用 Tab 移入焦点，按 Esc 隐藏提示。",
    view: "切换视图",
    cover: "封面视图",
    list: "列表视图",
    tabs: "作品资料",
    tabsTip: "用左右方向键切换，键盘导航会跳过禁用项。",
    summary: "简介",
    metadata: "属性",
    collection: "集合",
    reviews: "评论",
    synopsis: "气象台的旧日志里藏着一份从未发出的晴空预报。",
    fieldText: "2025 年 · 动画电影 · 118 分钟",
    setText: "已加入「海岛与星空」片单。",
    accordion: "常见问题",
    accordionTip: "点击标题展开。切换多项模式，比较多个选项。",
    multi: "允许展开多项",
    q1: "收录时会移动原文件吗？",
    a1: "收录只记录资源的位置，原文件仍留在原处。",
    q2: "一套画册如何显示为一条资源？",
    a2: "选择按文件夹收录，再检查右侧预览中的目录范围。",
    q3: "获取网络资料（不可用）",
  },
  en: {
    select: "Choose a library",
    selectTip: "Move with the arrow keys and press Enter to select. Tab to reach the clear action.",
    library: "Library",
    animation: "Anime",
    art: "Illustrations",
    audio: "Audio",
    offline: "Games (offline)",
    disabled: "Disabled example",
    missing: "Choose a library before saving.",
    labels: "Tags",
    none: "No libraries available",
    open: "Edit collection",
    dialog: "Move title",
    move: "Destination",
    name: "Blue Whale Station",
    approve: "Move",
    failed: "Simulated save failure. Your selection was kept. Confirm to try again.",
    failFirst: "Simulate a failed first save",
    moved: "Saved",
    modalTip:
      "Open the select in the dialog. Escape closes the topmost layer. A pending save blocks repeat submissions.",
    sort: "Sort by",
    sortTip: "Open with Enter or Space. Click outside or press Escape to dismiss.",
    order: "Sort titles",
    newest: "Recently added",
    year: "Year",
    title: "Title",
    shortcut: "View shortcuts",
    hint: "Switch between covers and a list",
    tooltipTip: "Hover or press Tab to focus. Escape hides the tooltip.",
    view: "Change view",
    cover: "Cover view",
    list: "List view",
    tabs: "Title information",
    tabsTip: "Switch tabs with the arrow keys. Disabled tabs are skipped.",
    summary: "Overview",
    metadata: "Fields",
    collection: "Collections",
    reviews: "Reviews",
    synopsis: "The weather station’s old log hides a forecast for a clear sky that was never sent.",
    fieldText: "2025 · Animated film · 118 min",
    setText: "Added to the Islands and Stars playlist.",
    accordion: "Frequently asked questions",
    accordionTip: "Expand a heading. Enable multiple panels to compare answers.",
    multi: "Allow multiple panels",
    q1: "Does indexing move my files?",
    a1: "Indexing records each resource’s location and leaves the files where they are.",
    q2: "How can I keep an album together?",
    a2: "Index by folder, then check which folders the preview includes.",
    q3: "Online metadata (unavailable)",
  },
} as const;

export function useCopy() {
  return messages[useBakaUI().locale];
}

export function useLibraries() {
  const copy = useCopy();

  return [
    { value: "anime", label: copy.animation },
    { value: "art", label: copy.art },
    { value: "games", label: copy.offline, disabled: true },
    { value: "audio", label: copy.audio },
  ];
}

export function Specimen({
  title,
  tip,
  children,
}: {
  title: string;
  tip: string;
  children: ReactNode;
}) {
  return (
    <section className="bk-interaction">
      <h3>{title}</h3>
      <div className="bk-examples">{children}</div>
      <p>{tip}</p>
    </section>
  );
}
