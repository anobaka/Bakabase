import type { BakabaseAbstractionsModelsDomainExtensionGroup as Group } from "@/sdk/Api";
import type { MarkConfig } from "../../types";
import type { PathMarkValueBasePath } from "@/sdk/constants";

import { applyQuickMatch } from "../../guided";
import { layerBetween, segmentsOf, folderName } from "../../../../utils/markByExample";
import { markPathKey } from "../../../../utils/markPathKey";

import { PathMarkType, PathFilterFsType, PropertyValueType, PathMatchMode } from "@/sdk/constants";

export type { Group };

export type Example = {
  path: string;
  directory: boolean;
  parts: string[];
  extension: string;
  stem: string;
  allLevels: boolean;
  files: "suffix" | "all" | number;
  sameName: boolean;
  value?: { base: PathMarkValueBasePath; layer: number };
};

export function makeExample(root: string, path: string, directory: boolean): Example | undefined {
  const depth = markPathKey(root) === markPathKey(path) ? 0 : layerBetween(root, path);

  if (depth == null || depth < 0) return;
  const parts = depth ? segmentsOf(path).slice(-depth) : [];
  const name = folderName(path);
  const dot = name.lastIndexOf(".");
  const suffix = !directory && dot > 0 && dot < name.length - 1 ? name.slice(dot) : "";

  return {
    path,
    directory,
    parts,
    stem: name.slice(0, name.length - suffix.length),
    extension: suffix.toLowerCase(),
    allLevels: false,
    files: suffix ? "suffix" : "all",
    sameName: false,
  };
}

export function groupsFor(groups: Group[], extension: string) {
  if (!extension) return [];

  return groups.filter((group) =>
    group.extensions?.some(
      (ext) => "." + ext.trim().replace(/^\.+/, "").toLowerCase() === extension,
    ),
  );
}

// Apply a patch to the current draft. The user can still edit unrelated settings while sampling.
export function examplePatch(
  config: MarkConfig,
  markType: PathMarkType,
  sample: Example,
): Partial<MarkConfig> {
  const patch: Partial<MarkConfig> = {};

  if (markType === PathMarkType.Resource) {
    patch.fsTypeFilter = sample.directory ? PathFilterFsType.Directory : PathFilterFsType.File;
    patch.extensions = sample.files === "suffix" ? [sample.extension] : [];
    patch.extensionGroupIds = typeof sample.files === "number" ? [sample.files] : [];
  }

  if (markType === PathMarkType.Property && sample.value) {
    patch.valueType = PropertyValueType.Dynamic;
    patch.valueMatchMode = PathMatchMode.Layer;
    patch.valueBasePath = sample.value.base;
    patch.valueLayer = sample.value.layer;
    patch.valueRegexMatchesResourcePath = false;
  }

  if (
    markType === PathMarkType.MediaLibrary &&
    sample.value &&
    config.mediaLibraryValueType === PropertyValueType.Dynamic
  ) {
    patch.valueMatchMode = PathMatchMode.Layer;
    patch.valueBasePath = sample.value.base;
    patch.layerToMediaLibrary = sample.value.layer;
  }

  const name = markType === PathMarkType.Resource ? sample.stem : folderName(sample.path);
  const { matchMode, layer, regex, applyScope, quick } = applyQuickMatch(
    { ...config, ...patch },
    {
      level: sample.allLevels ? "all" : sample.parts.length,
      nameMode: sample.sameName ? "equals" : "any",
      text: sample.sameName ? name : "",
    },
    markType,
  );

  return { ...patch, matchMode, layer, regex, applyScope, quick };
}
