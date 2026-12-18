import type { Meta, StoryObj } from "@storybook/react-vite";

import { useLayoutEffect, useRef, useState } from "react";

import { BakaUIProvider, Button, Chip, Input, useBakaUI } from "@/components/bakaui-next";
import "./reference.css";

const colors = [
  ["lime", "品牌绿", "Brand lime"],
  ["glow", "品牌紫", "Brand violet"],
  ["bg", "页面", "Canvas"],
  ["surface", "表面", "Surface"],
  ["raised", "次级表面", "Raised surface"],
  ["ink", "主文字", "Heading"],
  ["text", "正文", "Body"],
  ["muted", "辅助文字", "Secondary"],
  ["line", "分隔线", "Divider"],
  ["accent", "交互文字", "Action text"],
  ["violet", "次要强调", "Highlight"],
  ["focus", "焦点环", "Focus ring"],
  ["action", "主操作背景", "Primary fill"],
  ["action-ink", "主操作文字", "On primary"],
  ["selected", "选中背景", "Selection"],
  ["tint", "紫色衬底", "Tint"],
  ["success", "成功", "Success"],
  ["warning", "提醒", "Warning"],
  ["danger", "危险", "Danger"],
  ["field-border", "表单边界", "Control edge"],
] as const;

function TokenValue({ name }: { name: string }) {
  const { theme, density } = useBakaUI();
  const ref = useRef<HTMLElement>(null);
  const [value, update] = useState("");

  useLayoutEffect(() => {
    if (ref.current)
      update(
        getComputedStyle(ref.current)
          .getPropertyValue("--bk-" + name)
          .trim(),
      );
  }, [theme, density, name]);

  return <code ref={ref}>{value.startsWith("#") ? value.toUpperCase() : value}</code>;
}

