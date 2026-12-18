import { Textarea, useBakaUI } from "@/components/bakaui-next";

export default {
  title: "03 Components/Textarea",
  parameters: { implementation: ["Textarea"] },
};

function Example() {
  const en = useBakaUI().locale === "en";
  return (
    <div style={{ display: "grid", maxWidth: 460, gap: "var(--bk-gap)" }}>
      <Textarea
        label={en ? "Notes" : "备注"}
        defaultValue={en ? "First line\nSecond line" : "第一行\n第二行"}
        description={en ? "Up to 120 characters" : "最多 120 个字符"}
        minRows={2}
        maxRows={5}
        maxLength={120}
      />
      <Textarea
        isRequired
        label={en ? "Description" : "说明"}
        errorMessage={en ? "Enter a description" : "请输入说明"}
      />
    </div>
  );
}
export const Playground = { render: () => <Example /> };
