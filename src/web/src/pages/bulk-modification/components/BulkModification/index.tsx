"use client";

import type {
  BulkModificationProcess,
  BulkModificationScopePreferenceConfig,
  BulkModificationVariable,
} from "@/pages/bulk-modification/components/BulkModification/models";
import type { ReactNode } from "react";
import type { SearchCriteria } from "@/components/ResourceFilter";

import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { AiOutlineArrowDown } from "react-icons/ai";

import Variables from "./Variables";
import Processes from "./Processes";
import ScopePreferences from "./ScopePreferences";

import { Button, Input, Modal, Switch } from "@/components/bakaui";
import { ResourceFilterController } from "@/components/ResourceFilter";
import BApi from "@/sdk/BApi";
import { trackAnalyticsEvent } from "@/services/Analytics";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import DiffsModal from "@/pages/bulk-modification/components/BulkModification/DiffsModal";
import ResourcesModal from "@/components/ResourcesModal";
import { FilterDisplayMode } from "@/sdk/constants";

export type BulkModification = {
  id: number;
  name: string;
  isActive: boolean;
  createdAt: string;
  variables?: BulkModificationVariable[];
  search?: SearchCriteria;
  processes?: BulkModificationProcess[];
  scopePreferenceConfigs?: BulkModificationScopePreferenceConfig[];
  deleteResources?: boolean;
  deleteFiles?: boolean;
  filteredResourceIds?: number[];
  appliedAt?: string;
  resourceDiffCount: number;
};

type Props = {
  bm: BulkModification;
  onChange: (bm: BulkModification) => any;
};

type BlockKey =
  | "Filters"
  | "Variables"
  | "Processes"
  | "ScopePreferences"
  | "Changes"
  | "FinalStep";

interface BlockConfig {
  key: BlockKey;
  i18nKey: string;
  tipKey?: string;
  stepNumber: number;
}

const BlockConfigs: BlockConfig[] = [
  {
    key: "Filters",
    i18nKey: "bulkModification.block.filters",
    tipKey: "bulkModification.tip.filters",
    stepNumber: 1,
  },
  {
    key: "Variables",
    i18nKey: "bulkModification.block.variables",
    tipKey: "bulkModification.tip.variables",
    stepNumber: 2,
  },
  {
    key: "Processes",
    i18nKey: "bulkModification.block.processes",
    tipKey: "bulkModification.tip.processes",
    stepNumber: 3,
  },
  {
    key: "ScopePreferences",
    i18nKey: "bulkModification.block.scopePreferences",
    tipKey: "bulkModification.tip.scopePreferences",
    stepNumber: 4,
  },
  {
    key: "Changes",
    i18nKey: "bulkModification.block.changes",
    tipKey: "bulkModification.tip.changes",
    stepNumber: 5,
  },
  { key: "FinalStep", i18nKey: "bulkModification.block.finalStep", stepNumber: 6 },
];

const ConfirmBulkDeleteBody = ({
  count,
  deleteFiles,
  resourceIds,
  onConfirmTextChange,
  onPreviewResources,
}: {
  count: number;
  deleteFiles: boolean;
  resourceIds: number[];
  onConfirmTextChange?: (text: string) => void;
  onPreviewResources: () => void;
}) => {
  const { t } = useTranslation();
  const [confirmText, setConfirmText] = useState("");

  return (
    <div className="flex flex-col gap-3">
      <div
        className={
          deleteFiles
            ? "rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-danger"
            : "rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning-700 dark:text-warning"
        }
      >
        {deleteFiles
          ? t<string>("bulkModification.confirm.deleteFilesWarning", { count })
          : t<string>("bulkModification.confirm.deleteResourcesOnlyWarning", { count })}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-default-500">
          {t<string>("bulkModification.confirm.affectedCount", { count })}
        </span>
        {resourceIds.length > 0 && (
          <Button size="sm" variant="flat" onPress={onPreviewResources}>
            {t<string>("bulkModification.action.viewDeleteTargets", { count })}
          </Button>
        )}
      </div>
      {deleteFiles && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs text-default-600">
            {t<string>("bulkModification.confirm.typeDeletePrompt", { phrase: "DELETE" })}
          </p>
          <Input
            aria-label={t<string>("bulkModification.confirm.typeDeletePrompt", {
              phrase: "DELETE",
            })}
            placeholder="DELETE"
            size="sm"
            value={confirmText}
            onValueChange={(v) => {
              setConfirmText(v);
              onConfirmTextChange?.(v);
            }}
          />
        </div>
      )}
    </div>
  );
};

