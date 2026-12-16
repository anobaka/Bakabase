import type { QuickMatch } from "../types";

import { describe, expect, it } from "vitest";

import { applyQuickMatch, asQuickMatch } from "../guided";
import { buildConfigJson, parseMarkConfig, getPreviewConfigurationHint } from "../utils";

import { PathMarkType, PathFilterFsType, PathMatchMode, PathMarkApplyScope } from "@/sdk/constants";

const type = PathMarkType.Resource;
const base = {
  ...parseMarkConfig(undefined, type),
  fsTypeFilter: PathFilterFsType.File,
  extensionGroupIds: [1234],
  isResourceBoundary: true,
};
const modes: QuickMatch["nameMode"][] = [
  "any",
  "equals",
  "starts",
  "ends",
  "digits",
  "contains",
  "excludes",
];

describe("guided path conditions", () => {
  it.each(modes)(
    "preserves %s and the IDs of extension groups after a save and reopen",
    (nameMode) => {
      for (const level of [1, 2, 3, "all"] as const) {
        for (const fsTypeFilter of [PathFilterFsType.File, PathFilterFsType.Directory, undefined]) {
          const text = ["any", "digits"].includes(nameMode) ? "" : "稿.[A](1)+$\\v";
          const rule = { level, nameMode, text };
          const draft = applyQuickMatch({ ...base, fsTypeFilter }, rule, type);
          const json = buildConfigJson(draft, type);

          expect(JSON.parse(json)).not.toHaveProperty("quick");
          const parsed = parseMarkConfig(json, type);

          expect(asQuickMatch(parsed, type)).toEqual(rule);
          expect(parsed).toMatchObject({ extensionGroupIds: [1234], isResourceBoundary: true });
          expect(buildConfigJson(parsed, type)).toBe(json);
        }
      }
    },
  );
  it("uses a recursive selector for files without losing the extension filter", () => {
    const config = applyQuickMatch(base, { level: "all", nameMode: "any", text: "" }, type);

    expect(config).toMatchObject({
      matchMode: PathMatchMode.Regex,
      applyScope: PathMarkApplyScope.MatchedOnly,
      extensionGroupIds: [1234],
    });
    const folders = applyQuickMatch(
      { ...base, fsTypeFilter: PathFilterFsType.Directory },
      { level: "all", nameMode: "any", text: "" },
      type,
    );

    expect(folders).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 1,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
    });
  });
  it("keeps custom regexes, parent layers and legacy scopes in advanced mode", () => {
    for (const patch of [
      { matchMode: PathMatchMode.Regex, regex: "^manual$" },
      { layer: -1 },
      { layer: 0, applyScope: PathMarkApplyScope.MatchedAndSubdirectories },
    ]) {
      expect(asQuickMatch({ ...base, ...patch }, type)).toBeUndefined();
    }
  });
  it("requires literal names and never accepts an empty text condition", () => {
    const c = applyQuickMatch(base, { level: 1, nameMode: "contains", text: "" }, type);

    expect(getPreviewConfigurationHint(c, type)).toBe("pathMarkGuide.enterName");
  });
});
