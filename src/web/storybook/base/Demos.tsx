import type { ReactNode } from "react";
import type { ButtonProps, ChipProps } from "@/components/bakaui-next";

import { useState } from "react";
import { LuHeart, LuSearch, LuPlus, LuCheck, LuX, LuAlertTriangle } from "react-icons/lu";

import {
  BakaUIProvider,
  useBakaUI,
  Button,
  Input,
  Chip,
  Progress,
  RadioGroup,
  Checkbox,
  Switch,
} from "@/components/bakaui-next";

const copy = {
  cn: {
    add: "添加资源",
    save: "保存",
    cancel: "取消",
    delete: "删除",
    skip: "稍后",
    collect: "收藏",
    remove: "取消收藏",
    done: "已收藏",
    loading: "保存中",
    disabled: "不可用",
    status: "状态",
    intents: "操作层级",
    size: "控件尺寸",
    name: "媒体库名称",
    hint: "输入名称",
    title: "动画电影",
    search: "搜索资源",
    placeholder: "标题、作者或标签",
    desc: "名称在侧栏和筛选面板中显示。",
    missing: "请输入媒体库名称。",
    selected: "切换选择",
    recent: "最近添加",
    year: "发行年份",
    rating: "评分",
    sort: "排序方式",
    follow: "跟随系统",
    nested: "包含子目录",
    all: "全选",
    mixed: "部分选中",
    loadingTitle: "播放进度",
    light: "浅色",
    dark: "深色",
    state: "可操作、等待中、禁用",
    hintBtn: "用 Tab 键检查焦点框。点击心形图标可以切换收藏状态。",
    chip: "状态与分类",
    progress: "播放进度",
    reading: "正在读取",
    retry: "重试",
    labels: ["未分类", "已选中", "测试版", "已同步", "待同步", "同步失败"],
  },
  en: {
    add: "Add resource",
    save: "Save",
    cancel: "Cancel",
    delete: "Delete",
    skip: "Later",
    collect: "Favorite",
    remove: "Remove from favorites",
    done: "Saved",
    loading: "Saving",
    disabled: "Unavailable",
    status: "State",
    intents: "Action hierarchy",
    size: "Control size",
    name: "Library name",
    hint: "Enter a name",
    title: "Animated films",
    search: "Search",
    placeholder: "Title, creator or tag",
    desc: "Appears in navigation and filters.",
    missing: "Enter a library name.",
    selected: "Toggle selection",
    recent: "Recently added",
    year: "Release year",
    rating: "Rating",
    sort: "Sort by",
    follow: "Follow system",
    nested: "Include subfolders",
    all: "All",
    mixed: "Mixed",
    loadingTitle: "Playback progress",
    light: "Light",
    dark: "Dark",
    state: "Ready, pending and disabled",
    hintBtn:
      "Tab through the controls to check the focus ring. Press the heart to toggle a favorite.",
    chip: "Categories and states",
    progress: "Playback progress",
    reading: "Reading",
    retry: "Retry",
    labels: ["Unassigned", "Selected", "Beta", "Synced", "Pending", "Sync failed"],
  },
};

