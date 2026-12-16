import type { ReactElement, ReactNode } from "react";
import type { MarkConfig } from "../../types";

import { Children, cloneElement, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import DynamicValueConfig from "../DynamicValueConfig";
import GuidedValueConfig from "../GuidedValueConfig";
import { hasValidValueExtractor } from "../../utils";

import {
  PathMarkType,
  PathMarkValueBasePath,
  PathMatchMode,
  PropertyValueType,
} from "@/sdk/constants";
import translations from "@/locales/en/pages/pathMarkConfig.json";
import valueLabels from "@/locales/en/pages/pathMarkValues.json";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/components/bakaui", () => ({
  RadioGroup: ({
    children,
    label,
    value,
    onValueChange,
  }: {
    children: ReactElement[];
    label: string;
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <fieldset>
      <legend>{label}</legend>
      {Children.map(children, (child) =>
        cloneElement(child, {
          checked: child.props.value === value,
          onChange: () => onValueChange(child.props.value),
        }),
      )}
    </fieldset>
  ),
  Radio: ({
    children,
    value,
    checked,
    onChange,
  }: {
    children: ReactNode;
    value: string;
    checked: boolean;
    onChange: () => void;
  }) => (
    <label>
      <input checked={checked} type="radio" value={value} onChange={onChange} />
      {children}
    </label>
  ),
  NumberInput: ({
    label,
    value,
    onValueChange,
    isInvalid,
    errorMessage,
    description,
  }: {
    label: string;
    value?: number;
    onValueChange: (value: number) => void;
    isInvalid: boolean;
    errorMessage: string;
    description: string;
  }) => (
    <div>
      <label>
        {label}
        <input
          aria-invalid={isInvalid}
          type="number"
          value={value ?? ""}
          onChange={(event) =>
            onValueChange(event.target.value === "" ? Number.NaN : Number(event.target.value))
          }
        />
      </label>
      <p>{description}</p>
      {isInvalid && <p role="alert">{errorMessage}</p>}
    </div>
  ),
  Input: ({
    label,
    value,
    onValueChange,
  }: {
    label: string;
    value: string;
    onValueChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <input value={value} onChange={(event) => onValueChange(event.target.value)} />
    </label>
  ),
  Button: ({ children, onPress }: { children: ReactNode; onPress: () => void }) => (
    <button onClick={onPress}>{children}</button>
  ),
}));

const labels: Record<string, string> = { ...translations, ...valueLabels };
const t = (key: string) => labels[key] ?? key;
const Harness = ({ markType, initial }: { markType: PathMarkType; initial: MarkConfig }) => {
  const [config, setConfig] = useState(initial);

  return (
    <>
      <DynamicValueConfig
        config={config}
        markType={markType}
        t={t}
        updateConfig={(update) => setConfig((current) => ({ ...current, ...update }))}
      />
      <button disabled={!hasValidValueExtractor(config, markType)}>Save</button>
      <output data-testid="config">{JSON.stringify(config)}</output>
    </>
  );
};

const initial: MarkConfig = {
  matchMode: PathMatchMode.Layer,
  layer: 1,
  valueType: PropertyValueType.Dynamic,
  mediaLibraryValueType: PropertyValueType.Dynamic,
  valueBasePath: PathMarkValueBasePath.MarkPath,
  valueMatchMode: PathMatchMode.Layer,
  valueLayer: 1,
  layerToMediaLibrary: 1,
};

afterEach(cleanup);

