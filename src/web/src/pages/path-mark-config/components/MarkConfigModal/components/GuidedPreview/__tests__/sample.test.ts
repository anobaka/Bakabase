import type { MarkConfig } from "../../../types";

import { describe, expect, it } from "vitest";

import { examplePatch, groupsFor, makeExample } from "../sample";
import { buildConfigJson } from "../../../utils";

import {
  PathMarkType,
  PathMatchMode,
  PathMarkApplyScope,
  PathMarkValueBasePath,
  PathFilterFsType,
  PropertyValueType,
} from "@/sdk/constants";

const draft: MarkConfig = {
  matchMode: PathMatchMode.Regex,
  regex: "existing",
  extensionGroupIds: [42],
  extensions: [".abc"],
  isResourceBoundary: true,
};
const rule = (sample: NonNullable<ReturnType<typeof makeExample>>) => {
  const patch = examplePatch(draft, PathMarkType.Resource, sample);

  expect(patch).not.toHaveProperty("isResourceBoundary");

  return JSON.parse(buildConfigJson({ ...draft, ...patch }, PathMarkType.Resource));
};

describe("example mark suggestions", () => {
  it("uses only the sampled suffix until a matching extension group or all files are explicitly selected", () => {
    const sample = makeExample("/Design", "/Design/Book/cover.final.MP4", false)!;

    expect(sample.stem).toBe("cover.final");
    expect(rule(sample)).toMatchObject({
      layer: 2,
      fsTypeFilter: PathFilterFsType.File,
      extensions: [".mp4"],
      extensionGroupIds: [],
      isResourceBoundary: true,
      applyScope: PathMarkApplyScope.MatchedOnly,
    });
    const groups = groupsFor(
      [
        { id: 4, name: "Images", extensions: [".png"] },
        { id: 8, name: "Mine", extensions: ["MP4"] },
        { id: 9, name: "Shared", extensions: [".Mp4", ".avi"] },
      ],
      sample.extension,
    );

    expect(groups.map((g) => g.id)).toEqual([8, 9]);
    expect(rule({ ...sample, files: 9 })).toMatchObject({ extensions: [], extensionGroupIds: [9] });
    const recursive = rule({ ...sample, files: "all", allLevels: true, sameName: true });

    expect(recursive.extensions).toEqual([]);
    expect(recursive.matchMode).toBe(PathMatchMode.Regex);
    expect(recursive.regex).toContain("cover\\.final");
    expect(recursive).not.toHaveProperty("layer");
  });
  it("respects root boundaries, platform casing and literal backslashes on POSIX", () => {
    expect(makeExample("/Art", "/Artist/dir", true)).toBeUndefined();
    expect(makeExample("/Art", "/art/test", true)).toBeUndefined();
    expect(makeExample("/Art", "/Art/Folder\\name/.hidden", false)).toMatchObject({
      extension: "",
      stem: ".hidden",
      parts: ["Folder\\name", ".hidden"],
    });
    expect(makeExample("C:\\Art", "c:/ART/Series/Episode.png", false)?.parts).toEqual([
      "Series",
      "Episode.png",
    ]);
    expect(makeExample("//NAS/share", "\\\\nas\\share\\artbook", true)?.parts).toEqual(["artbook"]);
    expect(rule(makeExample("/Art", "/Art", true)!)).toMatchObject({
      layer: 0,
      fsTypeFilter: PathFilterFsType.Directory,
    });
    const dir = makeExample("/Art", "/Art/Archive.2026", true)!;

    expect(dir.stem).toBe("Archive.2026");
    expect(rule({ ...dir, allLevels: true })).toMatchObject({
      layer: 1,
      fsTypeFilter: PathFilterFsType.Directory,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
    });
  });
  it("does not silently change the target, the value source, or other parts of the draft", () => {
    const example = makeExample("/Art", "/Art/Studio/Sub/cover.jpg", false)!;
    const properties = {
      ...draft,
      propertyId: 13,
      fixedValue: "keep",
      valueType: PropertyValueType.Fixed,
    };
    const patch = examplePatch(properties, PathMarkType.Property, example);

    for (const key of [
      "propertyId",
      "fixedValue",
      "valueType",
      "valueBasePath",
      "valueLayer",
      "isResourceBoundary",
      "extensions",
      "extensionGroupIds",
    ])
      expect(patch).not.toHaveProperty(key);
    expect(patch.layer).toBe(3);
    const chosen = { ...example, value: { base: PathMarkValueBasePath.ResourcePath, layer: -1 } };

    expect(examplePatch(properties, PathMarkType.Property, chosen)).toMatchObject({
      valueType: PropertyValueType.Dynamic,
      valueMatchMode: PathMatchMode.Layer,
      valueLayer: -1,
      valueBasePath: PathMarkValueBasePath.ResourcePath,
      valueRegexMatchesResourcePath: false,
    });
    const libraries = {
      ...draft,
      mediaLibraryIds: [16, 22],
      mediaLibraryValueType: PropertyValueType.Fixed,
    };
    const libraryPatch = examplePatch(libraries, PathMarkType.MediaLibrary, chosen);

    for (const key of [
      "mediaLibraryIds",
      "mediaLibraryValueType",
      "valueType",
      "valueBasePath",
      "valueLayer",
    ])
      expect(libraryPatch).not.toHaveProperty(key);
  });
});
