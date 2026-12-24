import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import JsonEditor from "../index";

vi.mock("react-ace", () => ({
  default: ({ value, onChange }: { value?: string; onChange?: (v: string) => void }) => (
    <textarea
      aria-label="json-editor"
      value={value ?? ""}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
}));
vi.mock("ace-builds/src-noconflict/mode-json", () => ({}));
vi.mock("ace-builds/src-noconflict/theme-monokai", () => ({}));
vi.mock("ace-builds/src-noconflict/theme-github", () => ({}));
vi.mock("ace-builds/src-noconflict/ext-language_tools", () => ({}));
vi.mock("@/components/ContextProvider/BakabaseContextProvider", () => ({
  useBakabaseContext: () => ({ isDarkMode: true }),
}));

describe("JsonEditor", () => {
  it("preserves initial sample content on mount when value is empty", () => {
    render(
      <JsonEditor
        sampleBody={'{\n  "defaults": {\n    "model": ""\n  }\n}'}
        sampleHeader="// OpenAI Image defaults"
        value=""
      />,
    );

    const editor = screen.getByLabelText("json-editor") as HTMLTextAreaElement;

    expect(editor.value).toContain("// OpenAI Image defaults");
    expect(editor.value).toContain('"defaults"');
  });

  it("syncs when parent updates value externally (e.g. JSON upload)", () => {
    const { rerender } = render(
      <JsonEditor sampleBody='{"defaults": {}}' sampleHeader="// Header" value="" />,
    );

    const editor = screen.getByLabelText("json-editor") as HTMLTextAreaElement;

    expect(editor.value).toContain("// Header");

    rerender(
      <JsonEditor
        sampleBody='{"defaults": {}}'
        sampleHeader="// Header"
        value='{"defaults":{"model":"uploaded-model"}}'
      />,
    );

    expect(editor.value).toBe('{"defaults":{"model":"uploaded-model"}}');
  });

  it("keeps user edits and allows clearing back to empty", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <JsonEditor
        sampleBody='{"defaults": {}}'
        sampleHeader="// Header"
        value=""
        onChange={onChange}
      />,
    );

    const editor = screen.getByLabelText("json-editor") as HTMLTextAreaElement;

    fireEvent.change(editor, { target: { value: '{"defaults":{"model":"m1"}}' } });
    expect(onChange).toHaveBeenLastCalledWith('{"defaults":{"model":"m1"}}');

    rerender(
      <JsonEditor
        sampleBody='{"defaults": {}}'
        sampleHeader="// Header"
        value='{"defaults":{"model":"m1"}}'
        onChange={onChange}
      />,
    );
    expect(editor.value).toBe('{"defaults":{"model":"m1"}}');

    fireEvent.change(editor, { target: { value: "" } });
    rerender(
      <JsonEditor
        sampleBody='{"defaults": {}}'
        sampleHeader="// Header"
        value=""
        onChange={onChange}
      />,
    );
    expect(editor.value).toBe("");
  });
});
