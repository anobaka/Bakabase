import type { BakabaseAbstractionsModelsDomainPathMark as PathMark } from "@/sdk/Api";
import type { usePathMarkExample } from "../hooks/usePathMarkExample";
import type { MarkBadge } from "./PathMarkInspector";

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { LuFolder, LuFolders, LuFolderOpen, LuLayers } from "react-icons/lu";

import { folderName, segmentsOf } from "../utils/markByExample";
import { markPathKey } from "../utils/markPathKey";

import MarkDescription from "./MarkDescription";

import PendingBadgeCorner from "@/components/PendingBadgeCorner";
import { Button, ButtonGroup, Checkbox, Chip, Select } from "@/components/bakaui";

import "./inspectors.scss";

type Props = {
  example: ReturnType<typeof usePathMarkExample>;
  describe: (mark: PathMark) => MarkBadge;
};

function MatchTree({ example, describe }: Props) {
  const { t } = useTranslation();
  const root = example.sample!.root.rootPath;
  const sample = example.sample!.path;
  const paths = example.preview!.matches;
  const badges = (path: string) =>
    example.plans.get(markPathKey(path))?.map(({ source, existing }) => {
      const name = source
        ? describe(source)
        : { label: t<string>("common.label.resource"), tone: "success" as const };
      const title = existing
        ? t("pathMarkConfig.markByExample.existing") + " · " + name.label
        : t<string>("pathMarkConfig.markByExample.plannedBadge", { name: name.label });

      return (
        <Chip
          key={source?.id ?? "resource"}
          aria-label={title}
          className="bk-mark-label"
          classNames={{
            base: `h-5 min-w-0 rounded-md px-1.5 ${existing ? "" : "relative mr-1 max-w-[calc(100%-4px)] overflow-visible pr-2"}`,
            content: "flex min-w-0 items-center gap-1 px-0 text-[11px]",
          }}
          color={existing ? "default" : name.tone}
          data-pending={!existing || undefined}
          data-tone={existing ? "default" : name.tone}
          role="img"
          size="sm"
          title={title}
          variant="flat"
        >
          {existing && (
            <span className="shrink-0">{t("pathMarkConfig.markByExample.existing")}</span>
          )}
          <span className="truncate font-medium">{name.label}</span>
          {!existing && <PendingBadgeCorner />}
        </Chip>
      );
    });
  const [limit, setLimit] = useState(30);
  const groups = useMemo(() => {
    const parents = new Map<string, string[]>();
    const depth = segmentsOf(root).length;

    for (const path of paths.slice(0, limit)) {
      const parent = segmentsOf(path).slice(depth, -1).join("/");
      const children = parents.get(parent) ?? [];

      children.push(path);
      parents.set(parent, children);
    }

    return parents;
  }, [root, paths, limit]);

  return (
    <div className="bk-match-tree max-h-72 overflow-y-auto pr-1 text-xs">
      {example.layerRule && (
        <div
          className="bk-match-root sticky top-0 z-10 flex min-w-0 items-center gap-1.5 border-b border-divider bg-content1 py-1.5 font-medium"
          title={root}
        >
          <LuFolderOpen aria-hidden className="shrink-0 text-primary" />
          <span className="mr-auto truncate">{folderName(root)}</span>
          {badges(root)}
        </div>
      )}
      {[...groups].map(([parent, children]) => (
        <div key={parent} className="mt-1">
          {parent && (
            <div
              className="bk-mark-hint flex min-w-0 items-center gap-1.5 py-1 font-medium text-default-500"
              title={parent}
            >
              <LuFolderOpen aria-hidden className="shrink-0" />
              <span className="truncate">{parent}</span>
            </div>
          )}
          <ul className={parent ? "ml-1.5 border-l border-divider pl-2" : ""}>
            {children.map((path) => {
              const isSample = markPathKey(sample) === markPathKey(path);

              const tags = badges(path);

              return (
                <li
                  key={path}
                  className={`flex min-w-0 flex-wrap items-center gap-1 rounded-md px-1 py-1 ${isSample ? "bg-primary/10 text-primary" : "text-default-700"}`}
                  data-sample={isSample || undefined}
                  title={path}
                >
                  <span className="mr-auto flex min-w-0 items-center gap-1">
                    <LuFolder aria-hidden className="shrink-0" />
                    <span className="truncate">{folderName(path)}</span>
                    {isSample && (
                      <span className="shrink-0 text-[11px]">
                        {t("pathMarkConfig.markByExample.sample")}
                      </span>
                    )}
                  </span>
                  {tags && tags.length > 1 ? (
                    <div className="flex w-full flex-wrap gap-x-1 gap-y-1.5 pt-0.5">{tags}</div>
                  ) : (
                    tags
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {paths.length > limit && (
        <Button className="w-full" size="sm" variant="light" onPress={() => setLimit(limit + 30)}>
          {t("pathMarkConfig.markByExample.more", { count: paths.length - limit })}
        </Button>
      )}
    </div>
  );
}

export default function ExampleInspector({ example, describe }: Props) {
  const { t } = useTranslation();
  const { sample, preview, layerRule, copying, selected, saving, count } = example;

  if (!sample) return null;
  const { root, path, marks } = sample;
  const hasMarks = marks.length > 0;
  const hint = layerRule ? "dynamicHint" : copying ? "copyHint" : "directHint";
  const action = layerRule ? "createRule" : copying ? "copyAction" : "createAction";

  return (
    <div className="bk-example-inspector flex min-w-0 flex-col gap-3">
      <div>
        <h3 className="text-sm font-semibold">{t("pathMarkConfig.inspector.byExample")}</h3>
        <div
          className="bk-mark-hint mt-1 flex min-w-0 items-center gap-1.5 text-xs text-default-500"
          title={path}
        >
          <LuFolder aria-hidden className="bk-path-icon shrink-0 text-primary" />
          <span className="truncate">{segmentsOf(path).slice(-2).join(" / ")}</span>
        </div>
      </div>
      <ButtonGroup
        fullWidth
        aria-label={t<string>("pathMarkConfig.markByExample.mode")}
        className="bk-example-modes"
        size="sm"
      >
        <Button
          aria-pressed={!layerRule}
          color={layerRule ? "default" : "primary"}
          isDisabled={saving}
          startContent={<LuFolders aria-hidden />}
          variant="flat"
          onPress={() => example.setLayerRule(false)}
        >
          {t(
            hasMarks ? "pathMarkConfig.markByExample.copy" : "pathMarkConfig.markByExample.direct",
          )}
        </Button>
        <Button
          aria-pressed={layerRule}
          color={layerRule ? "primary" : "default"}
          isDisabled={saving}
          startContent={<LuLayers aria-hidden />}
          variant="flat"
          onPress={() => example.setLayerRule(true)}
        >
          {t("pathMarkConfig.markByExample.dynamic")}
        </Button>
      </ButtonGroup>
      {copying && (
        <div className="bk-mark-choices max-h-36 space-y-1.5 overflow-y-auto">
          {marks.map((mark) => {
            const badge = describe(mark);

            return (
              <Checkbox
                key={mark.id}
                classNames={{
                  base: "bk-mark-choice m-0 w-full max-w-full items-start rounded-lg bg-default-100 p-2",
                  wrapper: "bk-example-check mt-0.5",
                  label: "min-w-0",
                }}
                isDisabled={saving}
                isSelected={selected.includes(mark.id)}
                size="sm"
                onValueChange={(checked) =>
                  example.setSelected((prev) =>
                    checked ? [...prev, mark.id] : prev.filter((id) => id !== mark.id),
                  )
                }
              >
                <span className="block truncate text-xs font-medium">{badge.label}</span>
                <MarkDescription
                  className="bk-mark-hint mt-0.5 block break-all text-xs text-default-500"
                  mark={mark}
                />
              </Checkbox>
            );
          })}
        </div>
      )}
      <Select
        disallowEmptySelection
        classNames={{ trigger: "bk-example-root-trigger" }}
        dataSource={sample.candidates.map((candidate) => ({
          value: candidate.rootPath,
          label: `${folderName(candidate.rootPath)} · ${t("pathMarkConfig.markByExample.layer", { layer: candidate.layer })}`,
          description: segmentsOf(candidate.rootPath).slice(-3).join(" / "),
        }))}
        isDisabled={saving}
        label={t<string>("pathMarkConfig.markByExample.root.label")}
        selectedKeys={[root.rootPath]}
        size="sm"
        title={root.rootPath}
        onSelectionChange={(keys) => {
          const next = sample.candidates.find((c) => keys !== "all" && keys.has(c.rootPath));

          if (next && next !== root) example.choose(next);
        }}
      />
      <section aria-live="polite" className="min-w-0">
        {preview ? (
          <>
            <h4 className="text-xs font-semibold">
              {t("pathMarkConfig.inspector.matches", { count: preview.matches.length })}
            </h4>
            <MatchTree key={root.rootPath} describe={describe} example={example} />
          </>
        ) : example.failed ? (
          <div className="flex items-center gap-2 text-xs text-danger">
            {t("pathMarkConfig.error.previewFailed")}
            <Button size="sm" variant="light" onPress={example.retry}>
              {t("common.action.retry")}
            </Button>
          </div>
        ) : (
          <p className="text-xs text-default-500">{t("pathMarkConfig.status.loadingPreview")}</p>
        )}
      </section>
      <div className="bk-example-actions sticky bottom-0 border-t border-divider bg-content1 pt-2">
        {preview && (
          <p className="bk-mark-hint mb-2 break-words text-xs leading-5 text-default-600">
            {!example.includesSample
              ? t("pathMarkConfig.markByExample.notMatched")
              : copying && selected.length === 0
                ? t("pathMarkConfig.markByExample.noneSelected")
                : copying && preview.matches.length === 1
                  ? t("pathMarkConfig.markByExample.noTargets")
                  : !count
                    ? t("pathMarkConfig.markByExample.duplicates")
                    : t(`pathMarkConfig.markByExample.${hint}`, {
                        name: folderName(root.rootPath),
                        layer: root.layer,
                        count,
                        marks: selected.length,
                      })}
          </p>
        )}
        <div className="flex items-center gap-1">
          <Button
            className="bk-example-apply min-w-0 flex-1 px-2"
            color="primary"
            isDisabled={!example.canSave || saving}
            isLoading={saving}
            size="sm"
            onPress={() => void example.save()}
          >
            {t(`pathMarkConfig.markByExample.${action}`, { count })}
          </Button>
          <Button
            className="min-w-0 px-2"
            isDisabled={saving}
            size="sm"
            variant="light"
            onPress={example.cancel}
          >
            {t("common.action.cancel")}
          </Button>
        </div>
      </div>
    </div>
  );
}