describe.each([PathMarkType.Property, PathMarkType.MediaLibrary])(
  "DynamicValueConfig (type %s)",
  (markType) => {
    it("keeps a positive value when changing anchors, blocks save and offers an explicit correction", () => {
      render(<Harness initial={initial} markType={markType} />);
      fireEvent.click(screen.getByLabelText("Each resource"));
      expect(screen.getByRole("spinbutton")).toHaveValue(1);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "positive value layers are not supported",
      );
      expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
      expect(JSON.parse(screen.getByTestId("config").textContent!)).toMatchObject({
        matchMode: PathMatchMode.Layer,
        layer: 1,
      });

      fireEvent.click(screen.getByRole("button", { name: "Use -1: parent directory" }));
      expect(screen.getByRole("spinbutton")).toHaveValue(-1);
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    });

    it("allows regex extraction independently of matching and ignores an inactive positive layer", () => {
      render(
        <Harness
          initial={{ ...initial, valueBasePath: PathMarkValueBasePath.ResourcePath }}
          markType={markType}
        />,
      );
      fireEvent.click(screen.getByLabelText("Extract with regex"));
      fireEvent.change(screen.getByLabelText("Value Regex"), { target: { value: "(name)" } });
      expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
      expect(JSON.parse(screen.getByTestId("config").textContent!)).toMatchObject({
        matchMode: PathMatchMode.Layer,
        valueMatchMode: PathMatchMode.Regex,
      });
    });
  },
);

it("keeps migrated full-path regexes until the user explicitly converts them", () => {
  render(
    <Harness
      initial={{
        ...initial,
        valueMatchMode: PathMatchMode.Regex,
        valueRegex: "folder/(name)",
        valueRegexMatchesResourcePath: true,
      }}
      markType={PathMarkType.Property}
    />,
  );
  expect(screen.getByText("Preserving legacy full-path extraction")).toBeInTheDocument();
  expect(screen.queryByLabelText("Each resource")).not.toBeInTheDocument();
  expect(JSON.parse(screen.getByTestId("config").textContent!)).toMatchObject({
    valueRegexMatchesResourcePath: true,
  });

  fireEvent.click(screen.getByRole("button", { name: "Extract from the resource name instead" }));
  expect(screen.getByLabelText("Each resource")).toBeChecked();
  expect(JSON.parse(screen.getByTestId("config").textContent!)).toMatchObject({
    valueRegexMatchesResourcePath: false,
    valueBasePath: PathMarkValueBasePath.ResourcePath,
    valueMatchMode: PathMatchMode.Regex,
  });
});

function GuidedEditor({
  markType,
  draft,
}: {
  markType: PathMarkType.Property | PathMarkType.MediaLibrary;
  draft: MarkConfig;
}) {
  const [current, set] = useState(draft);

  return (
    <>
      <GuidedValueConfig
        config={current}
        markType={markType}
        t={t}
        updateConfig={(patch) => set((previous) => ({ ...previous, ...patch }))}
      >
        <span>Fixed editor</span>
      </GuidedValueConfig>
      <output data-testid="config">{JSON.stringify(current)}</output>
    </>
  );
}

