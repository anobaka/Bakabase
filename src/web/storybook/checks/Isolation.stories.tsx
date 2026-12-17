import type { Meta, StoryObj } from "@storybook/react-vite";

import { useLayoutEffect, useRef, useState } from "react";

import {
  BakaUIProvider,
  Button,
  Checkbox,
  Input,
  Modal,
  Popover,
  Progress,
  RadioGroup,
  Select,
  Switch,
  Tooltip,
  useBakaUI,
  Chip,
} from "@/components/bakaui-next";
import hostCSS from "@/styles/globals.css?inline";
// Vite can skip the late @imports in globals.css. Include the three legacy
// variable sheets explicitly so both old and new tokens are present in this test.
import legacyCSS from "@/components/bakaui/index.css?inline";
import legacyLight from "@/components/bakaui/index.light.css?inline";
import legacyDark from "@/components/bakaui/index.dark.css?inline";
import "./isolation.css";

const fields = [
  "width",
  "height",
  "padding",
  "line-height",
  "font-size",
  "font-weight",
  "display",
  "border-radius",
  "border-width",
  "background-color",
  "color",
  "opacity",
  "outline-style",
  "box-shadow",
] as const;
const slots = [
  "btn",
  "control",
  "value",
  "label",
  "check-box",
  "switch-track",
  "knob",
  "radio-ring",
  "select-trigger",
  "select-value",
  "progress-track",
  "progress-fill",
  "chip",
];

function capture(node: HTMLElement) {
  const result = new Map<string, string>();

  for (const slot of slots) {
    const el = node.querySelector(".bk-" + slot);

    if (!el) throw new Error("Missing test subject: " + slot);
    const styles = getComputedStyle(el);

    for (const prop of fields) result.set(slot + " / " + prop, styles.getPropertyValue(prop));
  }

  return result;
}

