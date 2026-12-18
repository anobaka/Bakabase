import type { Meta, StoryObj } from "@storybook/react-vite";

import { useState } from "react";
import { LuPencil, LuPlus, LuTag, LuX } from "react-icons/lu";

import { Button, Chip, Input, Modal, Select, useBakaUI } from "@/components/bakaui-next";
import "./preferences.css";

const meta = {
  title: "05 Screens/属性编辑",
  parameters: { screen: true, implementation: ["Button", "Chip", "Input", "Modal", "Select"] },
} satisfies Meta;

export default meta;

const copy = {
  cn: {
    title: "自定义属性",
    intro: "编辑属性定义，并用预览值测试单选或多选。仅保存在当前示例中。",
    sample: "本地示例",
    name: "属性名称",
    type: "属性类型",
    values: "选项",
    edit: "编辑属性",
    save: "保存属性",
    newOption: "新选项",
    add: "添加",
    remove: "移除",
    single: "单选",
    multi: "多选",
    preview: "预览值",
    placeholder: "输入新选项",
    saved: "已保存属性",
    required: "请输入属性名称。",
    conflict: "这个属性名称已被使用。",
    duplicate: "选项不能重复。",
    missing: "至少需要一个选项。",
    unfinished: "请先添加新选项，或清空输入框。",
    failed: "保存失败，已保留修改。请重试。",
    simulate: "模拟下次保存失败",
    demo: "可在下拉菜单中按 Esc 返回编辑，再按一次取消修改。",
    samples: [
      ["题材风格", "奇幻", "治愈", "科幻", "冒险"],
      ["观影状态", "待看", "观看中", "已看"],
      ["字幕语言", "简体中文", "繁体中文", "英文", "日文"],
      ["画质规格", "720p", "1080p", "4K HDR"],
    ],
  },
  en: {
    title: "Custom fields",
    intro:
      "Edit field definitions and try one or several sample values. Changes apply only to this preview.",
    sample: "Local sample",
    name: "Field name",
    type: "Field type",
    values: "Options",
    edit: "Edit field",
    save: "Save field",
    newOption: "New option",
    add: "Add",
    remove: "Remove",
    single: "Single choice",
    multi: "Multiple choice",
    preview: "Test values",
    placeholder: "Enter an option",
    saved: "Field saved",
    required: "Enter a field name.",
    conflict: "Another field already uses this name.",
    duplicate: "Options must be unique.",
    missing: "Add at least one option.",
    unfinished: "Add the pending option or clear its text first.",
    failed: "Save failed. Your changes are intact. Try again.",
    simulate: "Simulate next save failure",
    demo: "Press Esc to close the list and continue editing. Press it again to cancel.",
    samples: [
      ["Genre", "Fantasy", "Healing", "Sci-fi", "Adventure"],
      ["Viewing status", "Unwatched", "In progress", "Watched"],
      ["Subtitles", "Simplified Chinese", "Traditional Chinese", "English", "Japanese"],
      ["Quality", "720p", "1080p", "4K HDR"],
    ],
  },
};

type Field = { name: string; multiple: boolean; options: string[] };
const key = (name: string) => name.trim().toLowerCase();

