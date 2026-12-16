"use client";

import type { ReactNode } from "react";
import type { BakabaseAbstractionsModelsDomainPathMark } from "@/sdk/Api";
import type { MarkConfigModalProps } from "./types";

import { useState, useCallback } from "react";
import { Trans, useTranslation } from "react-i18next";
import { SaveOutlined, SyncOutlined } from "@ant-design/icons";

import {
  parseMarkConfig,
  buildConfigJson,
  hasValidValueExtractor as hasValidValueExtractorConfig,
} from "./utils";
import ResourceMarkConfig from "./components/ResourceMarkConfig";
import PropertyMarkConfig from "./components/PropertyMarkConfig";
import MediaLibraryMarkConfig from "./components/MediaLibraryMarkConfig";
import MatchModeSelector from "./components/MatchModeSelector";
import PreviewResults from "./components/PreviewResults";
import { useResourceMarkImpact } from "./hooks/useResourceMarkImpact";
import { usePreview } from "./hooks/usePreview";

import { PathMarkType, PathMarkApplyScope } from "@/sdk/constants";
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
import DeletePathMarkModal from "../DeletePathMarkModal";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import BApi from "@/sdk/BApi";

const DEFAULT_EXPIRES_IN_SECONDS = 3600;

const ConfigSection = ({
  number,
  title,
  description,
  children,
}: {
  number: string;
  title: string;
  description?: string;
  children: ReactNode;
}) => (
  <section className="rounded-2xl border border-default-200 bg-content1 p-4 sm:p-5">
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-xs font-semibold text-primary-600">
        {number}
      </span>
      <div>
        <h3 className="text-sm font-semibold text-default-800">{title}</h3>
        {description && (
          <p className="mt-1 text-xs leading-relaxed text-default-500">{description}</p>
        )}
      </div>
    </div>
    {children}
  </section>
);

const MarkConfigModal = ({
  mark,
  markType,
  rootPath,
  rootPaths,
  onSave,
  onResourceChangeSaved,
  onDestroyed,
}: MarkConfigModalProps) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [config, setConfig] = useState(() => {
    const initial = parseMarkConfig(mark?.configJson, markType);

    if (!mark && markType === PathMarkType.MediaLibrary)
      initial.applyScope = PathMarkApplyScope.MatchedAndSubdirectories;

    return initial;
  });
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
  const canSave =
    !config.unreadable &&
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
          const res = await BApi.pathMark.addPathMark({
            ...newMark,
            path: mark.path,
          } as BakabaseAbstractionsModelsDomainPathMark, { showErrorToast: false });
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

  const updateConfig = useCallback((updates: Partial<typeof config>) => {
    setConfig((prev) => ({ ...prev, ...updates }));
  }, []);

  return (
    <Modal
      defaultVisible
      keepOpenOnFalse
      classNames={{
        header: "border-b border-default-200",
        footer: "border-t border-default-200",
        body: "bg-default-50/60",
      }}
      footer={{
        actions: ["cancel", "ok"],
        okProps: {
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
          <p className="mb-3 text-sm text-danger" role="alert">{t("pathMarkConfig.error.unreadableRule")}</p>
        )}
        {existingResource && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              aria-pressed={!parallel}
              color={!parallel ? "primary" : "default"}
              variant="flat"
              onPress={() => setParallel(false)}
            >
              {t("resourceRule.edit")}
            </Button>
            <Button
              size="sm"
              aria-pressed={parallel}
              color={parallel ? "primary" : "default"}
              variant="flat"
              onPress={() => setParallel(true)}
            >
              {t("resourceRule.parallel")}
            </Button>
            <Button
              size="sm"
              color="danger"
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
        {isResource && !mark && (
          <p className="mb-3 text-sm text-default-600">{t("resourceRule.parallelHint")}</p>
        )}
        <div className="mb-4 rounded-xl border border-default-200 bg-content1 px-4 py-3">
          <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-default-400">
            {t("pathMarkConfig.layout.markPath")}
          </div>
          <div className="max-h-20 overflow-y-auto">
            {paths.map((path) => (
              <div key={path} className="break-all font-mono text-xs text-default-700">
                {path}
              </div>
            ))}
          </div>
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,.88fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <ConfigSection
              description={t(
                isResource
                  ? "pathMark.resource.explanation"
                  : "pathMarkConfig.layout.matchDescription",
              )}
              number="01"
              title={t("pathMarkConfig.layout.matchTitle")}
            >
              <div className="flex flex-col gap-4">
                <MatchModeSelector
                  config={config}
                  markType={markType}
                  t={t}
                  updateConfig={updateConfig}
                />
              </div>
            </ConfigSection>
            <ConfigSection
              description={t(
                isResource
                  ? "pathMarkConfig.layout.filtersDescription"
                  : "pathMarkConfig.layout.valueDescription",
              )}
              number="02"
              title={t(
                isResource
                  ? "pathMarkConfig.label.resourceFilters"
                  : "pathMarkConfig.layout.valueTitle",
              )}
            >
              {isResource ? (
                <ResourceMarkConfig config={config} t={t} updateConfig={updateConfig} />
              ) : markType === PathMarkType.Property ? (
                <PropertyMarkConfig config={config} t={t} updateConfig={updateConfig} />
              ) : (
                <MediaLibraryMarkConfig config={config} t={t} updateConfig={updateConfig} />
              )}
            </ConfigSection>
            <details className="rounded-2xl border border-default-200 bg-content1 p-4">
              <summary className="cursor-pointer text-sm font-medium text-default-600">
                {t("pathMarkConfig.layout.advanced")}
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
            <ConfigSection
              description={t(
                isResource
                  ? "pathMarkConfig.layout.resourcePreviewDescription"
                  : "pathMarkConfig.layout.valuePreviewDescription",
              )}
              number="03"
              title={t("pathMarkConfig.layout.previewTitle")}
            >
              <PreviewResults
                {...preview}
                error={
                  !hasValidValueExtractor ? t("pathMarkConfig.value.fixValidation") : preview.error
                }
                markType={markType}
                t={t}
              />
            </ConfigSection>
            {existingResource && !parallel && (
              <section className="mt-3 rounded-xl border border-default-200 bg-content1 p-4">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold">{t("resourceRule.impact")}</h3>
                  <HelpCenterButton topic="localResourceHelp" concept="old" />
                </div>
                {impact.error ? (
                  <Button size="sm" variant="flat" onPress={impact.retry}>
                    {t("resourceRule.retry")}
                  </Button>
                ) : !impact.data ? (
                  <p role="status" className="text-sm">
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
                              size="sm"
                              isDisabled={row.protected}
                              isSelected={ids.includes(row.id)}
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
                                <span className="ml-2 text-xs">{t("resourceRule.protected")}</span>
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
