import type { TFunction } from "i18next";
import type { MarkConfig } from "../../types";
import type { Group } from "./sample";

import { asQuickMatch } from "../../guided";
import { folderName } from "../../../../utils/markByExample";

import { extensionGroupName } from "@/components/ExtensionGroupSelect/displayName";
import {
  PathFilterFsType,
  PathMarkValueBasePath,
  PathMarkApplyScope,
  PathMarkType,
  PathMatchMode,
  PropertyValueType,
} from "@/sdk/constants";

export function describeRule(
  root: string,
  markType: PathMarkType,
  config: MarkConfig,
  groups: Group[],
  t: TFunction,
  libraryName?: string | null,
) {
  if (markType === PathMarkType.Property) {
    if (
      config.valueType === PropertyValueType.Dynamic &&
      config.valueMatchMode === PathMatchMode.Layer
    ) {
      if (config.valueBasePath === PathMarkValueBasePath.ResourcePath) {
        if (config.valueLayer === 0) return t<string>("pathMarkSample.nameSummary");
        if (config.valueLayer === -1) return t<string>("pathMarkSample.parentSummary");
      } else if (config.valueLayer != null && config.valueLayer > 0) {
        return t<string>("pathMarkSample.levelSummary", {
          level: config.valueLayer,
          name: folderName(root),
        });
      }
    }

    return t<string>("pathMarkSample.propertySummary");
  }
  if (markType === PathMarkType.MediaLibrary) {
    if (config.mediaLibraryValueType === PropertyValueType.Dynamic)
      return t<string>("pathMarkSample.dynamicLibrary");

    return libraryName
      ? t<string>("pathMarkSample.namedLibrary", { name: libraryName })
      : t<string>("pathMarkSample.fixedLibrary");
  }

  const level =
    asQuickMatch(config, markType)?.level ??
    (config.matchMode === PathMatchMode.Layer &&
    config.applyScope !== PathMarkApplyScope.MatchedAndSubdirectories
      ? config.layer
      : undefined);
  const name = folderName(root);

  if (level === 0) return t<string>("pathMarkSample.current", { name });
  if (level == null || (typeof level === "number" && level < 0)) {
    return t<string>("pathMarkSample.custom");
  }

  const extensions = [
    ...(config.extensionGroupIds ?? []).map((id) => {
      const group = groups.find((item) => item.id === id);

      return group ? extensionGroupName(group.name, t) : "#" + id;
    }),
    ...(config.extensions ?? []),
  ];

  const folders = config.fsTypeFilter === PathFilterFsType.Directory;
  const files = config.fsTypeFilter === PathFilterFsType.File;
  const labels = extensions.join(t<string>("pathMarkSample.separator"));
  const what = folders
    ? t<string>("pathMarkSample.folders")
    : files
      ? labels
        ? t<string>("pathMarkSample.fileTypes", { labels })
        : t<string>("pathMarkSample.files")
      : labels
        ? t<string>("pathMarkSample.foldersAndTypes", { labels })
        : t<string>("pathMarkSample.both");
  const clause = t<string>(
    level === "all"
      ? "pathMarkSample.whereAll"
      : level === 1
        ? "pathMarkSample.whereDirect"
        : "pathMarkSample.whereLevel",
    { name, level, what },
  );
  const condition = config.quick?.nameMode;

  if (!condition || condition === "any") return clause;

  return clause + t<string>(`pathMarkSample.condition.${condition}`, { text: config.quick?.text });
}
