import "@/pages/toolPages.css";
import WorkflowIntegrationHint from "@/components/Workflow/WorkflowIntegrationHint";
("use client");

import type { components } from "@/sdk/BApi2";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Drawer, DrawerBody, DrawerContent, DrawerHeader } from "@heroui/react";
import {
  AiOutlineBranches,
  AiOutlineDownload,
  AiOutlineEllipsis,
  AiOutlineFilter,
  AiOutlineFolderOpen,
  AiOutlinePlusCircle,
  AiOutlineSetting,
  AiOutlineDelete,
  AiOutlineLink,
} from "react-icons/ai";

import InboxDrawer from "./components/InboxDrawer";
import AcquisitionRow from "./components/AcquisitionRow";
import StartAcquisitionModal from "./components/StartAcquisitionModal";
import AcquisitionSettingsModal from "./components/AcquisitionSettingsModal";
import AcquisitionThroughput from "./components/throughput";
import AcquisitionReserveSetting from "./components/AcquisitionReserveSetting";
import AcquisitionAttentionFilters from "./components/AcquisitionAttentionFilters";
import AcquisitionTaskSearch from "./components/AcquisitionTaskSearch";
import DeletedAcquisitionTasksModal from "./components/DeletedAcquisitionTasksModal";
import DeleteAcquisitionTasksModal from "./components/DeleteAcquisitionTasksModal";
import AcquisitionContinueModal from "./components/AcquisitionContinueModal";
import AcquisitionSelectionButtons from "./components/AcquisitionSelectionButtons";
import { acquisitionActionLimits, acquisitionSelectionLimit } from "./acquisitionSelection";
import { normalizeAcquisitionFilters, type AcquisitionFilterSelection } from "./acquisitionFilters";
import {
  readAcquisitionListPreferences,
  writeAcquisitionListPreferences,
  type AcquisitionListPreferences,
} from "./listPreferences";
import AcquisitionDownloadDestinationModal from "./components/AcquisitionDownloadDestinationModal";
import AcquisitionStorageMaintenanceModal from "./components/AcquisitionStorageMaintenanceModal";
import useAcquisitionTasks from "./useAcquisitionTasks";
import RecipeCatalog from "./components/RecipeCatalog";
import AcquisitionStageFilters from "./components/AcquisitionStageFilters";
import AcquisitionDownloadSourceFilter from "./components/AcquisitionDownloadSourceFilter";
import AcquisitionRuntimeCapabilityFilters from "./components/AcquisitionRuntimeCapabilityFilters";
import { acquisitionDownloadSourceLabel } from "./downloadSourceFilter";
import SourceAvailabilityReviewModal from "@/components/SourceAvailability/SourceAvailabilityReviewModal";

import BApi from "@/sdk/BApi";
import { useManagedSummaries } from "@/features/management/useManagedSummaries";
import { useCatalogDeviceScope } from "@/features/management/catalogDeviceScope";
import { CatalogSourceStatus, catalogItemKey } from "@/features/management/ownedCatalog";
import DeviceDot from "@/features/management/DeviceDot";
import { summaryMatches, summaryStage, type SyncedTask } from "./mixedAcquisitionList";
import SyncedTaskRow from "./components/SyncedTaskRow";
import { HelpCenterButton } from "@/components/HelpCenter";
import { Button, Badge, Pagination, Popover, Select, Spinner, Tooltip } from "@/components/bakaui";
import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button as ToolButton, Checkbox } from "@/components/bakaui-next/base";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import PlanTaskRow from "@/components/Acquire/PlanTask/PlanTaskRow";
import PlanTaskDetailModal from "@/components/Acquire/PlanTask/PlanTaskDetailModal";
import type { PlanTask } from "@/components/Acquire/PlanTask/models";
import useRuntimeOverviews from "@/components/Acquire/PlanTask/useRuntimeOverviews";
import LegacyTaskDetailModal from "./components/LegacyTaskDetailModal";
import { acquisitionStages, type AcquisitionStageFilter } from "@/components/Acquire/taskStage";

export type AcquisitionTaskVm =
  components["schemas"]["Bakabase.Modules.Acquisition.Abstractions.Models.Domain.AcquisitionTask"];
export type AcquisitionRecipeVm =
  components["schemas"]["Bakabase.Modules.Acquisition.Abstractions.Services.AcquisitionRecipeSummary"];

const AcquisitionPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const summaries = useManagedSummaries<SyncedTask>("acquisitionTaskSummaries");
  const localOwner = summaries.sources.find((source) => source.isLocal);
  const localOwnerMark = localOwner && <DeviceDot isSource name={localOwner.name} serverId={localOwner.serverId} />;
  const scope = useCatalogDeviceScope(summaries.sources);
  const remote = summaries.groups.filter(group => scope.matches(group.owner)).flatMap(group =>
    group.data.map(task => ({ task, owner: group.owner, canEdit: group.canEdit })),
  );
  const currentRemote = new Map(remote.map(item => [catalogItemKey({ id: item.task.id, owner: item.owner }), item]));
  const { createPortal } = useBakabaseContext();

  const [recipes, setRecipes] = useState<AcquisitionRecipeVm[]>([]);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem("acquisition-advanced-filters-open") === "1";
    } catch {
      return false;
    }
  });
  const toggleAdvancedFilters = () => {
    setAdvancedFiltersOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("acquisition-advanced-filters-open", next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [initialPreferences] = useState(() => {
    const saved = readAcquisitionListPreferences();
    const requested = searchParams.get("stage");
    return ["all", ...acquisitionStages].includes(requested ?? "")
      ? { ...saved, stage: requested as AcquisitionStageFilter, attentionTags: [], facts: [] }
      : saved;
  });
  const [stage, setStage] = useState<AcquisitionStageFilter>(initialPreferences.stage);
  const [downloadSource, setDownloadSource] = useState(initialPreferences.downloadSource);
  const [capabilityId, setCapabilityId] = useState(initialPreferences.capabilityId);
  const [executionState, setExecutionState] = useState(initialPreferences.executionState);
  const [keyword, setKeyword] = useState(initialPreferences.keyword);
  const [searchKeyword, setSearchKeyword] = useState(initialPreferences.keyword.trim());
  const [filters, setFilters] = useState<AcquisitionFilterSelection>({
    attentionTags: initialPreferences.attentionTags,
    facts: initialPreferences.facts,
  });
  const filtersKey = JSON.stringify(filters);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<AcquisitionListPreferences["sort"]>(initialPreferences.sort);
  const [selectedTaskIds, setSelectedTaskIds] = useState(new Set<number>());
  const openedTask = useRef<string>();
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const filterPending = keyword.trim() !== searchKeyword;
  const query = {
    keyword: searchKeyword,
    ...(downloadSource ? { downloadSource } : {}),
    ...(capabilityId ? { capabilityId } : {}),
    ...(executionState ? { executionState } : {}),
    stage,
    ...filters,
    page,
    pageSize: 24,
    sort,
  };
  const {
    data,
    list,
    stageCounts: localStageCounts,
    downloadSourceCounts: localDownloadSourceCounts,
    attentionCounts,
    factCounts,
    runtimeCapabilityCounts,
    runtimeExecutionStateCounts,
    runtimeCapabilities,
    taskRuntimeFacets,
    queueTaskCount,
    loading,
    failed: loadFailed,
    refresh: load,
  } = useAcquisitionTasks(query, filterPending, remote, scope.canCreateLocally);
  const remoteSourceCount = remote.filter(({ task }) => summaryMatches(task, { ...query, downloadSource: undefined })).length;
  const downloadSourceCounts = localDownloadSourceCounts && remoteSourceCount
    ? { ...localDownloadSourceCounts, all: (localDownloadSourceCounts.all ?? 0) + remoteSourceCount }
    : localDownloadSourceCounts;
  const stageCounts = localStageCounts ? { ...localStageCounts } : remote.length ? {} as Record<string, number> : undefined;
  if (stageCounts) for (const { task } of remote) {
    const taskStage = summaryStage(task);
    if (taskStage === "cancelled") continue;
    stageCounts.all = (stageCounts.all ?? 0) + 1;
    if (taskStage) stageCounts[taskStage] = (stageCounts[taskStage] ?? 0) + 1;
  }
  const tasks = (data?.items ?? []) as PlanTask[];
  const checkableIds = data?.checkableTaskIds ?? [];
  const filteredIds = data?.filteredTaskIds ?? [];
  // A same-query poll preserves the accepted rows. Toggling HeroUI's disabled
  // appearance every five seconds makes checked boxes flash and interrupts clicks.
  // Local selection can remain editable; execution gets its own fixed-ID preview.
  // A new scope has no data, and a failed refresh remains protected until reloaded.
  const selectionDisabled = !data || loadFailed || filterPending;
  const runtimeCapabilityLabel = capabilityId
    ? Object.values(taskRuntimeFacets ?? {}).find((facet) => facet.capabilityId === capabilityId)?.capabilityName || capabilityId
    : undefined;
  const scopeLabel = [
    t(`acquisition.stage.${stage}`),
    downloadSource && acquisitionDownloadSourceLabel(downloadSource, t),
    runtimeCapabilityLabel,
    executionState && t(`acquisition.runtime.executionState.${executionState}`, { defaultValue: executionState }),
    ...filters.attentionTags.map((tag) => t(`acquisition.attention.tag.${tag}`)),
    ...filters.facts.map((fact) => t(`acquisition.filters.fact.${fact}`)),
    filters.attentionTags.length + filters.facts.length > 1 && t("acquisition.filters.matchAll"),
    searchKeyword,
  ]
    .filter(Boolean)
    .join(" · ");

  useEffect(() => {
    if (keyword.trim() === searchKeyword) return;
    const timer = setTimeout(() => {
      setSearchKeyword(keyword.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [keyword, searchKeyword]);
  useEffect(() => {
    if (!scope.canCreateLocally) return;
    writeAcquisitionListPreferences({
      stage,
      keyword: searchKeyword,
      downloadSource,
      capabilityId,
      executionState,
      sort,
      ...filters,
    });
  }, [stage, searchKeyword, downloadSource, capabilityId, executionState, sort, filtersKey, scope.canCreateLocally]);
  const selectionScope = JSON.stringify([searchParams.get("serverId"), searchParams.get("libraryEpoch")]);
  // Pagination and sorting preserve the explicit selection; changing its scope does not.
  useEffect(() => {
    setSelectedTaskIds(new Set());
  }, [stage, downloadSource, capabilityId, executionState, filtersKey, searchKeyword, selectionScope]);
  useEffect(() => {
    if (!data || loading || loadFailed || data.taskIdsTruncated) return;
    const current = new Set(data.filteredTaskIds ?? []);
    setSelectedTaskIds((previous) => {
      const next = new Set([...previous].filter((id) => current.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [data, loading, loadFailed]);
  useEffect(() => {
    const requested = searchParams.get("stage");
    if (["all", ...acquisitionStages].includes(requested ?? "")) {
      setStage(requested as AcquisitionStageFilter);
      setCapabilityId(undefined);
      setExecutionState(undefined);
      setFilters({ attentionTags: [], facts: [] });
      setPage(1);
    }
  }, [searchParams]);
  useEffect(() => {
    let current = true;
    if (!scope.canCreateLocally) return;
    void BApi.acquisition
      .getAcquisitionRecipes()
      .then((result) => {
        if (current && !result.code) setRecipes(result.data ?? []);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [scope.canCreateLocally]);

  const openTask = useCallback(
    (task: PlanTask) => {
      if (task.builderId) createPortal(PlanTaskDetailModal, { taskId: task.id, onChanged: load });
      else
        createPortal(LegacyTaskDetailModal, {
          taskId: task.id,
          recipes,
          onChanged: load,
          onEditRecipe: (id: number) => navigate(`/workflows/editor?id=${id}`),
        });
    },
    [createPortal, load, navigate, recipes],
  );
  const openTaskById = useCallback(
    (id: number) => {
      void BApi.acquisition
        .getAcquisition(id, { sensitiveResponse: true, showErrorToast: false })
        .then((result) => {
          if (!result.code && result.data) openTask(result.data as PlanTask);
        })
        .catch(() => {});
    },
    [openTask],
  );

  useEffect(() => {
    const taskId = searchParams.get("taskId");
    if (!scope.canCreateLocally || !taskId || !/^\d+$/.test(taskId) || Number(taskId) <= 0 || openedTask.current === taskId)
      return;
    // A deep link may refer to a task outside this page, or to retained cancelled history.
    let current = true;
    void BApi.acquisition
      .getAcquisition(Number(taskId), { sensitiveResponse: true })
      .then((result) => {
        if (current && !result.code && result.data) {
          openedTask.current = taskId;
          openTask(result.data as PlanTask);
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [searchParams, openTask, scope.canCreateLocally]);

  const pageCount = Math.max(1, Math.ceil((list?.total ?? 0) / 24));
  const currentPage = list?.page ?? page;
  const visibleTasks = tasks;
  const visibleTaskIds = visibleTasks.map((task) => task.id);
  const selectedOnPage = visibleTaskIds.filter((id) => selectedTaskIds.has(id)).length;
  const pageSelectionExceedsLimit =
    selectedTaskIds.size + visibleTaskIds.length - selectedOnPage > acquisitionSelectionLimit;
  const changePageSelection = (checked: boolean) => {
    if (selectionDisabled || (checked && pageSelectionExceedsLimit)) return;
    setSelectedTaskIds((previous) => {
      const next = new Set(previous);
      for (const id of visibleTaskIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const selectedIds = [...selectedTaskIds];
  const checkableSet = new Set(checkableIds);
  const selectedSourceIds = selectedIds.filter((id) => checkableSet.has(id));
  const hasScopedFilter =
    !!downloadSource ||
    !!capabilityId ||
    !!executionState ||
    stage !== "all" ||
    filters.attentionTags.length > 0 ||
    filters.facts.length > 0 ||
    searchKeyword.trim().length > 0;
  const scopeLoading = loading && !data;
  // Both continuation methods use the same captured selection or complete narrowed filter.
  const filteredAnalysis = selectedIds.length === 0 && hasScopedFilter;
  const continuationIds = selectedIds.length
    ? selectedIds
    : filteredAnalysis && !data?.taskIdsTruncated
      ? filteredIds
      : [];
  const selectedScopeLabel = (ids: number[]) =>
    `${t("acquisition.actionbar.selectedScope", { count: ids.length })} · ${scopeLabel}`;
  const taskActions: {
    key: keyof typeof acquisitionActionLimits;
    label: string;
    ids: number[];
    limit: number;
    color?: "primary" | "danger";
    icon?: React.ReactNode;
    open: (ids: number[]) => void;
  }[] = [
    {
      key: "continue",
      label: "acquisition.continueEntry.open",
      ids: continuationIds,
      limit: acquisitionActionLimits.continue,
      color: "primary",
      open: (ids) =>
        createPortal(AcquisitionContinueModal, {
          taskIds: ids,
          scopeLabel: filteredAnalysis
            ? `${t("acquisition.actionbar.filteredScope", { count: ids.length })} · ${scopeLabel}`
            : selectedScopeLabel(ids),
          filteredAnalysis,
          onChanged: load,
          onOpenTask: openTaskById,
        }),
    },
    {
      key: "checkSources",
      label: "acquisition.actionbar.checkSources",
      ids: selectedSourceIds,
      limit: acquisitionActionLimits.checkSources,
      icon: <AiOutlineLink aria-hidden />,
      open: (ids) =>
        createPortal(SourceAvailabilityReviewModal, {
          taskIds: ids,
          scopeLabel: selectedScopeLabel(ids),
          onChecked: load,
          onChanged: load,
        }),
    },
    {
      key: "downloadDestination",
      label: "acquisition.actionbar.downloadDestination",
      ids: selectedIds,
      limit: acquisitionActionLimits.downloadDestination,
      icon: <AiOutlineFolderOpen aria-hidden />,
      open: (ids) =>
        createPortal(AcquisitionDownloadDestinationModal, {
          taskIds: ids,
          scopeLabel: selectedScopeLabel(ids),
          onChanged: load,
        }),
    },
    {
      key: "storagePolicy",
      label: "acquisition.actionbar.storagePolicy",
      ids: selectedIds,
      limit: acquisitionActionLimits.storagePolicy,
      icon: <AiOutlineSetting aria-hidden />,
      open: (ids) =>
        createPortal(AcquisitionStorageMaintenanceModal, {
          mode: "policy",
          taskIds: ids,
          scopeLabel: selectedScopeLabel(ids),
          onChanged: load,
        }),
    },
    {
      key: "workspaceCleanup",
      label: "acquisition.actionbar.workspaceCleanup",
      ids: selectedIds,
      limit: acquisitionActionLimits.workspaceCleanup,
      icon: <AiOutlineFolderOpen aria-hidden />,
      open: (ids) =>
        createPortal(AcquisitionStorageMaintenanceModal, {
          mode: "cleanup",
          taskIds: ids,
          scopeLabel: selectedScopeLabel(ids),
          onChanged: load,
        }),
    },
    {
      key: "delete",
      label: "acquisition.actionbar.delete",
      ids: selectedIds,
      limit: acquisitionActionLimits.delete,
      color: "danger",
      icon: <AiOutlineDelete aria-hidden />,
      open: (ids) =>
        createPortal(DeleteAcquisitionTasksModal, {
          taskIds: ids,
          taskNames: Object.fromEntries(
            tasks.map((task) => [task.id, task.title?.trim() || task.resourceName?.trim() || ""]),
          ),
          scopeLabel: selectedScopeLabel(ids),
          onChanged: load,
        }),
    },
  ];
  const {
    overviews,
    failed: runtimeFailed,
    loading: runtimeLoading,
  } = useRuntimeOverviews(visibleTasks);

  const activeAdvancedFilterCount =
    (downloadSource ? 1 : 0) +
    (capabilityId ? 1 : 0) +
    (executionState ? 1 : 0) +
    filters.attentionTags.length +
    filters.facts.length;

  const openStartAcquisitionModal = () =>
    createPortal(StartAcquisitionModal, {
      onStarted: (taskId: number) => {
        void load();
        setStage("all");
        setDownloadSource(undefined);
        setCapabilityId(undefined);
        setExecutionState(undefined);
        setFilters({ attentionTags: [], facts: [] });
        setKeyword("");
        setPage(1);
        createPortal(PlanTaskDetailModal, { taskId, onChanged: load });
      },
    });

  return (
    <div className="bk-page bk-tool-page @container/acquisition flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <PageHeader icon="tools" title={t<string>("menu.acquisition")} />
            <HelpCenterButton topic="acquisition" />
            {scope.canCreateLocally && <WorkflowIntegrationHint surface="acquisition" />}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-default-500">
            <span>{t("acquisition.page.orientation")}</span>
            <button
              className="cursor-pointer font-medium text-primary underline underline-offset-2"
              type="button"
              onClick={() => navigate("/downloader")}
            >
              {t("acquisition.page.switchToSiteDownloader")}
            </button>
          </div>
        </div>
        {scope.canCreateLocally && (
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 lg:ml-auto">
            <AcquisitionThroughput />
            <Tooltip
              content={t("acquisition.continueEntry.queueCountHint", { count: queueTaskCount })}
            >
              <Badge
                content={queueTaskCount}
                color="primary"
                size="sm"
                isInvisible={!queueTaskCount}
                showOutline={false}
              >
                <ToolButton
                  size="sm"
                  onPress={() => createPortal(AcquisitionContinueModal, { onChanged: load })}
                >
                  {t("acquisition.continueEntry.queue")}
                </ToolButton>
              </Badge>
            </Tooltip>
            <Popover
              isOpen={moreToolsOpen}
              placement="bottom-end"
              trigger={
                <ToolButton
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlineEllipsis aria-hidden className="text-base" />}
                >
                  {t("acquisition.toolbar.moreTools")}
                </ToolButton>
              }
              onOpenChange={setMoreToolsOpen}
            >
              <div className="flex min-w-[220px] flex-col gap-1.5 p-2">
                <div className="px-1 py-0.5">
                  <AcquisitionReserveSetting revision={settingsRevision} />
                </div>
                <ToolButton
                  className="justify-start"
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlineFolderOpen aria-hidden className="text-base" />}
                  onPress={() => {
                    setMoreToolsOpen(false);
                    createPortal(InboxDrawer, { onClaimed: load });
                  }}
                >
                  {t<string>("acquisition.inbox.open")}
                </ToolButton>
                <ToolButton
                  className="justify-start"
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlineBranches aria-hidden className="text-base" />}
                  onPress={() => {
                    setMoreToolsOpen(false);
                    setRecipesOpen(true);
                  }}
                >
                  {t<string>("acquisition.recipes.title")}
                </ToolButton>
                <ToolButton
                  className="justify-start"
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlinePlusCircle aria-hidden className="text-base" />}
                  onPress={() => {
                    setMoreToolsOpen(false);
                    navigate("/workflows/editor?template=acquisition");
                  }}
                >
                  {t<string>("acquisition.recipes.create")}
                </ToolButton>
                <ToolButton
                  className="justify-start"
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlineDelete aria-hidden className="text-base" />}
                  onPress={() => {
                    setMoreToolsOpen(false);
                    createPortal(DeletedAcquisitionTasksModal, { onOpenTask: openTaskById });
                  }}
                >
                  {t<string>("acquisition.delete.history.title")}
                </ToolButton>
                <ToolButton
                  className="justify-start"
                  intent="ghost"
                  size="sm"
                  startContent={<AiOutlineSetting aria-hidden className="text-base" />}
                  onPress={() => {
                    setMoreToolsOpen(false);
                    createPortal(AcquisitionSettingsModal, {
                      onDone: () => {
                        setSettingsRevision((n) => n + 1);
                        void load();
                      },
                    });
                  }}
                >
                  {t<string>("acquisition.settings.title")}
                </ToolButton>
              </div>
            </Popover>
            <ToolButton
              intent="primary"
              size="sm"
              startContent={<AiOutlineDownload aria-hidden className="text-base" />}
              onPress={openStartAcquisitionModal}
            >
              {t<string>("acquisition.start")}
            </ToolButton>
          </div>
        )}
      </div>
      {scope.indicator}
      <CatalogSourceStatus {...summaries} sources={summaries.sources.filter(scope.matches)} />
      <div className="bk-page-surface bk-page-toolbar p-3">
        <AcquisitionTaskSearch
          allowLocalSuggestion={scope.canCreateLocally && !remote.some(({ task }) => keyword.trim() === `#${task.id}`)}
          value={keyword}
          onValueChange={(value) => {
            setSelectedTaskIds(new Set());
            setKeyword(value);
            setPage(1);
          }}
          onSearch={() => {
            setSearchKeyword(keyword.trim());
            setPage(1);
          }}
          onOpenTask={openTask}
        />
        <AcquisitionStageFilters
          counts={stageCounts}
          value={stage}
          onChange={(value) => {
            setStage(value);
            if (value !== "all") {
              setCapabilityId(undefined);
              setExecutionState(undefined);
              setFilters({ attentionTags: [], facts: [] });
            }
            setPage(1);
          }}
        />
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          <ToolButton
            intent={advancedFiltersOpen || activeAdvancedFilterCount > 0 ? "secondary" : "ghost"}
            size="sm"
            startContent={<AiOutlineFilter aria-hidden className="text-base" />}
            onPress={toggleAdvancedFilters}
          >
            {t("acquisition.toolbar.advancedFilters")}
            {activeAdvancedFilterCount > 0 ? ` (${activeAdvancedFilterCount})` : ""}
          </ToolButton>
          <Select
            aria-label={t("acquisition.sort.label")}
            className="w-48"
            size="sm"
            disallowEmptySelection
            selectedKeys={[sort]}
            dataSource={["newest", "lastProcessed", "sizeAsc", "sizeDesc"].map((value) => ({
              value,
              label: t(`acquisition.sort.${value}`),
            }))}
            onSelectionChange={(keys) => {
              const value = Array.from(keys)[0];
              if (
                value === "newest" ||
                value === "lastProcessed" ||
                value === "sizeAsc" ||
                value === "sizeDesc"
              ) {
                setSort(value);
                setPage(1);
              }
            }}
          />
        </div>
      </div>
      {(advancedFiltersOpen || activeAdvancedFilterCount > 0) && (
        <div className="flex flex-col gap-2">
          <AcquisitionDownloadSourceFilter
            counts={downloadSourceCounts}
            value={downloadSource}
            onChange={(value) => {
              setDownloadSource(value);
              setPage(1);
              setSelectedTaskIds(new Set());
            }}
          />
          <AcquisitionRuntimeCapabilityFilters
            capabilityCounts={runtimeCapabilityCounts}
            executionStateCounts={runtimeExecutionStateCounts}
            capabilities={runtimeCapabilities}
            facets={taskRuntimeFacets}
            capabilityId={capabilityId}
            executionState={executionState}
            disabled={loadFailed || filterPending}
            onCapabilityChange={(value) => {
              setCapabilityId(value);
              setPage(1);
              setSelectedTaskIds(new Set());
            }}
            onExecutionStateChange={(value) => {
              setExecutionState(value);
              setPage(1);
              setSelectedTaskIds(new Set());
            }}
          />
          <AcquisitionAttentionFilters
            counts={attentionCounts}
            factCounts={factCounts}
            matchingCount={filterPending || loadFailed ? undefined : data?.totalCount}
            value={filters}
            disabled={loadFailed || filterPending}
            onChange={(value) => {
              setSelectedTaskIds(new Set());
              setFilters(normalizeAcquisitionFilters(value));
              setPage(1);
            }}
          />
        </div>
      )}

      {loadFailed && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
          <span>{t("acquisition.plan.loadFailed")}</span>
          <ToolButton intent="ghost" size="sm" onPress={() => void load()}>
            {t("common.action.retry")}
          </ToolButton>
        </div>
      )}
      {scope.canCreateLocally && <div className="bk-page-surface flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-xs">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <Checkbox
            isDisabled={
              selectionDisabled ||
              !visibleTaskIds.length ||
              (selectedOnPage < visibleTaskIds.length && pageSelectionExceedsLimit)
            }
            isIndeterminate={selectedOnPage > 0 && selectedOnPage < visibleTaskIds.length}
            isSelected={!!visibleTaskIds.length && selectedOnPage === visibleTaskIds.length}
            onValueChange={changePageSelection}
          >
            {t("acquisition.selection.page", { count: visibleTaskIds.length })}
          </Checkbox>
          <AcquisitionSelectionButtons
            pageIds={visibleTaskIds}
            filteredIds={filteredIds}
            totalCount={data?.totalCount ?? 0}
            truncated={data?.taskIdsTruncated === true}
            disabled={selectionDisabled}
            otherPagesSelected={selectedTaskIds.size > selectedOnPage}
            showCrossPageSelection={
              pageCount > 1 && (data?.totalCount ?? 0) > visibleTaskIds.length && selectedOnPage === visibleTaskIds.length && visibleTaskIds.length > 0
            }
            onSelect={(ids) => setSelectedTaskIds(new Set(ids))}
          />
          <Tooltip content={t("acquisition.selection.hint")} delay={1000} placement="bottom">
            <span className="text-default-500" aria-live="polite">
              {list && data && list.total > data.totalCount
                ? t("acquisition.selection.mixedSummary", { total: list.total, local: data.totalCount, count: selectedTaskIds.size })
                : t("acquisition.selection.summary", { total: data?.totalCount ?? "—", count: selectedTaskIds.size })}
            </span>
          </Tooltip>
          {!!selectedTaskIds.size && (
            <ToolButton intent="ghost" size="sm" onPress={() => setSelectedTaskIds(new Set())}>
              {t("acquisition.selection.clear")}
            </ToolButton>
          )}
        </div>
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
          {taskActions.map((action) => {
            const overLimit = action.ids.length > action.limit;
            const disabled = selectionDisabled || scopeLoading || !action.ids.length || overLimit;
            const hint =
              action.key === "continue" && filteredAnalysis && data?.taskIdsTruncated
                ? t("acquisition.continueActions.narrowFilter")
                : overLimit
                  ? t("acquisition.actionbar.limit", {
                      count: action.ids.length,
                      limit: action.limit,
                    })
                  : action.key === "continue" && filteredAnalysis && action.ids.length
                    ? t("acquisition.actionbar.filteredScope", { count: action.ids.length })
                    : !selectedTaskIds.size
                      ? t("acquisition.actionbar.selectFirst")
                      : action.key === "checkSources"
                        ? t("acquisition.actionbar.checkable", {
                            count: action.ids.length,
                            total: selectedTaskIds.size,
                          })
                        : selectedTaskIds.size
                          ? t("acquisition.actionbar.selectedScope", { count: action.ids.length })
                          : t("acquisition.actionbar.filteredScope", { count: action.ids.length });
            return (
              <Tooltip key={action.key} content={hint} delay={1000} placement="bottom">
                <span>
                  <Button
                    color={action.color}
                    isDisabled={disabled}
                    size="sm"
                    startContent={action.icon}
                    variant="flat"
                    onPress={() => {
                      if (!disabled) action.open([...action.ids]);
                    }}
                  >
                    {t(action.label)}
                  </Button>
                </span>
              </Tooltip>
            );
          })}
        </div>
        {data?.taskIdsTruncated && (
          <span className="text-warning-600">{t("acquisition.selection.truncated")}</span>
        )}
        {runtimeFailed && (
          <span role="status" className="text-warning-600">
            {t("acquisition.runtime.refreshFailed")}
          </span>
        )}
        {runtimeLoading && !visibleTasks.some((task) => overviews[task.id]) && (
          <span className="text-default-500">{t("acquisition.runtime.loading")}</span>
        )}
      </div>}
      {loading && !list ? (
        <div className="flex justify-center py-10">
          <Spinner size="lg" />
        </div>
      ) : !list?.rows.length && !loadFailed ? (
        <div className="bk-page-surface bk-tool-empty text-center py-10">
          {t<string>("acquisition.tasks.empty")}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {list?.rows.map((row) => {
            const key = catalogItemKey({ id: row.task.id, owner: row.owner });
            if (row.owner) {
              const item = currentRemote.get(key);
              return item && <SyncedTaskRow key={key} item={item} refresh={summaries.refresh} />;
            }
            const task = row.task;
            return <div key={key} className="flex items-start gap-2">
              <Checkbox
                className="mt-3 shrink-0"
                aria-label={t("acquisition.selection.task", { id: task.id })}
                isSelected={selectedTaskIds.has(task.id)}
                isDisabled={
                  selectionDisabled ||
                  (!selectedTaskIds.has(task.id) &&
                    selectedTaskIds.size >= acquisitionSelectionLimit)
                }
                onValueChange={(checked) => {
                  if (
                    selectionDisabled ||
                    (checked && selectedTaskIds.size >= acquisitionSelectionLimit)
                  )
                    return;
                  setSelectedTaskIds((previous) => {
                    const next = new Set(previous);
                    if (checked) next.add(task.id);
                    else next.delete(task.id);
                    return next;
                  });
                }}
              />
              <div className="min-w-0 flex-1">
                {task.builderId ? (
                  <PlanTaskRow
                    key={task.id}
                    ownerMark={localOwnerMark}
                    task={task}
                    overview={overviews[task.id]}
                    sizeEstimate={data?.sizeEstimates?.[task.id]}
                    facts={data?.taskFacts?.[task.id]}
                    onOpen={() => openTask(task)}
                    onDelete={() =>
                      createPortal(DeleteAcquisitionTasksModal, {
                        taskIds: [task.id],
                        taskNames: {
                          [task.id]: task.title?.trim() || task.resourceName?.trim() || "",
                        },
                        onChanged: load,
                      })
                    }
                  />
                ) : (
                  <AcquisitionRow
                    key={task.id}
                    ownerMark={localOwnerMark}
                    recipes={recipes}
                    task={task as AcquisitionTaskVm}
                    overview={overviews[task.id]}
                    sizeEstimate={data?.sizeEstimates?.[task.id]}
                    facts={data?.taskFacts?.[task.id]}
                    onChanged={load}
                    onOpen={() => openTask(task)}
                    onDelete={() =>
                      createPortal(DeleteAcquisitionTasksModal, {
                        taskIds: [task.id],
                        taskNames: {
                          [task.id]: task.title?.trim() || task.resourceName?.trim() || "",
                        },
                        onChanged: load,
                      })
                    }
                    onEditRecipe={(id) => navigate(`/workflows/editor?id=${id}`)}
                  />
                )}
              </div>
            </div>;
          })}
        </div>
      )}
      {pageCount > 1 && (
        <Pagination
          aria-label={t("acquisition.tasks.pagination")}
          page={currentPage}
          total={pageCount}
          onChange={setPage}
        />
      )}

      <Drawer isOpen={recipesOpen} placement="right" size="3xl" onOpenChange={setRecipesOpen}>
        <DrawerContent
          className="bk-root bk-workspace bk-dialog bk-tool-recipes"
          data-bk-density="standard"
          data-bk-host=""
          data-bk-theme="app"
        >
          <DrawerHeader className="bk-tool-recipes-heading">
            {t<string>("acquisition.recipes.title")}
          </DrawerHeader>
          <DrawerBody>
            {loading ? (
              <div className="flex justify-center py-10">
                <Spinner aria-label={t<string>("acquisition.recipes.loading")} size="lg" />
              </div>
            ) : (
              <RecipeCatalog
                recipes={recipes}
                onOpen={(id) => {
                  setRecipesOpen(false);
                  navigate(`/workflows/editor?id=${id}`);
                }}
              />
            )}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    </div>
  );
};

export default AcquisitionPage;