// The application CSS is compiled as text. It lives only in the canvas while
// this story is opted in, and the previous document classes are restored.
function Isolation() {
  const { theme, locale, density } = useBakaUI(),
    en = locale === "en";
  const [active, setActive] = useState(false);
  const [diff, setDiff] = useState<string[] | null>(null);
  const [open, setOpen] = useState(false);
  const [choice, change] = useState("a");
  const probe = useRef<HTMLDivElement>(null);
  const labels = en
    ? {
        title: "Host CSS comparison",
        copy: "Enable the actual app stylesheet in this canvas. Measurements cover a sample of public slots. Open the dialog to check focus and nested overlays.",
        toggle: "Load app CSS",
        result: "No differences in sampled styles",
        idle: "Compare by enabling host styles",
        dialog: "Test overlays",
        library: "Library",
        search: "Search",
        clear: "Clear",
        movies: "Animated films",
        music: "Audio",
        mode: "Mode",
        recent: "Recent",
        name: "Title",
        nested: "Include subfolders",
        synced: "Synced",
        other: "Opposite theme",
        close: "Close",
        tip: "Keyboard focus",
        read: "Progress",
        test: "Test in the dialog",
        changed: "Style differences",
        sample: "slots",
        styles: "properties",
      }
    : {
        title: "宿主样式对照",
        copy: "在当前画布加载应用真实的全局样式，比较常用插槽的计算样式。打开弹窗可继续验证焦点和嵌套下拉菜单。",
        toggle: "加载应用 CSS",
        result: "采样样式一致",
        idle: "打开开关后显示对比结果",
        dialog: "测试浮层",
        library: "媒体库",
        search: "搜索",
        clear: "清空",
        movies: "动画电影",
        music: "音声",
        mode: "排序方式",
        recent: "最近添加",
        name: "作品标题",
        nested: "包含子目录",
        synced: "已同步",
        other: "对照主题",
        close: "关闭",
        tip: "键盘焦点",
        read: "播放进度",
        test: "在弹窗中测试",
        changed: "样式差异",
        sample: "个插槽",
        styles: "项属性",
      };
  const options = [
    { value: "a", label: labels.movies },
    { value: "b", label: labels.music },
  ];

  useLayoutEffect(() => {
    const box = probe.current;

    if (!active || !box) {
      setDiff(null);

      return;
    }
    const before = capture(box);
    const classes = [theme, "iw-theme-" + theme].filter(
      (c) => !document.documentElement.classList.contains(c),
    );
    const style = document.createElement("style");

    style.dataset.bkHostTest = "true";
    style.textContent = [hostCSS, legacyCSS, legacyLight, legacyDark].join("\n");
    document.documentElement.classList.add(...classes);
    document.head.append(style);
    const after = capture(box);

    setDiff(
      Array.from(before)
        .filter(([k, v]) => v !== after.get(k))
        .map(([k, v]) => k + " · " + v + " → " + after.get(k)),
    );

    return () => {
      style.remove();
      document.documentElement.classList.remove(...classes);
    };
  }, [active, theme, density, locale, choice]);

  return (
    <div className="bk-stack bk-lab-isolation">
      <div>
        <h1 className="bk-heading">{labels.title}</h1>
        <p className="bk-lead">{labels.copy}</p>
      </div>
      <div className="bk-panel bk-stack">
        <div className="bk-row">
          <Switch isSelected={active} onValueChange={setActive}>
            {labels.toggle}
          </Switch>
          <Chip tone={!diff ? "neutral" : diff.length ? "warning" : "success"}>
            <span data-differences={diff?.length} role="status">
              {!diff
                ? labels.idle
                : diff.length
                  ? labels.changed + " · " + diff.length
                  : labels.result}
            </span>
          </Chip>
          <code>
            {slots.length} {labels.sample} × {fields.length} {labels.styles}
          </code>
        </div>
        {diff?.length ? (
          <ul>
            {diff.map((d) => (
              <li key={d}>
                <code>{d}</code>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div ref={probe} className="bk-grid2 bk-measure">
        <div className="bk-panel bk-stack">
          <Input label={labels.name} placeholder={labels.search} />
          <Select label={labels.library} options={options} value={choice} onValueChange={change} />
          <div className="bk-row">
            <Checkbox defaultSelected>{labels.nested}</Checkbox>
            <Switch defaultSelected>{labels.synced}</Switch>
          </div>
          <RadioGroup
            label={labels.mode}
            options={[
              { value: "a", label: labels.recent },
              { value: "b", label: labels.name },
            ]}
            orientation="horizontal"
            value={choice}
            onValueChange={change}
          />
          <div className="bk-row">
            <Button intent="primary" onPress={() => setOpen(true)}>
              {labels.dialog}
            </Button>
            <Popover label={labels.mode} trigger={<Button>{labels.mode}</Button>}>
              <p>{labels.recent}</p>
            </Popover>
            <Tooltip content={labels.tip}>
              <Button intent="ghost">{labels.tip}</Button>
            </Tooltip>
          </div>
          <Progress aria-label={labels.read} value={63} />
          <Chip tone="success">{labels.synced}</Chip>
        </div>
        <BakaUIProvider
          density={density}
          locale={locale}
          theme={theme === "dark" ? "light" : "dark"}
        >
          <div className="bk-panel bk-stack">
            <h2 className="bk-section-head">{labels.other}</h2>
            <Input label={labels.name} placeholder={labels.search} />
            <Select
              label={labels.library}
              options={options}
              value={choice}
              onValueChange={change}
            />
            <Button intent="primary" onPress={() => change(choice === "a" ? "b" : "a")}>
              {labels.library} · {options[choice === "a" ? 0 : 1].label}
            </Button>
          </div>
        </BakaUIProvider>
      </div>
      <Modal
        cancelLabel={labels.close}
        isOpen={open}
        title={labels.test}
        onClose={() => setOpen(false)}
      >
        <Select label={labels.library} options={options} value={choice} onValueChange={change} />
      </Modal>
    </div>
  );
}
const meta = {
  title: "06 QA/Isolation",
  component: Isolation,
  parameters: { implementation: ["BakaUIProvider", "Button", "Select", "Modal"] },
} satisfies Meta<typeof Isolation>;

export default meta;
export const Compare: StoryObj<typeof meta> = { name: "宿主样式对照" };
