import type * as Baka from "@/components/bakaui-next";

// Every new exported component must describe its implementation. The review
// header and implementation index both read this registry.
export type ComponentName = Exclude<keyof typeof Baka, "useBakaUI">;
type Strategy = "adapter" | "custom" | "compound";
type Implementation = {
  source: string;
  strategy: Strategy;
  uses: string;
  note: readonly [string, string];
};
const base = "base.tsx";

export const implementations = {
  NavigationIcon: {
    source: "workspace.tsx",
    strategy: "custom",
    uses: "SVG · img",
    note: [
      "导航、搜索和页头共用品牌图标。图标仅作装饰，紧凑模式由外层控件提供名称。",
      "Local decorative artwork for navigation, search and headers. Label the parent control in compact mode.",
    ],
  },
  PageHeader: {
    source: "workspace.tsx",
    strategy: "compound",
    uses: "NavigationIcon · header · h1",
    note: [
      "标题与操作区可自然换行。用于有一级标题的页面，现有复杂工具栏可以只复用布局样式。",
      "Wraps the title and actions independently. Use for a page with an h1. Existing complex toolbars can reuse just the layout styles.",
    ],
  },
  BakaUIProvider: {
    source: "provider.tsx",
    strategy: "adapter",
    uses: "HeroUIProvider · React Context",
    note: [
      "主题和密度绑定到当前根节点。应用内传入 inheritHeroUI 继承现有路由、语言与动画设置，独立示例自行挂载 HeroUI。",
      "Theme and density stay local. Use inheritHeroUI for the app's router, locale and motion settings. Standalone examples mount their own HeroUI provider.",
    ],
  },
  Button: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Button",
    note: [
      "保留按压、键盘和禁用行为。切角绘在背景层，避免裁掉焦点环。",
      "Delegates press, keyboard and disabled behavior. The painted corners leave the focus ring intact.",
    ],
  },
  Input: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Input",
    note: [
      "通过公开插槽控制标签、输入框、清空操作与错误提示。数字输入透传范围和步长，值仍为字符串。",
      "Public slots for labels, clear actions and validation. Number fields forward bounds and step, keeping string values while editing.",
    ],
  },
  SegmentedControl: {
    source: "SegmentedControl.tsx",
    strategy: "compound",
    uses: "Button · role=group",
    note: [
      "适用于少量互斥选项。每个按钮提供按下状态，选项值保留原来的类型。长标签可以换行。",
      "For a small set of mutually exclusive choices. Each button exposes its pressed state. Retain typed values and wrap long labels.",
    ],
  },
  Textarea: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Textarea",
    note: [
      "使用与单行输入相同的标签、描述与错误样式。多行高度由内容和行数限制共同决定。",
      "Shares field slots with Input. Content and row bounds determine height. Check focus and validation at the upper limit.",
    ],
  },
  Checkbox: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Checkbox",
    note: [
      "隐藏的输入框仍然可聚焦。检查半选和键盘提示。",
      "Retains the native focus target. Verify mixed state and keyboard focus.",
    ],
  },
  Switch: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Switch",
    note: [
      "保留开关的键盘操作。宿主样式曾把滑块从 14px 压到 10px，已在滑块插槽清除额外边距。",
      "Keeps keyboard behavior. The thumb slot clears extra host spacing that previously shrank it from 14px to 10px.",
    ],
  },
  RadioGroup: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI RadioGroup + Radio",
    note: [
      "保留方向键选择与互斥行为。检查禁用项和横向换行。",
      "Delegates arrow keys and selection. Check disabled items and wrapping.",
    ],
  },
  Progress: {
    source: base,
    strategy: "adapter",
    uses: "HeroUI Progress",
    note: [
      "保留可访问进度语义和数值计算，轨道和填充由组件控制。",
      "Uses the accessible progress semantics and percentage calculation with a custom track.",
    ],
  },
  Chip: {
    source: base,
    strategy: "custom",
    uses: "BakaUI · CSS",
    note: [
      "纯展示标签，无交互依赖。可选筛选项应用带按下状态的 Button。",
      "Display-only label. Use a pressed Button for selectable filters.",
    ],
  },
  Select: {
    source: "advanced/Select.tsx",
    strategy: "adapter",
    uses: "HeroUI Select + Listbox · Button",
    note: [
      "保留键盘选择，清空按钮可单独聚焦。移除触发器占宽的装饰线。当前用于短列表，未启用虚拟滚动。",
      "Keyboard selection and a tabbable clear action. The decorative line no longer takes up trigger space. Short lists only, without virtualization.",
    ],
  },
  Drawer: {
    source: "advanced/Drawer.tsx",
    strategy: "adapter",
    uses: "HeroUI Drawer · DrawerHeader · DrawerContent · DrawerBody · DrawerFooter",
    note: [
      "右侧抽屉沿用 HeroUI 焦点管理。选项列表在抽屉内挂载，按 Esc 先关闭列表。",
      "Right-hand drawer with HeroUI focus management. Nested lists mount inside the drawer so Escape dismisses the list first.",
    ],
  },
  Modal: {
    source: "advanced/Modal.tsx",
    strategy: "adapter",
    uses: "HeroUI Modal · Button",
    note: [
      "弹窗内的下拉菜单挂到对话框内部，避免被当成背景隐藏。提交时防重复，失败后保留输入。",
      "Nested menus stay inside the dialog so they remain accessible. The dialog blocks duplicate submissions and preserves input on failure.",
    ],
  },
  Tooltip: {
    source: "advanced/Floating.tsx",
    strategy: "adapter",
    uses: "HeroUI Tooltip",
    note: [
      "触发器需要转发属性和 ref。用键盘和鼠标分别检查提示。",
      "The trigger must forward its props and ref. Check both keyboard and pointer input.",
    ],
  },
  Popover: {
    source: "advanced/Floating.tsx",
    strategy: "adapter",
    uses: "HeroUI Popover + PopoverTrigger",
    note: [
      "复用定位和关闭行为，检查滚动容器、边缘避让和焦点。",
      "Delegates positioning and dismissal. Check scrolling, collision handling and focus.",
    ],
  },
  Tabs: {
    source: "advanced/Navigation.tsx",
    strategy: "adapter",
    uses: "HeroUI Tabs + Tab",
    note: [
      "键值在适配层编码，选中态由语义色绘制。检查包含路径的键值。",
      "Keys are encoded at the boundary. Check path-like keys and selected colors.",
    ],
  },
  Accordion: {
    source: "advanced/Navigation.tsx",
    strategy: "adapter",
    uses: "HeroUI Accordion + AccordionItem",
    note: [
      "使用公开的 itemClasses，保留键盘导航及多项展开。",
      "Uses the public itemClasses API and preserves keyboard and multi-expand behavior.",
    ],
  },
  ResourceCard: {
    source: "media/ResourceCard.tsx",
    strategy: "compound",
    uses: "Button + Progress · Lucide",
    note: [
      "独立布局。检查长标题、封面缺失和收藏操作。",
      "Custom layout. Check long titles, unavailable artwork and favorite actions.",
    ],
  },
  FilterPanel: {
    source: "media/FilterPanel.tsx",
    strategy: "compound",
    uses: "Input + Button · Lucide",
    note: [
      "按条件分组，检查长选项、密度和清空后的状态。",
      "Controlled filter groups. Check long options, density and reset behavior.",
    ],
  },
  PathMark: {
    source: "media/PathMark.tsx",
    strategy: "compound",
    uses: "Chip · Lucide",
    note: [
      "状态图标与文字共同表达同步结果，检查缩放和长标签。",
      "Status icons and text communicate sync state. Check zoom and long labels.",
    ],
  },
} satisfies Record<ComponentName, Implementation>;
export const names = Object.keys(implementations) as ComponentName[];
export const kinds = {
  adapter: ["HeroUI 适配", "HeroUI adapter"],
  custom: ["自主实现", "Custom"],
  compound: ["业务组合", "Composition"],
} as const;
