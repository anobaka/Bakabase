"use client";

import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import type { MarkConfig, MarkConfigModalProps } from "./types";

import { useState, useCallback, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";
import { SaveOutlined, SyncOutlined } from "@ant-design/icons";

import DeletePathMarkModal from "../DeletePathMarkModal";

import {
  parseMarkConfig,
  buildConfigJson,
  hasValidValueExtractor as hasValidValueExtractorConfig,
} from "./utils";
import { applyQuickMatch, asQuickMatch } from "./guided";
import { useMarkExtensionGroups } from "./hooks/useMarkExtensionGroups";
import MarkIntent from "./components/MarkIntent";
import GuidedResource from "./components/GuidedResource";
import PropertyMarkConfig from "./components/PropertyMarkConfig";
import MediaLibraryMarkConfig from "./components/MediaLibraryMarkConfig";
import GuidedMatch from "./components/GuidedMatch";
import GuidedPreview from "./components/GuidedPreview";
import { useResourceMarkImpact } from "./hooks/useResourceMarkImpact";
import { usePreview } from "./hooks/usePreview";

import { libraryDialog } from "../../libraryDialog";

import { PathMarkType, PathMarkApplyScope, PathMatchMode } from "@/sdk/constants";
import {
  Modal,
  Switch,
  DurationInput,
  NumberInput,
  Button,
  Checkbox,
  toast,
} from "@/components/bakaui";
import { ResourceTerm, PropertyTerm, MediaLibraryTerm } from "@/components/Chips/Terms";
import { HelpCenterButton } from "@/components/HelpCenter";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";

const DEFAULT_EXPIRES_IN_SECONDS = 3600;

type Draft = {
  config: MarkConfig;
  priority: number;
  enableExpiration: boolean;
  expiresInSeconds: number;
};
function initialConfig(type: PathMarkType, json?: string) {
  const initial = parseMarkConfig(json, type);

  if (json === undefined && type === PathMarkType.MediaLibrary)
    initial.applyScope = PathMarkApplyScope.MatchedAndSubdirectories;

  return initial;
}

const MarkConfigModal = ({
  librarySetup,
  mark,
  markType: initialType,
  allowTypeChange,
  onCopyFrom,
  rootPath,
  rootPaths,
  onSave,
  onResourceChangeSaved,
  onDestroyed,
}: MarkConfigModalProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [markType, setMarkType] = useState(initialType);
  const [config, setConfig] = useState(() => initialConfig(initialType, mark?.configJson));
  const groupState = useMarkExtensionGroups(markType === PathMarkType.Resource);
  const [picking, setPicking] = useState(false);
  const [sampleSlot, setSampleSlot] = useState<HTMLDivElement | null>(null);
  const [undo, setUndo] = useState<MarkConfig>();
  const [generation, setGeneration] = useState(0);
  const drafts = useRef(new Map<PathMarkType, Draft>());
  const [priority, setPriority] = useState(mark?.priority ?? 10);
  const [enableExpiration, setEnableExpiration] = useState((mark?.expiresInSeconds ?? 0) > 0);
  const [expiresInSeconds, setExpiresInSeconds] = useState(
    mark?.expiresInSeconds ?? DEFAULT_EXPIRES_IN_SECONDS,
  );
  const [syncing, setSyncing] = useState(false);
  const paths = rootPaths?.length
    ? rootPaths
    : [rootPath ?? mark?.path].filter((path): path is string => Boolean(path));
  const pathCount = paths.length;
  const preview = usePreview(rootPath ?? mark?.path, markType, config, 500, rootPaths);
  const hasValidValueExtractor = hasValidValueExtractorConfig(config, markType);
  const isResource = markType === PathMarkType.Resource;
  const existingResource = isResource && !!mark?.id;
  const [parallel, setParallel] = useState(false);
  const json = buildConfigJson(config, markType);
  const impact = useResourceMarkImpact(existingResource && !parallel ? mark?.id : undefined, json);
  const [selection, setSelection] = useState<{ revision?: string; ids: number[] }>({ ids: [] });
  const ids = impact.data && impact.data.revision === selection.revision ? selection.ids : [];
  const missingGroups =
    isResource &&
    config.extensionGroupIds?.some((id) => !groupState.groups.some((group) => group.id === id));
  const canSave =
    !missingGroups &&
    !config.unreadable &&
    !picking &&
    preview.error !== "pathMarkGuide.invalidRegex" &&
    !(
      (config.matchMode === PathMatchMode.Regex || config.valueMatchMode === PathMatchMode.Regex) &&
      preview.loading
    ) &&
    hasValidValueExtractor &&
    !preview.configurationHint &&
    (!existingResource || parallel || !!impact.data);

  const handleSave = async () => {
    if (!canSave) return false;
    const newMark = {
      type: markType,
      priority,
      configJson: json,
      expiresInSeconds: enableExpiration ? expiresInSeconds : undefined,
    };

    if (existingResource && mark?.id) {
      try {
        if (parallel) {
          const res = await BApi.pathMark.addPathMark(
            {
              ...newMark,
              path: mark.path,
            } as BakabaseAbstractionsModelsDomainPathMark,
            { showErrorToast: false },
          );

          if (res.code === 409) {
            toast.warning(t("pathMarkConfig.error.duplicate"));

            return false;
          }
          if (res.code) throw new Error(res.message);
        } else {
          if (!impact.data) return false;
          const res = await BApi.pathMark.applyResourceMarkChange(mark.id, {
            revision: impact.data.revision,
            ...newMark,
            removeResourceIds: ids,
          });

          if (res.code) throw new Error(res.message);
          if (!res.data) {
            toast.warning(t("resourceRule.changed"));
            setSelection({ ids: [] });
            impact.retry();

            return false;
          }
        }
        toast.success(
          t(parallel ? "pathMarkConfig.success.markAdded" : "pathMarkConfig.success.markUpdated"),
        );
        onResourceChangeSaved?.();
      } catch {
        toast.danger(t("pathMarkConfig.error.saveMark"));

        return false;
      }
    } else {
      return (await onSave?.(newMark as BakabaseAbstractionsModelsDomainPathMark)) !== false;
    }

    return true;
  };

  const handleSyncNow = useCallback(async () => {
    if (!mark?.id) return;
    setSyncing(true);
    try {
      await BApi.pathMark.startPathMarkSync([mark.id]);
      toast.success(t("pathMarkConfig.success.syncStarted"));
    } catch {
      toast.danger(t("pathMarkConfig.error.syncFailed"));
    } finally {
      setSyncing(false);
    }
  }, [mark?.id, t]);

  const updateConfig = useCallback(
    (updates: Partial<MarkConfig>) => {
      setUndo(undefined);
      setConfig((prev) => {
        const next = { ...prev, ...updates };

        if ("fsTypeFilter" in updates && !("matchMode" in updates)) {
          const quick = asQuickMatch(prev, markType);

          if (quick) return applyQuickMatch(next, quick, markType);
        }

        return next;
      });
    },
    [markType],
  );

  const changeType = (type: PathMarkType) => {
    if (type === markType || mark) return;
    drafts.current.set(markType, { config, priority, enableExpiration, expiresInSeconds });
    const saved = drafts.current.get(type);

    setMarkType(type);
    setConfig(saved?.config ?? initialConfig(type));
    setPriority(saved?.priority ?? 10);
    setEnableExpiration(saved?.enableExpiration ?? false);
    setExpiresInSeconds(saved?.expiresInSeconds ?? DEFAULT_EXPIRES_IN_SECONDS);
    setPicking(false);
    setUndo(undefined);
  };
  const applySample = (patch: Partial<MarkConfig>) => {
    setSelection({ ids: [] });
    setUndo(config);
    setConfig({ ...config, ...patch });
    setGeneration((n) => n + 1);
  };

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      {...(librarySetup && libraryDialog)}
      classNames={{
        header: "border-b border-default-200",
        footer: "border-t border-default-200",
        body: "bg-default-50/60",
      }}
      footer={{
        actions: ["cancel", "ok"],
        okProps: {
          className: ids.length ? undefined : "bk-rule-save",
          children: ids.length
            ? t("resourceRule.saveRemove", { count: ids.length })
            : t("common.action.save"),
          color: ids.length ? "danger" : "primary",
          isDisabled: !canSave,
          startContent: <SaveOutlined />,
        },
        startContent: mark?.id ? (
          <div className="flex flex-wrap gap-2">
            {isResource && (
              <Button
                size="sm"
                variant="flat"
                onPress={() => {
                  window.location.hash = `/resource?pathMarkId=${mark.id}`;
                  onDestroyed?.();
                }}
              >
                {t("quickImport.viewResults")}
              </Button>
            )}
            <Button
              color="primary"
              className="bk-rule-link"
              isLoading={syncing}
              size="sm"
              startContent={<SyncOutlined />}
              variant="flat"
              onPress={handleSyncNow}
            >
              {t("pathMarkConfig.action.syncSaved")}
            </Button>
          </div>
        ) : undefined,
      }}
      size="6xl"
      title={
        <span className="flex items-center gap-1 whitespace-nowrap">
          {allowTypeChange && !mark ? (
            t("pathMarkGuide.title")
          ) : (
            <Trans
              components={{
                type:
                  markType === PathMarkType.Resource ? (
                    <ResourceTerm size="lg" />
                  ) : markType === PathMarkType.Property ? (
                    <PropertyTerm size="lg" />
                  ) : markType === PathMarkType.MediaLibrary ? (
                    <MediaLibraryTerm size="lg" />
                  ) : (
                    <span>{t("pathMarkConfig.status.unknown")}</span>
                  ),
              }}
              i18nKey={mark ? "Edit <type></type> Mark" : "Add <type></type> Mark"}
            />
          )}
          {pathCount > 1 && (
            <span className="text-default-400 text-sm ml-2">
              ({t("pathMarkConfig.label.pathCount", { count: pathCount })})
            </span>
          )}
          <HelpCenterButton section="examples" topic="pathMark" />
        </span>
      }
      onDestroyed={onDestroyed}
      onOk={handleSave}
    >
      <div className="py-3">
        {config.unreadable && (
          <p className="mb-3 text-sm text-danger" role="alert">
            {t("pathMarkConfig.error.unreadableRule")}
          </p>
        )}
        {existingResource && (
          <div className="bk-rule-edit-mode mb-4 flex flex-wrap items-center gap-2">
            <Button
              aria-pressed={!parallel}
              color={!parallel ? "primary" : "default"}
              size="sm"
              variant="flat"
              onPress={() => setParallel(false)}
            >
              {t("resourceRule.edit")}
            </Button>
            <Button
              aria-pressed={parallel}
              color={parallel ? "primary" : "default"}
              size="sm"
              variant="flat"
              onPress={() => setParallel(true)}
            >
              {t("resourceRule.parallel")}
            </Button>
            <Button
              color="danger"
              size="sm"
              variant="light"
              onPress={() => {
                if (!mark) return;
                createPortal(DeletePathMarkModal, {
                  mark,
                  onChanged: () => {
                    onResourceChangeSaved?.();
                    onDestroyed?.();
                  },
                });
              }}
            >
              {t("resourceRule.delete")}
            </Button>
            {parallel && (
              <p className="text-xs text-default-600">{t("resourceRule.parallelHint")}</p>
            )}
          </div>
        )}
        <div className="bk-rule-path mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-divider bg-content1 px-4 py-2">
          <div className="min-w-0 flex-1">
            <div className="mb-1 text-xs text-default-500">
              {t("pathMarkConfig.layout.markPath")}
            </div>
            <div className="max-h-20 overflow-y-auto">
              {paths.map((path) => (
                <div key={path} className="break-all font-mono text-xs" title={path}>
                  {path}
                </div>
              ))}
            </div>
          </div>
          {onCopyFrom && (
            <Button color="primary" size="sm" variant="light" onPress={onCopyFrom}>
              {t("pathMarkGuide.copy")}
            </Button>
          )}
        </div>
        {allowTypeChange && !mark && <MarkIntent select={changeType} type={markType} />}
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,.88fr)]">
          <div ref={setSampleSlot} className={picking ? "min-w-0" : "hidden"} />
          <div
            key={markType + "-" + generation}
            className={
              picking
                ? "hidden"
                : "bk-rule-panel flex min-w-0 flex-col gap-4 rounded-2xl border border-divider bg-content1 p-4"
            }
          >
            {undo && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-primary-50 px-3 py-1 text-xs text-primary-700">
                {t("pathMarkGuide.filled")}
                <Button
                  color="primary"
                  size="sm"
                  variant="light"
                  onPress={() => {
                    setConfig(undo);
                    setGeneration((n) => n + 1);
                    setUndo(undefined);
                  }}
                >
                  {t("pathMarkGuide.undo")}
                </Button>
              </div>
            )}
            {isResource && (
              <GuidedResource config={config} updateConfig={updateConfig} {...groupState} />
            )}
            <GuidedMatch config={config} markType={markType} updateConfig={updateConfig} />
            {markType === PathMarkType.Property && (
              <PropertyMarkConfig config={config} t={t} updateConfig={updateConfig} />
            )}
            {markType === PathMarkType.MediaLibrary && (
              <MediaLibraryMarkConfig config={config} t={t} updateConfig={updateConfig} />
            )}
            <details className="bk-rule-panel rounded-2xl border border-default-200 bg-content1 p-4">
              <summary className="cursor-pointer text-sm font-medium text-default-600">
                {t("pathMarkGuide.other")}
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                <NumberInput
                  description={t("pathMark.priority.description")}
                  label={t("common.label.priority")}
                  size="sm"
                  value={priority}
                  onValueChange={(value) => setPriority(value ?? 10)}
                />
                {isResource && (
                  <Switch
                    isSelected={config.isResourceBoundary ?? false}
                    size="sm"
                    onValueChange={(value) => updateConfig({ isResourceBoundary: value })}
                  >
                    <span className="text-sm">{t("pathMark.resource.isResourceBoundary")}</span>
                  </Switch>
                )}
                {isResource && (
                  <p className="text-xs text-default-500">
                    {t("pathMark.resource.isResourceBoundary.description")}
                  </p>
                )}
                <Switch
                  isSelected={enableExpiration}
                  size="sm"
                  onValueChange={(value) => {
                    setEnableExpiration(value);
                    if (value && expiresInSeconds <= 0)
                      setExpiresInSeconds(DEFAULT_EXPIRES_IN_SECONDS);
                  }}
                >
                  {t("pathMarkConfig.label.scheduledSync")}
                </Switch>
                <p className="text-xs leading-relaxed text-default-500">
                  {t("pathMarkConfig.tip.expirationDescription")}
                </p>
                {enableExpiration && (
                  <DurationInput
                    minValue={60}
                    size="sm"
                    value={expiresInSeconds}
                    onChange={setExpiresInSeconds}
                  />
                )}
              </div>
            </details>
          </div>
          <aside className="min-w-0 lg:sticky lg:top-0">
            <section className="bk-rule-panel rounded-2xl border border-divider bg-content1 p-4">
              <GuidedPreview
                {...preview}
                config={config}
                error={
                  !hasValidValueExtractor ? t("pathMarkConfig.value.fixValidation") : preview.error
                }
                groups={groupState.groups}
                markType={markType}
                rootPath={paths[0]}
                sampleSlot={sampleSlot}
                t={t}
                onApply={applySample}
                onPickingChange={setPicking}
              />
            </section>
            {existingResource &&
              !parallel &&
              !picking &&
              preview.error !== "pathMarkGuide.invalidRegex" && (
                <section className="bk-rule-panel mt-3 rounded-xl border border-default-200 bg-content1 p-4">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold">{t("resourceRule.impact")}</h3>
                    <HelpCenterButton concept="old" topic="localResourceHelp" />
                  </div>
                  {impact.error ? (
                    <Button size="sm" variant="flat" onPress={impact.retry}>
                      {t("resourceRule.retry")}
                    </Button>
                  ) : !impact.data ? (
                    <p className="text-sm" role="status">
                      {t("resourceRule.loading")}
                    </p>
                  ) : (
                    <>
                      <p className="mt-2 text-sm">
                        {t(
                          impact.data.coverageKnown
                            ? "resourceRule.retired"
                            : "resourceRule.coverageUnknown",
                          { count: impact.data.retired.length },
                        )}
                      </p>
                      {impact.data.retired.length > 0 && (
                        <>
                          <p className="my-2 text-xs text-default-600">
                            {t("resourceRule.keepHint")}
                          </p>
                          <div className="max-h-64 space-y-1 overflow-auto">
                            {impact.data.retired.map((row) => (
                              <Checkbox
                                key={row.id}
                                isDisabled={row.protected}
                                isSelected={ids.includes(row.id)}
                                size="sm"
                                onValueChange={(checked) =>
                                  setSelection({
                                    revision: impact.data!.revision,
                                    ids: checked
                                      ? [...ids, row.id]
                                      : ids.filter((id) => id !== row.id),
                                  })
                                }
                              >
                                <span className="break-all">{row.path}</span>
                                {row.protected && (
                                  <span className="ml-2 text-xs">
                                    {t("resourceRule.protected")}
                                  </span>
                                )}
                              </Checkbox>
                            ))}
                          </div>
                        </>
                      )}
                    </>
                  )}
                </section>
              )}
          </aside>
        </div>
      </div>
    </Modal>
  );
};

export default MarkConfigModal;
