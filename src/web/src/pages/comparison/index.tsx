"use client";

import "@/pages/toolPages.css";

import type { BakabaseServiceModelsViewComparisonPlanViewModel } from "@/sdk/Api";
import type { RuleWithProperty } from "./components/RuleModal";
import type { IProperty } from "@/components/Property/models";

import { useTranslation } from "react-i18next";
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  SaveOutlined,
  PlayCircleOutlined,
  CopyOutlined,
  ClearOutlined,
} from "@ant-design/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { AiOutlineInbox } from "react-icons/ai";

import { afterSave, dirtyFields, planPatch, validWeights, type PlanEdits } from "./planEdits";
import PreferenceWeights from "./components/PreferenceWeights";
import ComparisonResults from "./components/ComparisonResults";
import RuleModal from "./components/RuleModal";
import RuleDemonstrator from "./components/RuleDemonstrator";
import ScoringExplanation from "./components/ScoringExplanation";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { GroupCombinator, type SearchFilterGroup } from "@/components/ResourceFilter/models";
import {
  Accordion,
  AccordionItem,
  Button,
  Chip,
  Input,
  Modal,
  Spinner,
  Tooltip,
  Progress,
  NumberInput,
  Card,
  CardBody,
  CardHeader,
} from "@/components/bakaui";
import { Button as ToolButton } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useBTasksStore } from "@/stores/bTasks";
import { BTaskStatus } from "@/sdk/constants";
import BetaChip from "@/components/Chips/BetaChip";
import { ResourceFilterController } from "@/components/ResourceFilter";
import { FilterDisplayMode, PropertyPool } from "@/sdk/constants";

type ComparisonPlan = BakabaseServiceModelsViewComparisonPlanViewModel;
const terminalStatuses = new Set([BTaskStatus.Completed, BTaskStatus.Error, BTaskStatus.Cancelled]);

