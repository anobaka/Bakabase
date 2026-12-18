import type { ComponentProps } from "react";
import type { MarkConfig } from "../../types";
import type { PathMarkPreviewResult } from "../../hooks/usePreview";
import type { Example, Group } from "./sample";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { LuFolderOpen, LuMousePointer2 } from "react-icons/lu";

import { usePreview } from "../../hooks/usePreview";
import { asQuickMatch } from "../../guided";
import { hasValidValueExtractor } from "../../utils";
import PreviewResults from "../PreviewResults";
import { markPathKey } from "../../../../utils/markPathKey";

import { describeRule } from "./describe";
import { examplePatch, groupsFor } from "./sample";
import PathTree from "./PathTree";
import SampleChoices from "./SampleChoices";

import { Button } from "@/components/bakaui";
import { PathMarkType, PathMatchMode, PropertyValueType } from "@/sdk/constants";

type Props = ComponentProps<typeof PreviewResults> & {
  allMatches?: PathMarkPreviewResult[];
  matchedPathCount?: number;
  config: MarkConfig;
  rootPath?: string;
  groups: Group[];
  onApply: (patch: Partial<MarkConfig>) => void;
  onPickingChange?: (active: boolean) => void;
  sampleSlot?: HTMLElement | null;
};

export default function GuidedPreview(props: Props) {
  // Browsing and suggestions belong to one path and mark type. Never carry them across drafts.
  if (props.isMultiplePaths || !props.rootPath)
    return (
      <div className="flex min-w-0 flex-col gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <LuFolderOpen aria-hidden />
          {props.t("pathMarkSample.preview")}
        </h3>
        <PreviewResults {...props} />
      </div>
    );

  return (
    <SinglePreview
      key={props.markType + ":" + props.rootPath}
      {...props}
      rootPath={props.rootPath}
    />
  );
}