function Editor({ openAtStart = false }: { openAtStart?: boolean }) {
  const { locale } = useBakaUI();
  const t = copy[locale];
  const [fields, setFields] = useState<Field[]>(() =>
    t.samples.map(([name, ...options], i) => ({ name, multiple: i % 2 === 0, options })),
  );
  const [index, select] = useState<number | null>(openAtStart ? 0 : null);
  const [draft, setDraft] = useState(fields[0]);
  const [newItem, setNew] = useState("");
  const [selection, setSelection] = useState<string[]>([]);
  const [tried, setTried] = useState(false);
  const [saved, setSaved] = useState("");
  const [fail, setFail] = useState(false);
  const nameError = !key(draft.name)
    ? t.required
    : fields.some((f, n) => index !== n && key(f.name) === key(draft.name))
      ? t.conflict
      : undefined;
  const next = newItem.trim();
  const duplicate = draft.options.some((o) => key(o) === key(next));
  const options = draft.options.map((value) => ({ value, label: value }));

  const start = (i: number) => {
    select(i);
    setDraft(fields[i]);
    setNew("");
    setTried(false);
    setSaved("");
    setFail(false);
    setSelection(fields[i].options.slice(0, 1));
  };
  const add = () => {
    if (!next || duplicate) return;
    setDraft({ ...draft, options: [...draft.options, next] });
    setNew("");
  };
  const remove = (option: string) => {
    setDraft({ ...draft, options: draft.options.filter((o) => o !== option) });
    setSelection(selection.filter((o) => o !== option));
  };
  const save = async () => {
    setTried(true);
    if (nameError || !draft.options.length || next) return false;
    if (fail) {
      setFail(false);
      throw new Error("Simulated failure");
    }
    const name = draft.name.trim();

    setFields(fields.map((field, n) => (n === index ? { ...draft, name } : field)));
    setSaved(name);

    return true;
  };

  return (
    <section className="bk-prefs">
      <div className="bk-prefs-heading">
        <div>
          <h1>{t.title}</h1>
          <p>{t.intro}</p>
        </div>
        <Chip tone="violet">{t.sample}</Chip>
      </div>
      <div className="bk-prefs-section">
        {fields.map((f, i) => (
          <div key={i} className="bk-prefs-property">
            <strong>
              <LuTag />
              {f.name}
            </strong>
            <span>{f.multiple ? t.multi : t.single}</span>
            <div>
              {f.options.map((o) => (
                <Chip key={o} tone="violet">
                  {o}
                </Chip>
              ))}
            </div>
            <Button aria-label={t.edit + " " + f.name} size="sm" onPress={() => start(i)}>
              <LuPencil />
              {t.edit}
            </Button>
          </div>
        ))}
      </div>
      <p role="status">{saved ? `${t.saved} · ${saved}` : null}</p>
      <Modal
        confirmLabel={t.save}
        errorMessage={t.failed}
        isOpen={index !== null}
        title={t.edit}
        onClose={() => select(null)}
        onConfirm={save}
      >
        <Input
          isRequired
          errorMessage={tried ? nameError : undefined}
          label={t.name}
          value={draft.name}
          onValueChange={(name) => setDraft({ ...draft, name })}
        />
        <Select
          label={t.type}
          options={[
            { value: "single", label: t.single },
            { value: "multi", label: t.multi },
          ]}
          value={draft.multiple ? "multi" : "single"}
          onValueChange={(value) => {
            const multiple = value === "multi";

            setDraft({ ...draft, multiple });
            if (!multiple) setSelection(selection.slice(0, 1));
          }}
        />
        <div aria-label={t.values} className="bk-prefs-tags" role="group">
          {draft.options.map((option) => (
            <Button
              key={option}
              aria-label={t.remove + " " + option}
              size="sm"
              onPress={() => remove(option)}
            >
              {option}
              <LuX aria-hidden />
            </Button>
          ))}
        </div>
        <div className="bk-prefs-add">
          <Input
            errorMessage={
              duplicate
                ? t.duplicate
                : tried && next
                  ? t.unfinished
                  : tried && !draft.options.length
                    ? t.missing
                    : undefined
            }
            label={t.newOption}
            placeholder={t.placeholder}
            value={newItem}
            onValueChange={setNew}
          />
          <Button isDisabled={!next || duplicate} onPress={add}>
            <LuPlus />
            {t.add}
          </Button>
        </div>
        {draft.multiple ? (
          <Select
            clearable
            multiple
            label={t.preview}
            options={options}
            value={selection}
            onValueChange={setSelection}
          />
        ) : (
          <Select
            clearable
            label={t.preview}
            options={options}
            value={selection[0] ?? ""}
            onValueChange={(v) => setSelection(v ? [v] : [])}
          />
        )}
        <div className="bk-prefs-tip">{t.demo}</div>
        <Button
          aria-pressed={fail}
          intent={fail ? "danger" : "ghost"}
          size="sm"
          onPress={() => setFail(!fail)}
        >
          {t.simulate}
        </Button>
      </Modal>
    </section>
  );
}
function ReviewEditor({ openAtStart = false }: { openAtStart?: boolean }) {
  const { locale } = useBakaUI();

  return <Editor key={locale} openAtStart={openAtStart} />;
}
export const Review: StoryObj<typeof meta> = { name: "属性编辑", render: () => <ReviewEditor /> };
export const Dialog: StoryObj<typeof meta> = {
  name: "打开编辑弹窗",
  render: () => <ReviewEditor openAtStart />,
};