function Swatch({ entry: [key, cn, en] }: { entry: (typeof colors)[number] }) {
  const { locale } = useBakaUI();

  return (
    <div className="bk-swatch">
      <div style={{ background: "var(--bk-" + key + ")" }} />
      <strong>{locale === "cn" ? cn : en}</strong>
      <code>--bk-{key}</code>
      <TokenValue name={key} />
    </div>
  );
}
function Tokens() {
  const { locale, density } = useBakaUI(),
    en = locale === "en";

  return (
    <div className="bk-stack">
      <div>
        <h1 className="bk-heading">{en ? "Colors by role" : "色彩与语义"}</h1>
        <p className="bk-lead">
          {en
            ? "Switch themes in the toolbar. The swatches read their computed values from the active BakaUI root."
            : "在工具栏切换深浅色，色卡会读取当前 BakaUI 作用域内的实际值。"}
        </p>
      </div>
      <div className="bk-pairs">
        {(["dark", "light"] as const).map((theme) => (
          <BakaUIProvider key={theme} density={density} locale={locale} theme={theme}>
            <div className="bk-row">
              <Button intent="primary">{en ? "Save changes" : "保存更改"}</Button>
              <Button>{en ? "Cancel" : "取消"}</Button>
              <Chip tone="accent">{en ? "Selected" : "已选中"}</Chip>
              <Chip tone="danger">{en ? "Failed" : "失败"}</Chip>
            </div>
          </BakaUIProvider>
        ))}
      </div>
      <p className="bk-note">
        {en
          ? "Lime is reserved for primary surfaces. Interactive text switches to deep violet on light backgrounds. Status needs an icon or label."
          : "主操作用荧光绿底和深色文字。交互文字在浅色模式改用深紫，状态同时提供图标或文字。"}
      </p>
      <div className="bk-swatches">
        {colors.map((row) => (
          <Swatch key={row[0]} entry={row} />
        ))}
      </div>
    </div>
  );
}
function Scale() {
  const { theme, locale } = useBakaUI(),
    en = locale === "en";

  return (
    <div className="bk-stack">
      <h1 className="bk-heading">{en ? "Dimensions, type and density" : "尺寸、排版与密度"}</h1>
      <section className="bk-panel">
        <h2 className="bk-section-head">
          {en ? "Live density comparison" : "同一组控件，三种密度"}
        </h2>
        <div className="bk-stack">
          {(["compact", "standard", "comfortable"] as const).map((density) => (
            <BakaUIProvider key={density} density={density} locale={locale} theme={theme}>
              <div className="bk-scale-row">
                <code>{density}</code>
                <Input
                  aria-label={density}
                  defaultValue={en ? "Blue Whale Station" : "蓝鲸气象站"}
                />
                <Button intent="primary">{en ? "Search" : "搜索"}</Button>
                <TokenValue name="height" />
              </div>
            </BakaUIProvider>
          ))}
        </div>
      </section>
      <div className="bk-grid2">
        <section className="bk-panel">
          <h2 className="bk-section-head">{en ? "Type scale" : "字号层级"}</h2>
          <div className="bk-stack">
            {["heading", "title", "body", "caption"].map((v, i) => (
              <div key={v}>
                <div style={{ fontSize: "var(--bk-" + v + ")", fontWeight: i < 2 ? 680 : 450 }}>
                  {en ? "My collection" : "我的收藏"} · Bakabase
                </div>
                <code>--bk-{v} / </code>
                <TokenValue name={v} />
              </div>
            ))}
          </div>
        </section>
        <section className="bk-panel">
          <h2 className="bk-section-head">{en ? "Space and corners" : "间距与圆角"}</h2>
          <div className="bk-stack">
            {[1, 2, 3, 4, 5, 6, 8].map((i) => (
              <div key={i} className="bk-row">
                <code>--bk-step-{i}</code>
                <div
                  style={{
                    height: 12,
                    width: "var(--bk-step-" + i + ")",
                    background: "var(--bk-violet)",
                  }}
                />
                <TokenValue name={"step-" + i} />
              </div>
            ))}
            <div className="bk-row">
              {["-sm", "", "-lg"].map((v) => (
                <span
                  key={v}
                  className="bk-shape"
                  style={{ borderRadius: "var(--bk-radius" + v + ")" }}
                >
                  <TokenValue name={"radius" + v} />
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
function Identity() {
  const { locale, theme } = useBakaUI(),
    en = locale === "en";

  return (
    <div className="bk-stack">
      <h1 className="bk-heading">{en ? "Brand and navigation" : "品牌与图标"}</h1>
      <div className="bk-pairs">
        {(["dark", "light"] as const).map((t) => (
          <BakaUIProvider key={t} locale={locale} theme={t}>
            <div className="bk-id-preview">
              <img
                alt="Bakabase"
                src={"./brand/wordmark" + (t === "light" ? "-light" : "") + ".svg"}
                width="286"
              />
              <div className="bk-row">
                {[16, 24, 32, 48].map((n) => (
                  <img key={n} alt={"B " + n} src="./brand/stack.svg" width={n} />
                ))}
              </div>
            </div>
          </BakaUIProvider>
        ))}
      </div>
      <p className="bk-lead">
        {en
          ? "Use the full mark at 27px in a wide sidebar and B at 32px when collapsed. Pixel icons identify destinations. Use line icons for frequent actions."
          : "侧栏展开时字标高 27px，收起时使用 32px 的简标。像素图标区分导航目的地，高频操作使用线性图标。"}
      </p>
      <div className="bk-grid2">
        <section className="bk-panel">
          <h2 className="bk-section-head">{en ? "Navigation icons" : "导航图标"}</h2>
          <div className="bk-icon-list">
            {["resource", "media", "data", "world", "devices", "tools", "ai", "settings"].map(
              (name) => (
                <div key={name}>
                  <img alt="" height="32" src={"./brand/pixel/" + name + ".svg"} width="32" />
                  <code>{name}</code>
                </div>
              ),
            )}
          </div>
        </section>
        <section className="bk-panel">
          <h2 className="bk-section-head">{en ? "Decorative illustration" : "装饰插画"}</h2>
          <img alt="" src={"./art/" + (theme === "dark" ? "night" : "day") + ".png"} />
          <p className="bk-note">
            {en
              ? "Keep artwork away from high-density work areas. Honor reduced motion."
              : "插画放在留白和空状态，避开高密度的操作区。动效遵循系统的减少动态效果设置。"}
          </p>
        </section>
      </div>
    </div>
  );
}
const meta = { title: "02 Foundations/Tokens" } satisfies Meta;

export default meta;
export const Palette: StoryObj = { name: "语义色板", render: () => <Tokens /> };
export const Density: StoryObj = { name: "字号与密度", render: () => <Scale /> };
export const Brand: StoryObj = { name: "品牌与导航", render: () => <Identity /> };