function SinglePreview(props: Props & { rootPath: string }) {
  const { config, rootPath, groups, markType, onPickingChange, onApply, sampleSlot } = props;
  const previewPanel = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();
  const [picking, setPicking] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [sample, setSample] = useState<Example>();

  useEffect(() => {
    if (!picking) return;
    onPickingChange?.(true);

    return () => onPickingChange?.(false);
  }, [onPickingChange, picking]);

  // At smaller widths the picker and proposal stack vertically. Move only when
  // entering the picker or choosing a different item, never on a preview refresh.
  useEffect(() => {
    if (!picking || !sampleSlot || window.innerWidth >= 1024) return;
    const target = sample?.path ? sampleSlot : previewPanel.current;

    target?.scrollIntoView?.({ block: "start", inline: "nearest" });
  }, [picking, sampleSlot, sample?.path]);

  const patch = sample && examplePatch(config, markType, sample);
  const draft = patch ? { ...config, ...patch } : config;
  const suggestion = usePreview(sample ? rootPath : undefined, markType, draft, 300);
  const preview = sample ? suggestion : props;
  const { loading, configurationHint, error, matchedPathCount } = preview;
  const needsSample = picking && !sample;
  const invalidValue = !hasValidValueExtractor(draft, markType);
  const resource = markType === PathMarkType.Resource;
  const unavailableGroup =
    sample &&
    typeof sample.files === "number" &&
    !groupsFor(groups, sample.extension).some((group) => group.id === sample.files);
  const rows =
    unavailableGroup ||
    config.unreadable ||
    needsSample ||
    loading ||
    error ||
    configurationHint ||
    invalidValue
      ? []
      : (preview.allMatches ?? preview.results);
  const count = matchedPathCount ?? rows.length;
  const selectedPath = sample && markPathKey(sample.path);
  const missing =
    selectedPath &&
    resource &&
    !loading &&
    !error &&
    !rows.some((row) => markPathKey(row.path) === selectedPath);
  // A user can choose how to match resources before choosing the target library or property.
  const blocked =
    !sample ||
    config.unreadable ||
    loading ||
    !!error ||
    !!missing ||
    !!unavailableGroup ||
    invalidValue;
  const complex =
    !asQuickMatch(draft, markType) &&
    (draft.matchMode === PathMatchMode.Regex || (draft.layer ?? 0) < 0);
  const summary = describeRule(rootPath, markType, draft, groups, t, rows[0]?.propertyValue);
  const cancel = () => {
    setSample(undefined);
    setPicking(false);
  };

  const controls = (
    <section
      className={`flex min-w-0 flex-col gap-3 ${sampleSlot ? "rounded-2xl border border-divider bg-content1 p-4" : ""}`}
    >
      {sampleSlot && (
        <>
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <LuMousePointer2 aria-hidden />
            {t("pathMarkSample.proposal")}
          </h3>
          {!sample && (
            <p className="rounded-lg bg-default-100 p-3 text-sm leading-6 text-default-600">
              {t(resource ? "pathMarkSample.suggestResource" : "pathMarkSample.suggestValue")}
            </p>
          )}
        </>
      )}
      {sample && (
        <SampleChoices
          dynamicLibrary={
            markType === PathMarkType.MediaLibrary &&
            config.mediaLibraryValueType === PropertyValueType.Dynamic
          }
          groups={groups}
          markType={markType}
          root={rootPath}
          sample={sample}
          onChange={setSample}
        />
      )}
      <div className="flex flex-col gap-2 border-t border-divider pt-3">
        {sample && (
          <p className="text-xs leading-5 text-default-500">{t("pathMarkSample.applyHint")}</p>
        )}
        <div className="flex items-center justify-end gap-2">
          <Button size="sm" variant="light" onPress={cancel}>
            {t("common.action.cancel")}
          </Button>
          <Button
            color="primary"
            isDisabled={blocked}
            size="sm"
            onPress={() => {
              if (blocked || !patch) return;
              onApply(patch);
              cancel();
            }}
          >
            {t("pathMarkSample.apply")}
          </Button>
        </div>
      </div>
    </section>
  );

  return (
    <div ref={previewPanel} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <LuFolderOpen aria-hidden />
          {t(needsSample ? "pathMarkSample.chooseTitle" : "pathMarkSample.preview")}
        </div>
        {picking ? (
          <Button size="sm" variant="light" onPress={cancel}>
            {t("pathMarkSample.cancel")}
          </Button>
        ) : (
          <Button
            color="primary"
            className="bk-rule-link"
            isDisabled={config.unreadable}
            size="sm"
            startContent={<LuMousePointer2 aria-hidden />}
            variant="flat"
            onPress={() => setPicking(true)}
          >
            {t("pathMarkSample.start")}
          </Button>
        )}
      </div>
      <div
        aria-live="polite"
        className="bk-rule-matches break-words rounded-lg bg-primary-50 px-3 py-2 text-xs leading-5 text-primary-700"
      >
        {config.unreadable ? (
          <span className="text-danger" role="alert">
            {t("pathMarkConfig.error.unreadableRule")}
          </span>
        ) : unavailableGroup ? (
          <span className="text-warning-700" role="alert">
            {t("pathMarkSample.groupChanged")}
          </span>
        ) : needsSample ? (
          t(resource ? "pathMarkSample.choosePath" : "pathMarkSample.chooseResource")
        ) : loading ? (
          t("pathMarkConfig.status.loadingPreview")
        ) : error ? (
          <span className="text-danger" role="alert">
            {t(error)}
          </span>
        ) : invalidValue ? (
          <span className="text-danger" role="alert">
            {t("pathMarkConfig.value.fixValidation")}
          </span>
        ) : configurationHint ? (
          <>
            {t(configurationHint)}
            {sample && !resource && !blocked && (
              <span className="block">{t("pathMarkSample.fillFirst")}</span>
            )}
          </>
        ) : missing ? (
          <span className="text-warning-700">{t("pathMarkSample.sampleMissing")}</span>
        ) : !count ? (
          t(resource ? "pathMarkSample.noMatches" : "pathMarkSample.noExamples")
        ) : (
          <>
            <strong className="mr-1">
              {resource ? t("pathMarkSample.count", { count }) : t("pathMarkSample.examples")}
            </strong>
            {summary}
          </>
        )}
      </div>
      {picking || (resource && !complex && !!rows.length) ? (
        <PathTree
          expanded={expanded}
          markType={markType}
          matches={rows}
          root={rootPath}
          sample={sample}
          onChoose={picking ? setSample : undefined}
          onToggle={(key, open) => setExpanded((prev) => ({ ...prev, [key]: open }))}
        />
      ) : null}
      {!picking &&
        !!rows.length &&
        (!resource || complex ? (
          <PreviewResults {...props} />
        ) : (
          <details className="min-w-0 text-xs text-default-600">
            <summary className="cursor-pointer">{t("pathMarkSample.details")}</summary>
            <div className="mt-2">
              <PreviewResults {...props} />
            </div>
          </details>
        ))}
      {picking && (sampleSlot ? createPortal(controls, sampleSlot) : controls)}
    </div>
  );
}