const ComparisonPage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const bTasks = useBTasksStore((state) => state.tasks);

  const [expandedKeys, setExpandedKeys] = useState<string[]>([]);
  const [plans, setPlans] = useState<ComparisonPlan[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const isFirstLoad = useRef(true);
  const loadVersion = useRef(0);
  const [drafts, setDrafts] = useState<Record<number, PlanEdits>>({});
  const awaitingRun = useRef(new Map<number, string | undefined>());
  const snapshotReady = useBTasksStore((state) => state.initialized);
  const previousReady = useRef(snapshotReady);
  const [defaultGroups, setDefaultGroups] = useState<Record<number, SearchFilterGroup>>({});
  const [properties, setProperties] = useState<IProperty[]>([]);
  const locked = useRef(new Set<number>());
  const [pending, setPending] = useState<Record<number, "save" | "run">>({});
  const edit = (id: number, changes: PlanEdits) => {
    const saved = plans?.find((plan) => plan.id === id);
    if (!saved) return;
    // A reverted edit must stop masking later server updates. Preserve in-flight edits until the save resolves.
    const saveInFlight = locked.current.has(id);
    setDrafts((previous) => {
      const next = { ...previous[id], ...changes };
      return { ...previous, [id]: saveInFlight ? next : dirtyFields(saved, next) };
    });
  };

  // Helper to get task status for a plan from BTask store
  const getTaskForPlan = useCallback(
    (planId: number) => {
      const taskId = `Comparison:${planId}`;

      return bTasks.find((t) => t.id === taskId);
    },
    [bTasks],
  );

  // Rule modal state
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<RuleWithProperty | undefined>();
  const [editingRuleIndex, setEditingRuleIndex] = useState<number>(-1);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const loadAllPlans = useCallback(async () => {
    const version = ++loadVersion.current;
    const r = await BApi.comparison.getAllComparisonPlans().catch(() => undefined);
    if (version !== loadVersion.current) return;
    setLoadFailed(!r || !!r.code);
    if (!r || r.code) return;
    const items = r.data ?? [];
    setPlans(items);
    setDrafts((previous) => {
      const next: Record<number, PlanEdits> = {};
      for (const plan of items) {
        const changes = previous[plan.id];
        if (changes)
          next[plan.id] = locked.current.has(plan.id) ? changes : dirtyFields(plan, changes);
      }
      return next;
    });
    if (isFirstLoad.current) {
      setExpandedKeys(items.map((p) => p.id!.toString()));
      isFirstLoad.current = false;
    }
  }, []);

  useEffect(() => {
    void loadAllPlans();
    let active = true;
    void BApi.property
      .getPropertiesByPool(PropertyPool.All)
      .then((response) => {
        if (active && !response.code) setProperties((response.data ?? []) as IProperty[]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [loadAllPlans]);

  const lastTasks = useRef(new Map<string, string>());
  useEffect(() => {
    const previous = lastTasks.current;
    const current = new Map<string, string>();
    let refresh = false;
    const acknowledged: number[] = [];
    const newSnapshot = snapshotReady && !previousReady.current;
    previousReady.current = snapshotReady;
    for (const task of bTasks.filter((t) => t.id.startsWith("Comparison:"))) {
      const id = Number(task.id.slice("Comparison:".length));
      const run = task.createdAt;
      const stamp = run + "/" + task.status;
      current.set(task.id, stamp);
      const active = !terminalStatuses.has(task.status);
      const newRun = awaitingRun.current.has(id) && (awaitingRun.current.get(id) !== run || active);
      if (newRun) acknowledged.push(id);
      if (!active && previous.get(task.id) !== stamp && (previous.has(task.id) || newRun))
        refresh = true;
    }
    if (newSnapshot) {
      for (const id of awaitingRun.current.keys())
        if (!current.has("Comparison:" + id)) {
          acknowledged.push(id);
          refresh = true;
        }
    }
    lastTasks.current = current;
    if (acknowledged.length) {
      for (const id of acknowledged) awaitingRun.current.delete(id);
      setPending((previous) => {
        const next = { ...previous };
        for (const id of acknowledged) if (next[id] === "run") delete next[id];
        return next;
      });
    }
    if (refresh) void loadAllPlans();
  }, [bTasks, pending, snapshotReady, loadAllPlans]);

  const handleAdd = () => {
    let nameInput = "";

    createPortal(Modal, {
      defaultVisible: true,
      size: "md",
      title: t("comparison.action.createPlan"),
      onOk: async () => {
        if (!nameInput.trim()) {
          toast.error(t("comparison.error.nameRequired"));
          throw new Error(t("comparison.error.nameRequired"));
        }
        const r = await BApi.comparison.createComparisonPlan({
          name: nameInput.trim(),
          threshold: 80,
          rules: [],
        });

        await loadAllPlans();
        if (r.data?.id) {
          setExpandedKeys((prev) => [...prev, r.data!.id!.toString()]);
        }
        toast.success(t("common.success.saved"));
      },
      children: (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Input
              isRequired
              defaultValue=""
              label={t("comparison.label.name")}
              onValueChange={(v) => (nameInput = v)}
            />
          </div>
          <div className="text-sm text-default-400">
            {t("comparison.hint.configureRulesAfterCreation")}
          </div>
        </div>
      ),
    });
  };

  const handleEditBasicInfo = (plan: ComparisonPlan) => {
    let nameInput = plan.name || "";

    createPortal(Modal, {
      defaultVisible: true,
      size: "md",
      title: t("comparison.action.editPlan"),
      onOk: async () => {
        if (!nameInput.trim()) {
          toast.error(t("comparison.error.nameRequired"));
          throw new Error(t("comparison.error.nameRequired"));
        }
        edit(plan.id, { name: nameInput.trim() });
      },
      children: (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Input
              isRequired
              defaultValue={nameInput}
              label={t("comparison.label.name")}
              onValueChange={(v) => (nameInput = v)}
            />
          </div>
        </div>
      ),
    });
  };

  // Open rule modal to add a new rule
  const handleAddRule = (plan: ComparisonPlan) => {
    setEditingPlanId(plan.id!);
    setEditingRule(undefined);
    setEditingRuleIndex(-1);
    setRuleModalOpen(true);
  };

  // Open rule modal to edit an existing rule
  const handleEditRule = (plan: ComparisonPlan, rule: RuleWithProperty, index: number) => {
    setEditingPlanId(plan.id!);
    setEditingRule(rule);
    setEditingRuleIndex(index);
    setRuleModalOpen(true);
  };

  const handleSaveRule = (rule: RuleWithProperty) => {
    const saved = plans?.find((plan) => plan.id === editingPlanId);
    if (!saved) return;
    const rules = [...(drafts[saved.id]?.rules ?? saved.rules)];
    const index = editingRuleIndex < 0 ? rules.length : editingRuleIndex;
    const { property, ...input } = rule;
    rules[index] = {
      ...input,
      id: rules[index]?.id ?? 0,
      order: index,
      normalize: input.normalize ?? false,
      propertyName: property?.name,
    };
    if (property && !properties.some((p) => p.id === property.id && p.pool === property.pool))
      setProperties((list) => [...list, property]);
    edit(saved.id, { rules });
  };

  const handleDeleteRule = (plan: ComparisonPlan, index: number) => {
    edit(plan.id, {
      rules: plan.rules.filter((_, i) => i !== index).map((rule, order) => ({ ...rule, order })),
    });
  };

  const handleMainAction = async (saved: ComparisonPlan) => {
    const id = saved.id;
    if (locked.current.has(id) || awaitingRun.current.has(id)) return;
    const snapshot = dirtyFields(saved, drafts[id] ?? {});
    const changes = planPatch(saved, snapshot);
    const saving = Object.keys(changes).length > 0;
    const task = getTaskForPlan(id);
    if (task && !terminalStatuses.has(task.status)) return;
    if (
      saving
        ? !validWeights(snapshot.preferenceWeights ?? saved.preferenceWeights)
        : !saved.rules.length
    )
      return;
    locked.current.add(id);
    if (!saving) awaitingRun.current.set(id, task?.createdAt);
    setPending((previous) => ({ ...previous, [id]: saving ? "save" : "run" }));
    try {
      if (saving) {
        const result = await BApi.comparison.updateComparisonPlan(id, changes, {
          showErrorToast: false,
        });
        if (result.code) throw new Error(result.message);
        // A background list request started before this save can still carry its old definition.
        ++loadVersion.current;
        setPlans((previous) =>
          previous?.map((plan) => (plan.id === id ? { ...plan, ...snapshot } : plan)),
        );
        setDrafts((previous) => ({ ...previous, [id]: afterSave(previous[id] ?? {}, snapshot) }));
        toast.success(t("common.success.saved"));
        void loadAllPlans();
      } else {
        const result = await BApi.comparison.executeComparisonPlan(id, { showErrorToast: false });
        if (result.code) throw new Error(result.message);
        toast.success(t("comparison.success.taskStarted"));
      }
    } catch (error) {
      if (!saving) awaitingRun.current.delete(id);
      else setDrafts((previous) => ({ ...previous, [id]: dirtyFields(saved, previous[id] ?? {}) }));
      toast.error(
        (error instanceof Error && error.message) ||
          t(saving ? "comparison.plan.saveFailed" : "comparison.error.taskFailed"),
      );
    } finally {
      locked.current.delete(id);
      if (saving || !awaitingRun.current.has(id))
        setPending((previous) => {
          const next = { ...previous };
          delete next[id];
          return next;
        });
    }
  };

  const handleDelete = (plan: ComparisonPlan) => {
    createPortal(Modal, {
      defaultVisible: true,
      title: t("comparison.action.delete"),
      children: t("comparison.confirm.delete", { name: plan.name }),
      onOk: async () => {
        await BApi.comparison.deleteComparisonPlan(plan.id!);
        loadAllPlans();
      },
    });
  };

  const handleDuplicate = async (plan: ComparisonPlan) => {
    await BApi.comparison.duplicateComparisonPlan(plan.id!);
    loadAllPlans();
    toast.success(t("comparison.success.duplicated"));
  };

  const handleClearResults = async (plan: ComparisonPlan) => {
    createPortal(Modal, {
      defaultVisible: true,
      title: t("comparison.action.clearResults"),
      children: t("comparison.confirm.clearResults", { name: plan.name }),
      onOk: async () => {
        await BApi.comparison.clearComparisonResults(plan.id!);
        loadAllPlans();
        toast.success(t("comparison.success.resultsCleared"));
      },
    });
  };

  const handleViewResults = (plan: ComparisonPlan) => {
    createPortal(Modal, {
      defaultVisible: true,
      size: "7xl",
      title: plan.name,
      footer: false,
      onClose: () => void loadAllPlans(),
      children: <ComparisonResults plan={plan} />,
    });
  };

  const renderEmptyState = () => (
    <div className="bk-page-surface bk-tool-empty flex min-h-[400px] flex-col items-center justify-center gap-4 p-4">
      <AiOutlineInbox className="text-6xl text-default-300" />
      <div className="text-default-500 text-center">
        <p className="text-lg mb-2">{t("comparison.empty.noPlans")}</p>
        <p className="text-sm text-default-400">{t("comparison.empty.description")}</p>
      </div>
      <ToolButton intent="primary" startContent={<PlusOutlined />} onPress={handleAdd}>
        {t("comparison.action.createPlan")}
      </ToolButton>
    </div>
  );

  const renderAccordionTitle = (plan: ComparisonPlan) => {
    return (
      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2">
        {/* Left section: Name & Stats */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-all font-medium">{plan.name}</span>
          <Chip size="sm" variant="flat">
            {t("comparison.label.ruleCount", { count: plan.rules?.length || 0 })}
          </Chip>
          <Chip className="text-default-400" size="sm" variant="light">
            {t("comparison.label.createdAt")}: {plan.createdAt}
          </Chip>
          <Tooltip content={t("comparison.action.edit")}>
            <ToolButton
              iconOnly
              aria-label={t("comparison.action.edit")}
              intent="ghost"
              size="sm"
              onPress={() => handleEditBasicInfo(plan)}
            >
              <EditOutlined className="text-base" />
            </ToolButton>
          </Tooltip>
        </div>

        {/* Right section: Actions */}
        <div className="flex flex-wrap items-center gap-1">
          {plan.lastRunAt && (
            <Chip className="text-default-400" size="sm" variant="light">
              {t("comparison.label.lastRun")}: {plan.lastRunAt}
            </Chip>
          )}
          <Tooltip content={t("comparison.action.duplicate")}>
            <ToolButton
              iconOnly
              aria-label={t("comparison.action.duplicate")}
              intent="ghost"
              size="sm"
              onPress={() => handleDuplicate(plan)}
            >
              <CopyOutlined className="text-base" />
            </ToolButton>
          </Tooltip>
          {plan.resultGroupCount != null && plan.resultGroupCount > 0 && (
            <Tooltip content={t("comparison.action.clearResults")}>
              <Button
                isIconOnly
                aria-label={t("comparison.action.clearResults")}
                color="warning"
                size="sm"
                variant="light"
                onPress={() => handleClearResults(plan)}
              >
                <ClearOutlined className="text-base" />
              </Button>
            </Tooltip>
          )}
          <Tooltip content={t("comparison.action.delete")}>
            <Button
              isIconOnly
              aria-label={t("comparison.action.delete")}
              color="danger"
              size="sm"
              variant="light"
              onPress={() => handleDelete(plan)}
            >
              <DeleteOutlined className="text-base" />
            </Button>
          </Tooltip>
        </div>
      </div>
    );
  };

  return (
    <div className="bk-page bk-tool-page flex flex-col gap-3">
      {/* Header */}
      <div className="bk-page-header">
        <div className="bk-page-toolbar">
          <PageHeader icon="tools" title={t<string>("menu.comparison")} />
          <BetaChip />
          {plans && plans.length > 0 && (
            <span className="text-sm text-default-500">
              {t("comparison.label.planCount")}: {plans.length}
            </span>
          )}
        </div>
        <ToolButton
          intent={plans?.length ? "primary" : "secondary"}
          size="sm"
          startContent={<PlusOutlined />}
          onPress={handleAdd}
        >
          {t("comparison.action.createPlan")}
        </ToolButton>
      </div>

      {/* Content */}
      {plans ? (
        plans.length === 0 ? (
          renderEmptyState()
        ) : (
          <Accordion
            className="p-0"
            selectedKeys={expandedKeys}
            selectionMode="multiple"
            variant="splitted"
            onSelectionChange={(keys) => {
              if (!keys) {
                setExpandedKeys([]);
              }
              setExpandedKeys(Array.from(keys).map((x) => x as string));
            }}
          >
            {plans.map((saved) => {
              const draft = drafts[saved.id] ?? {};
              const plan = { ...saved, ...draft };
              const dirty = Object.keys(planPatch(saved, draft)).length > 0;
              const task = getTaskForPlan(plan.id);
              const active = !!task && !terminalStatuses.has(task.status);
              const group = plan.search?.group;
              const visibleGroup =
                group?.filters?.length ||
                group?.groups?.length ||
                group?.disabled ||
                group?.combinator === GroupCombinator.Or
                  ? group
                  : (defaultGroups[plan.id] ?? group);
              const percentage = Math.max(0, Math.min(100, Math.round(task?.percentage ?? 0)));
              const runningLabel =
                task?.status === BTaskStatus.Running
                  ? t("comparison.plan.progress", { percentage })
                  : task?.status === BTaskStatus.NotStarted
                    ? t("comparison.plan.queued")
                    : task?.status === BTaskStatus.WaitingForInput
                      ? t("comparison.plan.waiting")
                      : task && active
                        ? t("floatingAssistant.status." + BTaskStatus[task.status].toLowerCase())
                        : "";
              const busy = pending[plan.id];
              const updateSearch = (changes: Partial<NonNullable<ComparisonPlan["search"]>>) =>
                edit(plan.id, { search: { page: 1, pageSize: 100, ...plan.search, ...changes } });

              return (
                <AccordionItem key={plan.id!.toString()} title={renderAccordionTitle(plan)}>
                  <div className="p-0 flex flex-col gap-4">
                    {/* Filters section */}
                    <Card className="bg-default-50">
                      <CardHeader className="flex flex-wrap items-center gap-4 pb-2">
                        <span className="text-sm font-medium">{t("comparison.label.filters")}</span>
                        <span className="text-xs text-default-400">
                          {t("comparison.description.filters")}
                        </span>
                      </CardHeader>
                      <CardBody className="pt-0">
                        <ResourceFilterController
                          showRecentFilters
                          showTags
                          autoCreateMediaLibraryFilter={true}
                          defaultFilterDisplayMode={FilterDisplayMode.Simple}
                          filterLayout="vertical"
                          keyword={plan.search?.keyword ?? ""}
                          onKeywordChange={(keyword) => updateSearch({ keyword })}
                          group={visibleGroup}
                          onInitializeGroup={(group) =>
                            setDefaultGroups((previous) => ({ ...previous, [plan.id]: group }))
                          }
                          tags={plan.search?.tags}
                          onGroupChange={(group) => {
                            setDefaultGroups((previous) => {
                              const next = { ...previous };
                              delete next[plan.id];
                              return next;
                            });
                            updateSearch({ group });
                          }}
                          onTagsChange={(tags) => updateSearch({ tags })}
                        />
                      </CardBody>
                    </Card>

                    {/* Rules section */}
                    <Card className="bg-default-50">
                      <CardHeader className="flex flex-wrap items-center gap-4 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium">{t("comparison.label.rules")}</span>
                          <span className="text-xs text-default-400">
                            {t("comparison.description.rules")}
                          </span>
                        </div>
                        <ToolButton
                          size="sm"
                          startContent={<PlusOutlined />}
                          onPress={() => handleAddRule(plan)}
                        >
                          {t("comparison.action.addRule")}
                        </ToolButton>
                      </CardHeader>
                      <CardBody className="pt-0">
                        {(() => {
                          const rulesWithProps = plan.rules.map((rule) => ({
                            ...rule,
                            property: properties.find(
                              (p) => p.id === rule.propertyId && p.pool === rule.propertyPool,
                            ),
                          }));
                          if (rulesWithProps.length === 0) {
                            return (
                              <div className="text-sm text-default-400 py-2">
                                {t("comparison.empty.noRules")}
                              </div>
                            );
                          }

                          return (
                            <div className="flex flex-wrap gap-2">
                              {rulesWithProps.map((rule, index) => (
                                <RuleDemonstrator
                                  key={index}
                                  bothNullBehavior={rule.bothNullBehavior!}
                                  isVeto={rule.isVeto!}
                                  mode={rule.mode!}
                                  normalize={rule.normalize}
                                  oneNullBehavior={rule.oneNullBehavior!}
                                  parameter={rule.parameter}
                                  property={rule.property}
                                  propertyId={rule.propertyId}
                                  vetoThreshold={rule.vetoThreshold}
                                  weight={rule.weight!}
                                  onClick={() => handleEditRule(plan, rule, index)}
                                  onDelete={() => handleDeleteRule(plan, index)}
                                />
                              ))}
                            </div>
                          );
                        })()}
                      </CardBody>
                    </Card>

                    {/* Execution section */}
                    <Card className="bg-default-50">
                      <CardHeader className="flex flex-wrap items-center gap-4 pb-2">
                        <span className="text-sm font-medium">
                          {t("comparison.action.execute")}
                        </span>
                        <span className="text-xs text-default-400">
                          {t("comparison.description.execute")}
                        </span>
                      </CardHeader>
                      <CardBody className="pt-0 flex flex-col gap-3">
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <span className="text-sm text-default-500">
                              {t("comparison.label.threshold")}:
                            </span>
                            <NumberInput
                              aria-label={t("comparison.label.threshold")}
                              className="w-28"
                              size="sm"
                              endContent={<span className="text-default-400">%</span>}
                              min={0}
                              max={100}
                              step={1}
                              value={plan.threshold}
                              onValueChange={(value) => edit(plan.id, { threshold: value })}
                            />
                          </div>
                        </div>
                        <PreferenceWeights
                          weights={plan.preferenceWeights}
                          onChange={(preferenceWeights) => edit(plan.id, { preferenceWeights })}
                        />
                        <ScoringExplanation
                          className="p-3 bg-default-100 rounded-lg"
                          mode="inline"
                        />
                        <div className="flex items-center gap-3">
                          <Tooltip
                            content={t("comparison.description.executeDisabledNoRules")}
                            isDisabled={dirty || active || !!plan.rules.length}
                          >
                            <span>
                              <Button
                                color={dirty || active ? "primary" : "success"}
                                variant={active ? "flat" : "solid"}
                                className={`relative min-w-28 overflow-hidden ${active ? "data-[disabled=true]:opacity-100" : ""}`}
                                isDisabled={
                                  active ||
                                  !!busy ||
                                  (dirty
                                    ? !validWeights(plan.preferenceWeights) ||
                                      !Number.isFinite(plan.threshold) ||
                                      plan.threshold < 0 ||
                                      plan.threshold > 100
                                    : !plan.rules.length)
                                }
                                isLoading={!!busy && !active}
                                size="sm"
                                startContent={
                                  active || busy ? undefined : dirty ? (
                                    <SaveOutlined />
                                  ) : (
                                    <PlayCircleOutlined />
                                  )
                                }
                                onPress={() => void handleMainAction(saved)}
                              >
                                {active ? (
                                  <>
                                    <span className="relative z-10">{runningLabel}</span>
                                    <Progress
                                      aria-label={t("comparison.plan.progressLabel")}
                                      value={percentage}
                                      className="pointer-events-none absolute inset-x-0 bottom-0"
                                      classNames={{
                                        track: "h-1 bg-primary/20",
                                        indicator: "bg-primary",
                                      }}
                                      isIndeterminate={task.status === BTaskStatus.NotStarted}
                                    />
                                  </>
                                ) : busy === "run" ? (
                                  t("comparison.plan.queued")
                                ) : dirty ? (
                                  t("common.action.save")
                                ) : (
                                  t(
                                    plan.lastRunAt
                                      ? "comparison.action.reExecute"
                                      : "comparison.action.execute",
                                  )
                                )}
                              </Button>
                            </span>
                          </Tooltip>
                          {(plan.resultGroupCount ?? 0) > 0 && (
                            <Button
                              color="warning"
                              size="sm"
                              variant="flat"
                              onPress={() => handleViewResults(saved)}
                            >
                              {t("comparison.action.viewGroups", { count: plan.resultGroupCount })}
                            </Button>
                          )}
                          {(plan.resultGroupCount ?? 0) === 0 && plan.lastRunAt != null && (
                            <Chip color="success" size="sm" variant="flat">
                              {t("comparison.label.noResultsFound")}
                            </Chip>
                          )}
                        </div>
                      </CardBody>
                    </Card>
                  </div>
                </AccordionItem>
              );
            })}
          </Accordion>
        )
      ) : (
        <div className="flex items-center justify-center min-h-[400px]">
          {loadFailed ? (
            <ToolButton onPress={() => void loadAllPlans()}>{t("common.action.retry")}</ToolButton>
          ) : (
            <Spinner size="lg" />
          )}
        </div>
      )}

      {/* Rule Modal */}
      <RuleModal
        isOpen={ruleModalOpen}
        rule={editingRule}
        onClose={() => setRuleModalOpen(false)}
        onSave={handleSaveRule}
      />
    </div>
  );
};

ComparisonPage.displayName = "ComparisonPage";

export default ComparisonPage;
