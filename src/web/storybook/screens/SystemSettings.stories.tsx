import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";
import { LuCheck, LuDatabase, LuMonitor } from "react-icons/lu";

import { artwork } from "../media/catalog";

import {
  Button,
  Chip,
  Input,
  Modal,
  RadioGroup,
  Select,
  Switch,
  useBakaUI,
} from "@/components/bakaui-next";
import "./preferences.css";

const meta = {
  title: "05 Screens/系统设置",
  parameters: {
    screen: true,
    implementation: ["Input", "Button", "Switch", "RadioGroup", "Select", "Modal", "Chip"],
  },
} satisfies Meta;

export default meta;

const copy = {
  cn: {
    title: "系统设置",
    hint: "这是一份本地配置示例，所有修改仅在本次预览中生效。",
    sample: "本地示例",
    desktop: "桌面行为",
    usage: "显示资源占用",
    usageHint: "在侧栏底部显示 CPU、内存和磁盘占用。",
    startup: "启动页",
    pages: ["默认页面", "资源列表"],
    close: "关闭窗口时",
    modes: ["询问我", "退出应用", "最小化"],
    backup: "版本备份",
    automatic: "升级前自动备份",
    help: "更新前备份应用数据，方便恢复到上一个版本。",
    limit: "保留的备份版本数",
    invalid: "请输入 1 到 2147483647 之间的整数。",
    confirm: "关闭自动备份？",
    warning: "关闭后，升级前需要手动备份应用数据。已有备份会保留。",
    disable: "确认关闭",
    save: "保存设置",
    cancel: "取消更改",
    dirty: "有未保存的更改",
    done: "设置已保存到预览",
    undo: "已取消更改",
    docs: "当前外观",
    dark: "深色",
    light: "浅色",
    density: { compact: "紧凑", standard: "标准", comfortable: "宽松" },
  },
  en: {
    title: "System settings",
    hint: "These sample settings apply only to this preview.",
    sample: "Local sample",
    desktop: "Desktop",
    usage: "Show resource usage",
    usageHint: "Show CPU, memory and disk usage at the bottom of the sidebar.",
    startup: "Startup page",
    pages: ["Default page", "Resources"],
    close: "When closing the window",
    modes: ["Ask me", "Quit", "Minimize"],
    backup: "Version backups",
    automatic: "Back up before updates",
    help: "Save app data before updating so you can recover the previous version.",
    limit: "Backup versions to keep",
    invalid: "Enter an integer from 1 to 2147483647.",
    confirm: "Turn off automatic backups?",
    warning:
      "You will need to back up your data manually before updating. Existing backups are kept.",
    disable: "Turn off",
    save: "Save settings",
    cancel: "Cancel changes",
    dirty: "Unsaved changes",
    done: "Settings saved in this preview",
    undo: "Changes canceled",
    docs: "Appearance",
    dark: "Dark",
    light: "Light",
    density: { compact: "Compact", standard: "Standard", comfortable: "Comfortable" },
  },
};
const initial = { usage: true, automatic: true, limit: "3", startup: "resource", close: "prompt" };

function Settings() {
  const { locale, density, theme } = useBakaUI();
  const t = copy[locale];
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [status, setStatus] = useState<"done" | "undo" | null>(null);
  const [confirm, setConfirm] = useState(false);
  const dirty = Object.keys(saved).some(
    (key) => draft[key as keyof typeof draft] !== saved[key as keyof typeof draft],
  );
  const invalid =
    draft.automatic && (!/^[1-9]\d*$/.test(draft.limit) || Number(draft.limit) > 2147483647);
  const patch = (next: Partial<typeof initial>) => {
    setDraft((prev) => ({ ...prev, ...next }));
    setStatus(null);
  };

  return (
    <div className="bk-prefs">
      <div className="bk-prefs-heading">
        <div>
          <h1>{t.title}</h1>
          <p>{t.hint}</p>
        </div>
        <Chip tone="violet">{t.sample}</Chip>
      </div>
      <div className="bk-prefs-grid">
        <div className="bk-prefs-main">
          <section className="bk-prefs-section">
            <h2>
              <LuMonitor />
              {t.desktop}
            </h2>
            <div className="bk-prefs-form">
              <div className="bk-prefs-row">
                <div>
                  <strong>{t.usage}</strong>
                  <p>{t.usageHint}</p>
                </div>
                <Switch
                  aria-label={t.usage}
                  isSelected={draft.usage}
                  onValueChange={(usage) => patch({ usage })}
                />
              </div>
              <RadioGroup
                label={t.startup}
                options={["default", "resource"].map((value, i) => ({ value, label: t.pages[i] }))}
                orientation="horizontal"
                value={draft.startup}
                onValueChange={(startup) => patch({ startup })}
              />
              <Select
                label={t.close}
                options={["prompt", "quit", "minimize"].map((value, i) => ({
                  value,
                  label: t.modes[i],
                }))}
                value={draft.close}
                onValueChange={(close) => patch({ close })}
              />
            </div>
          </section>
          <section className="bk-prefs-section">
            <h2>
              <LuDatabase />
              {t.backup}
            </h2>
            <div className="bk-prefs-form">
              <div className="bk-prefs-row">
                <div>
                  <strong>{t.automatic}</strong>
                  <p>{t.help}</p>
                </div>
                <Switch
                  aria-label={t.automatic}
                  isSelected={draft.automatic}
                  onValueChange={(on) => (on ? patch({ automatic: true }) : setConfirm(true))}
                />
              </div>
              <Input
                errorMessage={invalid ? t.invalid : undefined}
                isDisabled={!draft.automatic}
                label={t.limit}
                value={draft.limit}
                onValueChange={(limit) => patch({ limit })}
              />
            </div>
          </section>
          <div className="bk-prefs-footer">
            <span role="status">
              {dirty ? (
                t.dirty
              ) : status ? (
                <>
                  {status === "done" && <LuCheck />} {t[status]}
                </>
              ) : null}
            </span>
            <Button
              intent="ghost"
              isDisabled={!dirty}
              onPress={() => {
                setDraft(saved);
                setStatus("undo");
              }}
            >
              {t.cancel}
            </Button>
            <Button
              intent="primary"
              isDisabled={!dirty || invalid}
              onPress={() => {
                setSaved(draft);
                setStatus("done");
              }}
            >
              {t.save}
            </Button>
          </div>
        </div>
        <aside className="bk-prefs-preview">
          <div
            className="bk-prefs-picture"
            style={{
              backgroundImage: `url("${artwork(theme === "dark" ? "night.png" : "day.png")}")`,
            }}
          />
          <div>
            <h2>{t.docs}</h2>
            <Chip tone="violet">{t[theme]}</Chip> <Chip tone="accent">{t.density[density]}</Chip>
          </div>
        </aside>
      </div>
      <Modal
        confirmIntent="danger"
        confirmLabel={t.disable}
        isOpen={confirm}
        title={t.confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => patch({ automatic: false, limit: saved.limit })}
      >
        <p>{t.warning}</p>
      </Modal>
    </div>
  );
}
export const Review: StoryObj<typeof meta> = { name: "系统设置", render: () => <Settings /> };