function useWords() {
  return copy[useBakaUI().locale];
}
function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="bk-panel">
      <h2 className="bk-section-head">{label}</h2>
      {children}
    </section>
  );
}
export function Buttons({
  intent = "primary",
  size = "md",
  isDisabled = false,
  isLoading = false,
}: Pick<ButtonProps, "intent" | "size" | "isDisabled" | "isLoading">) {
  const t = useWords();
  const [saved, save] = useState(false);

  return (
    <div className="bk-stack bk-example">
      <Section label={t.intents}>
        <div className="bk-row">
          <Button
            intent={intent}
            isDisabled={isDisabled}
            isLoading={isLoading}
            size={size}
            onPress={() => save(true)}
          >
            {saved ? <LuCheck /> : <LuPlus />}
            {saved ? t.done : t.add}
          </Button>
          <Button onPress={() => save(false)}>{t.cancel}</Button>
          <Button intent="ghost">{t.skip}</Button>
          <Button intent="danger" onPress={() => save(false)}>
            {t.delete}
          </Button>
          <Button
            iconOnly
            aria-label={saved ? t.remove : t.collect}
            aria-pressed={saved}
            onPress={() => save(!saved)}
          >
            <LuHeart fill={saved ? "currentColor" : "none"} />
          </Button>
        </div>
      </Section>
      <Section label={t.size}>
        <div className="bk-row">
          {(["sm", "md", "lg"] as const).map((s) => (
            <Button key={s} size={s}>
              {t.search} · {s}
            </Button>
          ))}
        </div>
      </Section>
      <Section label={t.state}>
        <div className="bk-row">
          <Button intent="primary">{t.save}</Button>
          <Button isLoading>{t.loading}</Button>
          <Button isDisabled>{t.disabled}</Button>
        </div>
      </Section>
      <p className="bk-note">{t.hintBtn}</p>
    </div>
  );
}
export function Inputs() {
  const t = useWords();
  const [name, edit] = useState("");

  return (
    <section className="bk-panel bk-stack bk-example">
      <div className="bk-grid2">
        <Input
          isClearable
          label={t.search}
          placeholder={t.placeholder}
          startContent={<LuSearch />}
        />
        <Input isDisabled label={t.name} value={t.title} />
      </div>
      <div className="bk-grid2">
        <Input defaultValue={t.title} description={t.desc} label={t.name} />
        <Input
          isRequired
          errorMessage={!name.trim() ? t.missing : undefined}
          label={t.name}
          placeholder={t.hint}
          value={name}
          onValueChange={edit}
        />
      </div>
    </section>
  );
}
export function Toggles({ kind }: { kind: "Checkbox" | "Switch" }) {
  const t = useWords();
  const Control = kind === "Switch" ? Switch : Checkbox;
  const [active, set] = useState(true);

  return (
    <Section label={t.selected}>
      <div className="bk-stack">
        <div className="bk-row">
          <Control isSelected={active} onValueChange={set}>
            {t.nested}
          </Control>
          <Control>{t.follow}</Control>
          {kind === "Checkbox" && (
            <Checkbox isDisabled isIndeterminate>
              {t.mixed}
            </Checkbox>
          )}
          <Control defaultSelected isDisabled>
            {t.disabled}
          </Control>
        </div>
        <Chip tone={active ? "accent" : "neutral"}>
          {t.nested} · {active ? "ON" : "OFF"}
        </Chip>
      </div>
    </Section>
  );
}
export function Radios() {
  const t = useWords();
  const [value, change] = useState("0");

  return (
    <div className="bk-panel bk-stack bk-example">
      {(["horizontal", "vertical"] as const).map((orientation) => (
        <RadioGroup
          key={orientation}
          label={t.sort}
          options={[t.recent, t.year, t.rating, t.disabled].map((label, i) => ({
            label,
            value: String(i),
            disabled: i === 3,
          }))}
          orientation={orientation}
          value={value}
          onValueChange={change}
        />
      ))}
    </div>
  );
}
const tones: ChipProps["tone"][] = ["neutral", "accent", "violet", "success", "warning", "danger"];

export function Chips() {
  const t = useWords();

  return (
    <Section label={t.chip}>
      <div className="bk-row">
        {tones.map((tone, i) => (
          <Chip key={tone} tone={tone}>
            {i === 3 ? <LuCheck /> : i === 4 ? <LuAlertTriangle /> : i === 5 ? <LuX /> : null}
            {t.labels[i]}
          </Chip>
        ))}
      </div>
    </Section>
  );
}
export function Meter({ value = 42 }: { value?: number }) {
  const t = useWords();

  return (
    <div className="bk-stack bk-example">
      <Section label={t.progress}>
        <div className="bk-stack">
          {[0, value, 100].map((v, i) => (
            <div key={i} className="bk-stack">
              <span>{v}%</span>
              <Progress aria-label={t.progress} value={v} />
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
export function Pair() {
  const t = useWords(),
    { locale, density } = useBakaUI();

  return (
    <div className="bk-pairs">
      {(["dark", "light"] as const).map((theme) => (
        <BakaUIProvider key={theme} density={density} locale={locale} theme={theme}>
          <p>{t[theme]}</p>
          <div className="bk-stack">
            <Input label={t.search} placeholder={t.placeholder} startContent={<LuSearch />} />
            <Checkbox defaultSelected>{t.nested}</Checkbox>
            <div className="bk-row">
              <Button intent="primary">{t.save}</Button>
              <Button>{t.cancel}</Button>
            </div>
          </div>
        </BakaUIProvider>
      ))}
    </div>
  );
}