const draft = () => JSON.parse(screen.getByTestId("config").textContent!) as MarkConfig;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe.each([PathMarkType.Property, PathMarkType.MediaLibrary] as const)(
  "guided mark values, type %s",
  (markType) => {
    const library = markType === PathMarkType.MediaLibrary;
    const typeKey = library ? "mediaLibraryValueType" : "valueType";
    const layerKey = library ? "layerToMediaLibrary" : "valueLayer";
    const regexKey = library ? "regexToMediaLibrary" : "valueRegex";
    const scope = library ? "library" : "property";
    const saved: MarkConfig = {
      matchMode: PathMatchMode.Regex,
      regex: "^comics/",
      fixedValue: "initial",
      propertyId: 5,
      mediaLibraryIds: [1, 2],
    };

    it("keeps the fixed editor and scopes each shortcut to value extraction only", () => {
      render(<GuidedEditor draft={saved} markType={markType} />);
      expect(screen.getByText("Fixed editor")).toBeVisible();
      expect(draft()).toEqual(saved);
      for (const [key, base, layer] of [
        ["parent", PathMarkValueBasePath.ResourcePath, -1],
        ["self", PathMarkValueBasePath.ResourcePath, 0],
        ["mark", PathMarkValueBasePath.MarkPath, 0],
        ["first", PathMarkValueBasePath.MarkPath, 1],
      ] as const) {
        click(t(`pathMarkValues.quick.${key}`));
        expect(draft()).toMatchObject({
          ...saved,
          [typeKey]: PropertyValueType.Dynamic,
          valueBasePath: base,
          valueMatchMode: PathMatchMode.Layer,
          [layerKey]: layer,
        });
        expect(draft()).not.toHaveProperty(library ? "valueLayer" : "layerToMediaLibrary");
        expect(screen.queryByText("Fixed editor")).toBeNull();
        if (library) expect(screen.getByText(t("pathMarkValues.library.autoCreate"))).toBeVisible();
      }
      click("pathMarkGuide.advanced");
      expect(screen.getByRole("spinbutton")).toHaveValue(1);
      click("pathMarkGuide.collapse");
      click(t(`pathMarkValues.${scope}.fixed`));
      expect(draft()).toMatchObject({ ...saved, [typeKey]: PropertyValueType.Fixed });
      expect(screen.getByText("Fixed editor")).toBeVisible();
    });

    it("opens custom regexes, retains edits in a collapsed summary and only replaces on confirmation", () => {
      const rule = {
        ...saved,
        [typeKey]: PropertyValueType.Dynamic,
        valueBasePath: PathMarkValueBasePath.ResourcePath,
        valueMatchMode: PathMatchMode.Regex,
        [regexKey]: "(original)",
      };

      render(<GuidedEditor draft={rule} markType={markType} />);
      expect(draft()).toEqual(rule);
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "(updated)" } });
      click("pathMarkGuide.collapse");
      expect(screen.getByText("Each resource · Value Regex · (updated)")).toBeVisible();
      expect(screen.queryByRole("textbox")).toBeNull();
      click("pathMarkGuide.shortcuts");
      click("common.action.cancel");
      expect(draft()).toEqual({ ...rule, [regexKey]: "(updated)" });
      click("pathMarkGuide.advanced");
      expect(screen.getByRole("textbox")).toHaveValue("(updated)");
      click("pathMarkGuide.collapse");
      click("pathMarkGuide.shortcuts");
      click("pathMarkGuide.replace");
      expect(draft()).toMatchObject({
        ...saved,
        [typeKey]: PropertyValueType.Fixed,
        [layerKey]: 0,
        valueMatchMode: PathMatchMode.Layer,
        valueBasePath: PathMarkValueBasePath.MarkPath,
      });
      expect(draft()).not.toHaveProperty(regexKey);
      expect(screen.getByText("Fixed editor")).toBeVisible();
    });

    it("does not silently remap uncommon value layers", () => {
      const rule = { ...initial, [layerKey]: -3 };

      render(<GuidedEditor draft={rule} markType={markType} />);
      expect(screen.getByRole("spinbutton")).toHaveValue(-3);
      click("pathMarkGuide.collapse");
      expect(screen.getByText("Mark location · Value Layer · -3")).toBeVisible();
      expect(draft()).toEqual(rule);
    });
  },
);

it("does not convert a legacy full-path regex when toggling the advanced editor", () => {
  const rule = {
    ...initial,
    valueMatchMode: PathMatchMode.Regex,
    valueRegex: "folder/(name)",
    valueRegexMatchesResourcePath: true,
  };

  render(<GuidedEditor draft={rule} markType={PathMarkType.Property} />);
  expect(screen.getByText("Preserving legacy full-path extraction")).toBeVisible();
  click("pathMarkGuide.collapse");
  expect(
    screen.getByText("Preserving legacy full-path extraction · Value Regex · folder/(name)"),
  ).toBeVisible();
  click("pathMarkGuide.advanced");
  expect(screen.getByRole("textbox")).toHaveValue("folder/(name)");
  expect(draft()).toEqual(rule);
});