const BulkModification = ({ bm, onChange }: Props) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const [calculatingDiffs, setCalculatingDiffs] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [advancedMode, setAdvancedMode] = useState(
    () => (bm.variables?.length ?? 0) > 0 || (bm.scopePreferenceConfigs?.length ?? 0) > 0,
  );
  const visibleBlocks = advancedMode
    ? BlockConfigs
    : BlockConfigs.filter((c) => c.key !== "Variables" && c.key !== "ScopePreferences");

  const reload = useCallback(async () => {
    const r = await BApi.bulkModification.getBulkModification(bm.id);

    onChange(r.data!);
  }, [onChange, bm.id]);

  const renderBlockContent = (blockKey: BlockKey): ReactNode => {
    switch (blockKey) {
      case "Filters":
        return (
          <div className="flex flex-col gap-3">
            <ResourceFilterController
              showRecentFilters
              showTags
              autoCreateMediaLibraryFilter={true}
              defaultFilterDisplayMode={FilterDisplayMode.Simple}
              filterLayout="vertical"
              group={bm.search?.group}
              tags={bm.search?.tags}
              onGroupChange={(group) => {
                const updatedSearch = { ...bm.search, group };

                // 更新父组件状态（立即更新 UI）
                onChange({ ...bm, search: updatedSearch });
                // 保存到服务器（不 reload，避免服务器返回的不完整数据覆盖本地状态）
                BApi.bulkModification.patchBulkModification(bm.id, {
                  search: {
                    group: group,
                    tags: bm.search?.tags,
                    page: 1,
                    pageSize: 0,
                  },
                });
              }}
              onTagsChange={(tags) => {
                const updatedSearch = { ...bm.search, tags };

                // 更新父组件状态（立即更新 UI）
                onChange({ ...bm, search: updatedSearch });
                // 保存到服务器
                BApi.bulkModification.patchBulkModification(bm.id, {
                  search: {
                    group: bm.search?.group,
                    tags: tags,
                    page: 1,
                    pageSize: 0,
                  },
                });
              }}
            />
            <div className="flex items-center gap-2">
              <Button
                color="primary"
                isLoading={filtering}
                size="sm"
                variant="ghost"
                onPress={() => {
                  setFiltering(true);
                  BApi.bulkModification
                    .filterResourcesInBulkModification(bm.id)
                    .then(() => {
                      reload();
                    })
                    .finally(() => {
                      setFiltering(false);
                    });
                }}
              >
                {t<string>(
                  bm.filteredResourceIds
                    ? "bulkModification.action.refilter"
                    : "bulkModification.action.filter",
                )}
              </Button>
              {bm.filteredResourceIds && bm.filteredResourceIds.length > 0 && (
                <Button
                  color="success"
                  size="sm"
                  variant="flat"
                  onPress={() => {
                    createPortal(ResourcesModal, {
                      resourceIds: bm.filteredResourceIds!,
                    });
                  }}
                >
                  {t<string>("bulkModification.action.viewFilteredResources", {
                    count: bm.filteredResourceIds.length,
                  })}
                </Button>
              )}
              {bm.filteredResourceIds && bm.filteredResourceIds.length === 0 && (
                <span className="text-sm text-warning">
                  {t<string>("bulkModification.filter.noResults")}
                </span>
              )}
            </div>
          </div>
        );

      case "Variables":
        return (
          <Variables
            disabled={bm.deleteResources}
            variables={bm.variables}
            onChange={(vs) => {
              // Update local state immediately (avoid reload to prevent losing local data)
              onChange({ ...bm, variables: vs });
              // Save to server (don't reload to avoid server's incomplete data overwriting local state)
              BApi.bulkModification.patchBulkModification(bm.id, {
                variables: vs.map((v) => ({
                  ...v,
                  preprocesses: JSON.stringify(v.preprocesses),
                })),
              });
            }}
          />
        );

      case "Processes":
        return (
          <Processes
            deleteFiles={bm.deleteFiles}
            deleteResources={bm.deleteResources}
            processes={bm.processes}
            variables={bm.variables}
            onChange={(ps) => {
              // Update local state immediately (avoid reload to prevent losing local data)
              onChange({ ...bm, processes: ps });
              // Save to server (don't reload to avoid server's incomplete data overwriting local state)
              BApi.bulkModification.patchBulkModification(bm.id, {
                processes: ps.map((v) => ({
                  ...v,
                  steps: JSON.stringify(v.steps),
                })),
              });
            }}
            onDeleteResourcesChange={(deleteResources, deleteFiles) => {
              onChange({ ...bm, deleteResources, deleteFiles });
              BApi.bulkModification.patchBulkModification(bm.id, {
                deleteResources,
                deleteFiles,
              });
            }}
          />
        );

      case "ScopePreferences":
        return (
          <ScopePreferences
            configs={bm.scopePreferenceConfigs}
            disabled={bm.deleteResources}
            onChange={(cs) => {
              onChange({ ...bm, scopePreferenceConfigs: cs });
              BApi.bulkModification.patchBulkModification(bm.id, {
                scopePreferenceConfigs: cs.map((c) => ({
                  resourceId: 0,
                  propertyPool: c.propertyPool,
                  propertyId: c.propertyId,
                  priorities: c.priorities,
                })),
              });
            }}
          />
        );

      case "Changes":
        if (bm.deleteResources) {
          const targetCount = bm.filteredResourceIds?.length ?? 0;

          return (
            <div className="flex flex-col gap-2">
              {targetCount > 0 ? (
                <>
                  <div
                    className={
                      bm.deleteFiles
                        ? "rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger"
                        : "rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning-700 dark:text-warning"
                    }
                  >
                    {bm.deleteFiles
                      ? t<string>("bulkModification.diff.filesWillBeDeleted", {
                          count: targetCount,
                        })
                      : t<string>("bulkModification.diff.resourcesOnlyWillBeDeleted", {
                          count: targetCount,
                        })}
                  </div>
                  <div>
                    <Button
                      color={bm.deleteFiles ? "danger" : "warning"}
                      size="sm"
                      variant="flat"
                      onPress={() => {
                        createPortal(ResourcesModal, {
                          resourceIds: bm.filteredResourceIds!,
                        });
                      }}
                    >
                      {t<string>("bulkModification.action.viewDeleteTargets", {
                        count: targetCount,
                      })}
                    </Button>
                  </div>
                </>
              ) : (
                <div className="text-sm text-default-400">
                  {t<string>("bulkModification.tip.filters")}
                </div>
              )}
            </div>
          );
        }

        return (
          <div className="flex items-center gap-2">
            <Button
              color="primary"
              isLoading={calculatingDiffs}
              size="sm"
              variant="bordered"
              onPress={() => {
                trackAnalyticsEvent("feature_invoked", { feature_id: "bulk_modification" });
                setCalculatingDiffs(true);
                BApi.bulkModification
                  .previewBulkModification(bm.id)
                  .then((result) => {
                    trackAnalyticsEvent("feature_previewed", {
                      feature_id: "bulk_modification",
                      outcome: result.code ? "failed" : "success",
                    });
                    reload();
                  })
                  .finally(() => {
                    setCalculatingDiffs(false);
                  });
              }}
            >
              {t<string>("bulkModification.action.calculate")}
            </Button>
            {bm.resourceDiffCount > 0 && (
              <Button
                color="primary"
                size="sm"
                variant="light"
                onPress={() => {
                  createPortal(DiffsModal, {
                    bmId: bm.id,
                  });
                }}
              >
                {t<string>("bulkModification.action.checkDiffs", {
                  count: bm.resourceDiffCount,
                })}
              </Button>
            )}
          </div>
        );

      case "FinalStep": {
        const deleteTargetCount = bm.filteredResourceIds?.length ?? 0;

        return (
          <div className="flex items-center gap-2">
            <Button
              color={bm.deleteResources ? "danger" : "primary"}
              isDisabled={
                bm.deleteResources
                  ? deleteTargetCount === 0
                  : (!bm.scopePreferenceConfigs || bm.scopePreferenceConfigs.length === 0) &&
                    (!bm.processes || bm.processes.length === 0 || bm.resourceDiffCount === 0)
              }
              size="sm"
              onPress={() => {
                if (bm.deleteResources) {
                  let typedPhrase = "";

                  createPortal(Modal, {
                    defaultVisible: true,
                    useNextActions: true,
                    title: bm.deleteFiles
                      ? t<string>("bulkModification.confirm.deleteFilesTitle", {
                          count: deleteTargetCount,
                        })
                      : t<string>("bulkModification.confirm.deleteResourcesTitle", {
                          count: deleteTargetCount,
                        }),
                    children: (
                      <ConfirmBulkDeleteBody
                        count={deleteTargetCount}
                        deleteFiles={!!bm.deleteFiles}
                        resourceIds={bm.filteredResourceIds ?? []}
                        onConfirmTextChange={(text) => {
                          typedPhrase = text;
                        }}
                        onPreviewResources={() => {
                          createPortal(ResourcesModal, {
                            resourceIds: bm.filteredResourceIds ?? [],
                          });
                        }}
                      />
                    ),
                    footer: {
                      actions: ["ok", "cancel"],
                      okProps: {
                        color: "danger",
                        children: bm.deleteFiles
                          ? t<string>("bulkModification.action.confirmDeleteFiles", {
                              count: deleteTargetCount,
                            })
                          : t<string>("bulkModification.action.confirmDeleteResources", {
                              count: deleteTargetCount,
                            }),
                      },
                    },
                    onOk: async () => {
                      if (bm.deleteFiles && typedPhrase.trim().toUpperCase() !== "DELETE") {
                        return false;
                      }
                      await BApi.bulkModification.applyBulkModification(bm.id);
                      reload();
                    },
                  });

                  return;
                }

                createPortal(Modal, {
                  defaultVisible: true,
                  title: t<string>("bulkModification.action.apply"),
                  children: t<string>("bulkModification.confirm.apply"),
                  onOk: async () => {
                    await BApi.bulkModification.applyBulkModification(bm.id);
                    reload();
                  },
                });
              }}
            >
              {bm.deleteResources
                ? bm.deleteFiles
                  ? t<string>("bulkModification.action.confirmDeleteFiles", {
                      count: deleteTargetCount,
                    })
                  : t<string>("bulkModification.action.confirmDeleteResources", {
                      count: deleteTargetCount,
                    })
                : t<string>("bulkModification.action.applyChanges")}
            </Button>
            {bm.appliedAt && !bm.deleteResources && (
              <Button
                color="warning"
                size="sm"
                variant="flat"
                onPress={() => {
                  createPortal(Modal, {
                    defaultVisible: true,
                    title: t<string>("bulkModification.action.revert"),
                    children: t<string>("bulkModification.confirm.revert"),
                    onOk: async () => {
                      await BApi.bulkModification.revertBulkModification(bm.id);
                      reload();
                    },
                  });
                }}
              >
                {t<string>("bulkModification.action.revertChanges")}
              </Button>
            )}
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-xs text-default-500">
          {t<string>(
            advancedMode
              ? "bulkModification.mode.advancedHint"
              : "bulkModification.mode.simpleHint",
          )}
        </span>
        <Switch isSelected={advancedMode} size="sm" onValueChange={setAdvancedMode}>
          <span className="text-xs">{t<string>("bulkModification.mode.advancedToggle")}</span>
        </Switch>
      </div>
      {visibleBlocks.map((config, i) => (
        <div
          key={config.key}
          className="flex items-stretch gap-4 p-3 rounded-lg bg-default-50 hover:bg-default-100 transition-colors"
        >
          {/* Step indicator column */}
          <div className="flex flex-col items-center justify-between">
            {/* Step number at top */}
            <div className="w-7 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-medium">
              {i + 1}
            </div>
            {/* Arrow at bottom */}
            {i < visibleBlocks.length - 1 && (
              <AiOutlineArrowDown className="text-default-300 text-lg mt-2" />
            )}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            {/* Header with description */}
            <div className="mb-2">
              <span className="font-medium text-sm">{t<string>(config.i18nKey)}</span>
              {config.tipKey && (
                <p className="text-xs text-default-400 mt-0.5">{t<string>(config.tipKey)}</p>
              )}
            </div>

            {/* Block content */}
            <div className="text-sm">{renderBlockContent(config.key)}</div>
          </div>
        </div>
      ))}
    </div>
  );
};

BulkModification.displayName = "BulkModification";

export default BulkModification;
