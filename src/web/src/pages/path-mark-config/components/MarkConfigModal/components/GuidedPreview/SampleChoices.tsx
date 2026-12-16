import type { Example, Group } from "./sample";

import { useTranslation } from "react-i18next";
import { LuMousePointer2 } from "react-icons/lu";

import { folderName } from "../../../../utils/markByExample";

import { groupsFor } from "./sample";

import { Button } from "@/components/bakaui";
import { extensionGroupName } from "@/components/ExtensionGroupSelect/displayName";
import { PathMarkType, PathMarkValueBasePath } from "@/sdk/constants";

type Props = {
  root: string;
  sample: Example;
  markType: PathMarkType;
  groups: Group[];
  dynamicLibrary: boolean;
  onChange: (sample: Example) => void;
};

export default function SampleChoices({
  root,
  sample,
  markType,
  groups,
  dynamicLibrary,
  onChange,
}: Props) {
  const { t } = useTranslation();
  const { parts, directory, extension, files, allLevels, sameName, value } = sample;
  const depth = parts.length;
  const resource = markType === PathMarkType.Resource;
  const select = (key: string, label: string, selected: boolean, change: Partial<Example>) => (
    <Button
      key={key}
      aria-pressed={selected}
      className="h-auto min-h-7 min-w-0 max-w-full break-all px-2 py-1 text-xs whitespace-normal"
      color={selected ? "primary" : "default"}
      size="sm"
      variant="flat"
      onPress={() => onChange({ ...sample, ...change })}
    >
      {label}
    </Button>
  );
  const section = "flex flex-wrap items-center gap-1.5";
  const field = "text-xs font-medium text-default-700";
  const path = [folderName(root), ...parts];

  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-default-200 p-3 text-xs">
      <div className="flex items-start gap-1.5 font-medium text-primary">
        <LuMousePointer2 aria-hidden className="mt-0.5 shrink-0" />
        <span className="break-all" title={sample.path}>
          {path.join(" / ")}
        </span>
      </div>
      {!depth && <p>{t("pathMarkSample.thisPath")}</p>}
      {resource && !directory && !!extension && (
        <div className={section}>
          <span className={field}>{t("pathMarkSample.fileQuestion")}</span>
          {select("suffix", t("pathMarkSample.onlySuffix", { extension }), files === "suffix", {
            files: "suffix",
          })}
          {groupsFor(groups, extension).map((group) =>
            select(String(group.id), extensionGroupName(group.name, t), files === group.id, {
              files: group.id,
            }),
          )}
          {select("files", t("pathMarkSample.allFiles"), files === "all", { files: "all" })}
        </div>
      )}
      {resource && !directory && !extension && <p>{t("pathMarkSample.noSuffix")}</p>}
      {depth > 0 && (
        <div className={section}>
          <span className={field}>{t("pathMarkSample.levelQuestion")}</span>
          {select(
            "level",
            depth === 1
              ? t("pathMarkSample.direct")
              : t("pathMarkSample.levelOnly", { level: depth }),
            !allLevels,
            { allLevels: false },
          )}
          {select(
            "all",
            t(
              !resource
                ? "pathMarkSample.allResources"
                : directory
                  ? "pathMarkSample.allFolders"
                  : "pathMarkSample.recursiveFiles",
            ),
            allLevels,
            { allLevels: true },
          )}
        </div>
      )}
      {depth > 0 && (
        <div className={section}>
          <span className={field}>
            {t(
              directory
                ? "pathMarkSample.folderName"
                : resource
                  ? "pathMarkSample.fileName"
                  : "pathMarkSample.fullName",
            )}
          </span>
          {select("any", t("pathMarkSample.anyName"), !sameName, { sameName: false })}
          {select(
            "equal",
            t("pathMarkSample.sameName", {
              name: resource ? sample.stem : folderName(sample.path),
            }),
            sameName,
            {
              sameName: true,
            },
          )}
        </div>
      )}
      {(markType === PathMarkType.Property || dynamicLibrary) && (
        <div className="flex flex-col gap-1.5">
          <span className={field}>
            {t(dynamicLibrary ? "pathMarkSample.libraryQuestion" : "pathMarkSample.valueQuestion")}
          </span>
          <div className={section}>
            {select("keep", t("pathMarkSample.keepValue"), !value, { value: undefined })}
            {path.map((name, i) => {
              const base =
                i === depth ? PathMarkValueBasePath.ResourcePath : PathMarkValueBasePath.MarkPath;
              const layer = i === depth ? 0 : i;
              const label = t(
                i === depth
                  ? "pathMarkSample.self"
                  : i === 0
                    ? "pathMarkSample.rootValue"
                    : "pathMarkSample.segment",
                { name, level: i },
              );

              return select("segment-" + i, label, value?.base === base && value.layer === layer, {
                value: { base, layer },
              });
            })}
            {depth > 0 &&
              select(
                "parent",
                t("pathMarkSample.parent", { name: path[depth - 1] }),
                value?.base === PathMarkValueBasePath.ResourcePath && value.layer === -1,
                { value: { base: PathMarkValueBasePath.ResourcePath, layer: -1 } },
              )}
          </div>
          {value && (
            <p className="text-default-500">
              {t(dynamicLibrary ? "pathMarkSample.libraryChanged" : "pathMarkSample.valueChanged")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
