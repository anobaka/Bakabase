"use client";

import type { PaletteEntry } from "./NodePalette";
import type { ActivityDraft, CanvasSelection, EditorSeedLike, SlotFit } from "./types";
import type { components } from "@/sdk/BApi2";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { v4 as uuidv4 } from "uuid";
import {
  AiOutlineArrowLeft,
  AiOutlineExpand,
  AiOutlineHistory,
  AiOutlineMinus,
  AiOutlinePlayCircle,
  AiOutlinePlus,
} from "react-icons/ai";

import { getWorkflowActivityUI } from "../Activities";
import { getWorkflowTriggerUI } from "../Triggers";
import ItemTypePill from "../ItemTypePill";
import ManualRunModal from "../ManualRunModal";
import WorkflowRunsDrawer from "../WorkflowRunsDrawer";
import { triggerDisplayName } from "../displayNames";
import { classifyActivity } from "../activityFit";
import { descriptorAccepts, walkChain } from "../chainWalk";
import { WorkflowItemTypeIndex } from "../itemTypeRegistry";
import { workflowItemTypeDisplayName } from "../itemTypes";
import { workflowLabel } from "../builtinLabels";
import { workflowDescription } from "../metadata";
import WorkflowDiagnostics from "../WorkflowDiagnostics";
import { useDraftWorkflowValidation } from "../useWorkflowValidation";
import ParameterDefinitionsEditor from "../Parameters/ParameterDefinitionsEditor";
import {
  parameterBindingsAreValid,
  parameterDefinitionsAreValid,
  type WorkflowParameter,
} from "../Parameters/model";

import { useChainDrag } from "./useChainDrag";
import { useCanvasView } from "./useCanvasView";
import NodePalette from "./NodePalette";
import InspectorPanel from "./InspectorPanel";
import CanvasNode from "./CanvasNode";

import {useContributions} from "@/components/PluginHost/contributions";
import BApi from "@/sdk/BApi";
import { Input, Spinner, Textarea, toast } from "@/components/bakaui";
import { Button, Switch } from "@/components/bakaui-next/base";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { WorkflowActivityErrorBehavior } from "@/sdk/constants";

type WorkflowVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowDefinitionViewModel"];
type ActivityVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowActivityViewModel"];
type TriggerDescriptorVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowTriggerDescriptorViewModel"];
type ActivityDescriptorVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowActivityDescriptorViewModel"];

/** Hidden from the palette; auto-inserted (with a pinned target type) for bridge drops. */
const AI_TRANSFORM_KIND = "transform.ai.transform";

interface Props {
  /** Existing definition to edit; absent = creating. */
  workflow?: WorkflowVm;
  triggers: TriggerDescriptorVm[];
  /** Prefill for a fresh definition (template / hand-off). Ignored when editing. */
  seed?: EditorSeedLike;
  /** The same editor can stay inside a source-action workflow browser. */
  embedded?: boolean;
  onBack?: () => void;
  onSaved?: (id: number) => void | Promise<void>;
}

function activityVmToDraft(a: ActivityVm): ActivityDraft {
  return {
    clientId: uuidv4(),
    kind: a.kind,
    configJson: a.configJson,
    notes: a.notes ?? undefined,
    onItemError: a.onItemError as WorkflowActivityErrorBehavior,
    parameterBindings: a.parameterBindings ?? [],
  };
}

/**
 * The full-page three-zone workflow editor (design: docs/workflow-editor-redesign.html):
 * node palette on the left, the chain as a horizontal canvas rail in the middle with
 * magnetic insertion slots, and a fixed inspector on the right. All type inference and every
 * config form is the same code the modal editor used — only the shell changed.
 */
const WorkflowCanvasEditor: React.FC<Props> = ({
  workflow,
  triggers,
  seed,
  embedded = false,
  onBack,
  onSaved,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const contributions = useContributions();
  const { createPortal } = useBakabaseContext();
  const isEditing = !!workflow;

  const supportedTriggers = useMemo(
    () => triggers.filter((tr) => !!getWorkflowTriggerUI(tr.kind)),
    [triggers],
  );
  const initialTriggerKind =
    workflow?.triggerKind ?? seed?.triggerKind ?? supportedTriggers[0]?.kind ?? "";

  const [name, setName] = useState(
    workflow?.name ?? seed?.name ?? (seed?.nameKey ? t<string>(seed.nameKey) : ""),
  );
  // Existing user workflows keep their names; built-in edits create a localized copy.
  const displayName = workflowLabel({ name, isBuiltin: workflow?.isBuiltin }, t);
  const [description, setDescription] = useState(
    workflow
      ? workflowDescription(workflow, t)
      : seed?.descriptionKey
        ? t<string>(seed.descriptionKey)
        : "",
  );
  const [triggerKind, setTriggerKind] = useState(initialTriggerKind);
  const [enabled, setEnabled] = useState(workflow?.enabled ?? true);
  const triggerUi = useMemo(() => getWorkflowTriggerUI(triggerKind), [triggerKind]);
  const [filter, setFilter] = useState<unknown>(() => {
    if (!triggerUi) return null;

    return workflow?.triggerFilterJson
      ? triggerUi.parseFilter(workflow.triggerFilterJson)
      : triggerUi.defaultFilter();
  });
  const [drafts, setDrafts] = useState<ActivityDraft[]>(
    () => workflow?.activities?.map(activityVmToDraft) ?? seed?.drafts ?? [],
  );
  const [selection, setSelection] = useState<CanvasSelection | null>("trigger");
  const [parameters, setParameters] = useState<WorkflowParameter[]>(
    workflow?.parameters ?? seed?.parameters ?? [],
  );
  const [parameterInputsValid, setParameterInputsValid] = useState(true);
  const [saving, setSaving] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);

  // Descriptors + item types, fetched once (static within a session).
  const [allDescriptors, setAllDescriptors] = useState<ActivityDescriptorVm[] | null>(null);
  const [itemTypes, setItemTypes] = useState<WorkflowItemTypeIndex | null>(null);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const [actRsp, typeRsp] = await Promise.all([
        BApi.workflow.getWorkflowActivities(),
        BApi.workflow.getWorkflowItemTypes(),
      ]);

      if (cancelled) return;
      setAllDescriptors((actRsp.data ?? []) as ActivityDescriptorVm[]);
      setItemTypes(new WorkflowItemTypeIndex((typeRsp.data ?? []) as never[]));
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const descriptorByKind = useMemo(
    () => new Map((allDescriptors ?? []).map((a) => [a.kind, a] as const)),
    [allDescriptors],
  );

  const startItemType = useMemo(
    () => (triggerUi && filter !== null ? triggerUi.resolveOutputItemType(filter) : null),
    [triggerUi, filter],
  );

  const chain = useMemo(
    () =>
      startItemType === null || itemTypes === null
        ? null
        : walkChain(
            startItemType,
            drafts.map((a) => ({ kind: a.kind, configJson: a.configJson })),
            descriptorByKind,
            itemTypes,
          ),
    [startItemType, drafts, descriptorByKind, itemTypes, contributions],
  );

  /** Type entering each slot position 0..n over the current chain. */
  const slotTypes = useMemo(() => {
    if (!startItemType || !chain) return null;
    const types = [startItemType];

    for (const step of chain.steps) types.push(step.typeAfter);

    return types;
  }, [startItemType, chain]);

  const aiAvailable = useMemo(
    () =>
      !!getWorkflowActivityUI(AI_TRANSFORM_KIND) &&
      (allDescriptors ?? []).some((d) => d.kind === AI_TRANSFORM_KIND),
    [allDescriptors],
  );

  const itemTypeName = (tag: string) =>
    workflowItemTypeDisplayName(t, tag, itemTypes?.get(tag)?.displayName);

  // Palette: every activity (except the hidden AI bridge) grouped, with tail-fit / reason.
  const paletteEntries = useMemo<PaletteEntry[]>(() => {
    if (!allDescriptors || !chain || !itemTypes) return [];
    const tail = chain.typeAfter;

    return allDescriptors
      .filter((d) => d.kind !== AI_TRANSFORM_KIND)
      .filter((d) => !!getWorkflowActivityUI(d.kind))
      .map((d) => {
        const fitResult = classifyActivity(d, tail, itemTypes);
        const fit =
          fitResult === null || (fitResult.fit === "bridge" && !aiAvailable) ? null : fitResult.fit;

        return {
          descriptor: d,
          fit,
          reason:
            fit === null
              ? t<string>("workflow.editor.palette.incompatibleReason", {
                  current: itemTypeName(tail),
                  accepts: (d.acceptedInputItemTypes ?? [])
                    .map((x) => itemTypeName(x))
                    .concat(d.acceptedItemInterface ? [d.acceptedItemInterface] : [])
                    .join(" / "),
                })
              : undefined,
        };
      });
  }, [allDescriptors, chain, itemTypes, aiAvailable, t, contributions]);

  const newDraft = (kind: string, configJson?: string): ActivityDraft => {
    const ui = getWorkflowActivityUI(kind);

    return {
      clientId: uuidv4(),
      kind,
      configJson: configJson ?? (ui ? ui.serializeConfig(ui.defaultConfig()) : "{}"),
      onItemError: WorkflowActivityErrorBehavior.Fail,
    };
  };

  const bridgeDraft = (targetItemType: string): ActivityDraft | null => {
    const aiUi = getWorkflowActivityUI(AI_TRANSFORM_KIND);

    if (!aiUi) return null;

    return {
      clientId: uuidv4(),
      kind: AI_TRANSFORM_KIND,
      configJson: aiUi.serializeConfig({
        ...(aiUi.defaultConfig() as object),
        targetItemType,
      } as never),
      onItemError: WorkflowActivityErrorBehavior.Fail,
    };
  };

  /** Insert a palette node at a slot, adding the AI bridge in front when needed. */
  const insertAt = (kind: string, slot: number, fit: Exclude<SlotFit, null>) => {
    const descriptor = descriptorByKind.get(kind);

    setDrafts((arr) => {
      const next = [...arr];
      const inserted: ActivityDraft[] = [];

      if (fit === "bridge") {
        const target = descriptor?.acceptedInputItemTypes?.[0];
        const ai = target ? bridgeDraft(target) : null;

        if (ai) inserted.push(ai);
      }
      inserted.push(newDraft(kind));
      next.splice(slot, 0, ...inserted);
      setSelection(slot + inserted.length - 1);

      return next;
    });
  };

  const moveTo = (fromIdx: number, slot: number) => {
    setDrafts((arr) => {
      if (slot === fromIdx || slot === fromIdx + 1) return arr;
      const next = [...arr];
      const [node] = next.splice(fromIdx, 1);
      const to = slot > fromIdx ? slot - 1 : slot;

      next.splice(to, 0, node!);
      setSelection(to);

      return next;
    });
  };

  const removeAt = (idx: number) => {
    setDrafts((arr) => arr.filter((_, i) => i !== idx));
    setSelection((sel) =>
      typeof sel === "number" ? (sel === idx ? null : sel > idx ? sel - 1 : sel) : sel,
    );
  };

  const drag = useChainDrag({
    // Palette drops magnetize only onto slots the node fits (validity IS the magnetism);
    // moving an existing node is always allowed — the chain walk flags any resulting
    // incompatibility in red, same as the previous editor's reorder behavior.
    getSlotFit: (kind, slotIdx, fromIdx): SlotFit => {
      if (fromIdx != null) return "direct";
      if (!slotTypes || !itemTypes) return null;
      const descriptor = descriptorByKind.get(kind);
      const typeBefore = slotTypes[slotIdx];

      if (!descriptor || typeBefore === undefined) return null;
      if (descriptorAccepts(descriptor, typeBefore, itemTypes)) return "direct";
      if ((descriptor.acceptedInputItemTypes ?? []).length === 1 && aiAvailable) return "bridge";

      return null;
    },
    onDrop: (dragState, slotIdx, fit, removed) => {
      if (removed && dragState.fromIdx != null) {
        removeAt(dragState.fromIdx);

        return;
      }
      if (slotIdx == null || fit == null) return;
      if (dragState.fromIdx == null) insertAt(dragState.kind, slotIdx, fit);
      else moveTo(dragState.fromIdx, slotIdx);
    },
    onNodeClick: (idx) => setSelection(idx),
    onPaletteClick: (kind) => {
      const entry = paletteEntries.find((x) => x.descriptor.kind === kind);

      if (entry?.fit) insertAt(kind, drafts.length, entry.fit);
    },
  });

  const canvasView = useCanvasView(drag.canvasRef, allDescriptors !== null && itemTypes !== null);

  // ---- validation (same rules as before) ----
  const isNameValid = name.trim().length > 0;
  const isTriggerValid = triggerKind.length > 0 && !!triggerUi;
  const isActivityConfigsValid = drafts.every((a) => {
    const ui = getWorkflowActivityUI(a.kind);

    if (!ui) return false;
    try {
      // Required invocation values may not exist until the caller starts the workflow.
      // Bound fields are validated against the contract here and by the server after resolution.
      if (a.parameterBindings?.length)
        return parameterBindingsAreValid(a.configJson, a.parameterBindings, parameters);
      return ui.isValid(ui.parseConfig(a.configJson));
    } catch {
      return false;
    }
  });
  const isChainValid = chain?.allCompatible ?? false;
  const areParametersValid = parameterInputsValid && parameterDefinitionsAreValid(parameters);
  const isValid =
    isNameValid && isTriggerValid && isActivityConfigsValid && isChainValid && areParametersValid;

  const lintMessage = !isNameValid
    ? t<string>("workflow.validation.nameRequired")
    : !areParametersValid
      ? t<string>("workflow.parameters.invalid")
      : !isChainValid
        ? t<string>("workflow.editor.lint.chainBroken")
        : !isActivityConfigsValid
          ? t<string>("workflow.editor.lint.configIncomplete")
          : !drafts.some((a) => getWorkflowActivityUI(a.kind)?.category != null)
            ? drafts.length === 0
              ? t<string>("workflow.editor.lint.noActivities")
              : ""
            : "";

  const validation = useDraftWorkflowValidation({
    triggerKind,
    parameters,
    triggerFilterJson: triggerUi?.serializeFilter(filter) ?? undefined,
    activities: drafts.map(({ clientId, ...draft }) => ({
      ...draft,
      nodeId: clientId,
      parameterBindings: draft.parameterBindings ?? [],
    })),
  });

  const handleSave = async () => {
    if (!isValid || !triggerUi || saving) return;
    setSaving(true);
    const payload = {
      name: workflow?.isBuiltin
        ? t<string>("workflow.editor.copyName", { name: displayName })
        : name,
      description,
      triggerFilterJson: triggerUi.serializeFilter(filter) ?? undefined,
      enabled,
      parameters,
      activities: drafts.map((a) => ({
        kind: a.kind,
        configJson: a.configJson,
        notes: a.notes ?? undefined,
        onItemError: a.onItemError,
        parameterBindings: a.parameterBindings ?? [],
      })),
    };

    try {
      let savedId = workflow?.id;
      if (isEditing && !workflow?.isBuiltin) {
        const rsp = await BApi.workflow.patchWorkflow(workflow!.id, payload);

        if (rsp.code) throw new Error(rsp.message ?? "save failed");
      } else {
        const rsp = await BApi.workflow.addWorkflow({ ...payload, triggerKind });

        if (rsp.code || !rsp.data) throw new Error(rsp.message ?? "save failed");
        savedId = rsp.data.id;
        // A modal host owns its navigation; the standalone editor keeps its existing route.
        if (!onSaved) navigate(`/workflows/editor?id=${savedId}`, { replace: true });
      }
      toast.success(t<string>("workflow.editor.saved"));
      if (savedId != null) await onSaved?.(savedId);
    } catch (e: any) {
      toast.danger(e?.message ?? String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    if (!workflow) return;
    const trigger = triggers.find((x) => x.kind === workflow.triggerKind);

    if (trigger?.supportsManualRun === false) {
      const entry = getWorkflowTriggerUI(workflow.triggerKind)?.runEntry;

      if (entry) navigate(entry.path);

      return;
    }

    if (trigger && (trigger.requiresManualPayload || workflow.parameters?.length)) {
      createPortal(ManualRunModal, {
        workflowId: workflow.id,
        workflowName: displayName,
        trigger,
        onRan: () => setRunsOpen(true),
      });

      return;
    }
    const rsp = await BApi.workflow.runWorkflowManually(workflow.id, {});

    if (!rsp.code) {
      toast.success(t<string>("workflow.manualRun.started"));
      setRunsOpen(true);
    }
  };

  const onTriggerKindChange = (next: string) => {
    setTriggerKind(next);
    const ui = getWorkflowTriggerUI(next);

    setFilter(ui ? ui.defaultFilter() : null);
    setDrafts([]);
    setSelection("trigger");
  };

  if (allDescriptors === null || itemTypes === null) {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }

  const TriggerSummary = triggerUi?.FilterSummary;
  const runTrigger = triggers.find((item) => item.kind === workflow?.triggerKind);
  const managedRun = runTrigger?.supportsManualRun === false;
  const runEntry = getWorkflowTriggerUI(workflow?.triggerKind ?? "")?.runEntry;

  return (
    <div
      className={`bk-workflow-editor flex min-h-0 min-w-0 flex-col gap-0 ${embedded ? "h-[75dvh] min-h-[32rem]" : "h-[calc(100vh-16px)]"}`}
    >
      {/* Top bar */}
      <div className="flex flex-wrap items-center gap-2 px-1 pb-2">
        <Button
          iconOnly
          aria-label={t("workflow.browser.back")}
          intent="ghost"
          size="sm"
          onPress={() => (onBack ? onBack() : navigate("/workflows"))}
        >
          <AiOutlineArrowLeft />
        </Button>
        <Input
          aria-label={t<string>("workflow.field.name")}
          className="w-56 max-w-full"
          isInvalid={!isNameValid}
          isReadOnly={workflow?.isBuiltin}
          placeholder={t<string>("workflow.field.name")}
          size="sm"
          value={displayName}
          onValueChange={setName}
        />
        <Switch isSelected={enabled} onValueChange={setEnabled}>
          <span className="text-xs">{t<string>("workflow.field.enabled")}</span>
        </Switch>
        {lintMessage && <span className="text-xs text-warning">{lintMessage}</span>}
        <div className="flex-1" />
        {isEditing && (
          <>
            <Button size="sm" startContent={<AiOutlineHistory />} onPress={() => setRunsOpen(true)}>
              {t<string>("workflow.runs.title")}
            </Button>
            <Button
              isDisabled={!runTrigger || (managedRun && !runEntry)}
              size="sm"
              startContent={<AiOutlinePlayCircle />}
              onPress={handleRun}
            >
              {t<string>(
                managedRun
                  ? (runEntry?.labelKey ?? "workflow.entry.managed")
                  : "workflow.manualRun.tooltip",
              )}
            </Button>
          </>
        )}
        <Button
          intent="primary"
          isDisabled={!isValid}
          isLoading={saving}
          size="sm"
          onPress={handleSave}
        >
          {t<string>(workflow?.isBuiltin ? "workflow.editor.saveAsCopy" : "workflow.editor.save")}
        </Button>
      </div>

      {workflow?.isBuiltin && (
        <p className="mb-2 px-1 text-xs leading-relaxed text-default-500">
          {t<string>("workflow.editor.builtinCopyHint")}
        </p>
      )}
      <details className="bk-page-surface mb-2 rounded-lg bg-default-50 px-3 py-2">
        <summary className="w-fit cursor-pointer text-xs font-medium text-default-600">
          {t<string>("workflow.field.description")}
        </summary>
        <Textarea
          className="mt-2"
          isReadOnly={workflow?.isBuiltin}
          label={t<string>("workflow.field.description")}
          minRows={2}
          placeholder={t<string>("workflow.field.descriptionPlaceholder")}
          value={description}
          onValueChange={setDescription}
        />
      </details>
      <ParameterDefinitionsEditor
        parameters={parameters}
        onChange={setParameters}
        onValidityChange={setParameterInputsValid}
      />
      {/* Three zones */}
      <div className="bk-page-surface bk-workflow-layout flex-1 min-h-0 grid grid-cols-[230px_minmax(0,1fr)_300px] max-md:grid-cols-1 gap-0 border border-default-200 rounded-xl overflow-hidden">
        {/* Palette */}
        <div className="border-r border-default-200 max-md:border-r-0 max-md:border-b p-2 min-h-0">
          <NodePalette
            entries={paletteEntries}
            onAdd={(entry) =>
              entry.fit && insertAt(entry.descriptor.kind, drafts.length, entry.fit)
            }
            onDragStart={(ev, kind) => drag.startPaletteDrag(ev, kind)}
          />
        </div>

        {/* Canvas: a pan/zoom viewport — the chain lives on a transformed world layer, the
            dot grid follows the view, and dragging empty space pans. */}
        <div
          ref={drag.canvasRef}
          className="bk-workflow-canvas relative min-h-0 min-w-0 overflow-hidden touch-none cursor-grab"
          style={{
            backgroundImage:
              "radial-gradient(circle at 1px 1px, var(--bk-line, hsl(var(--heroui-default-300))) 1px, transparent 0)",
            backgroundSize: "22px 22px",
          }}
          onPointerDown={canvasView.onPanPointerDown}
        >
          <div ref={canvasView.worldRef} className="w-max origin-top-left will-change-transform">
            <div className="flex items-center min-h-[140px] w-max pr-8">
              {/* Trigger node */}
              <div
                className={`rounded-xl border-1.5 border-secondary/50 bg-content1 px-3 py-2 min-w-[150px] max-w-[220px]
                cursor-pointer select-none shrink-0 ${selection === "trigger" ? "ring-2 ring-primary/60" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => setSelection("trigger")}
                onKeyDown={(e) => e.key === "Enter" && setSelection("trigger")}
              >
                <div className="text-[10px] tracking-wide text-secondary">
                  {t<string>("workflow.editor.category.trigger")}
                </div>
                <div className="text-[13px] font-semibold leading-tight">
                  {triggerDisplayName(
                    t,
                    triggerKind,
                    triggers.find((x) => x.kind === triggerKind)?.displayName,
                  )}
                </div>
                <div className="text-[10.5px] text-default-500 truncate max-w-[200px]">
                  {TriggerSummary && filter != null ? <TriggerSummary filter={filter} /> : null}
                </div>
              </div>

              {startItemType && (
                <ItemTypePill horizontal index={itemTypes} itemType={startItemType} />
              )}

              <Slot active={drag.activeSlot?.index === 0} index={0} />

              {drafts.map((draft, i) => (
                <React.Fragment key={draft.clientId}>
                  <CanvasNode
                    descriptor={descriptorByKind.get(draft.kind)}
                    draft={draft}
                    dragSource={drag.dragging?.fromIdx === i}
                    hasValidationError={validation.result?.diagnostics.some(
                      (diagnostic) =>
                        diagnostic.severity === "error" &&
                        (diagnostic.nodeId === draft.clientId || diagnostic.nodeIndex === i),
                    )}
                    incompatible={chain ? !chain.steps[i]?.compatible : false}
                    index={i}
                    selected={selection === i}
                    onDelete={() => removeAt(i)}
                    onMove={(direction) => {
                      const to = direction === -1 ? i - 1 : i + 2;

                      if (to >= 0 && to <= drafts.length) moveTo(i, to);
                    }}
                    onPointerDown={(ev) => drag.startNodeDrag(ev, draft.kind, i)}
                    onSelect={() => setSelection(i)}
                  />
                  {chain && (
                    <ItemTypePill
                      horizontal
                      index={itemTypes}
                      invalid={i + 1 < drafts.length && !chain.steps[i + 1]?.compatible}
                      itemType={chain.steps[i].typeAfter}
                    />
                  )}
                  <Slot active={drag.activeSlot?.index === i + 1} index={i + 1} />
                </React.Fragment>
              ))}

              {/* End cap / empty-state guidance */}
              <div className="rounded-xl border-1.5 border-dashed border-default-300 px-3 py-2 text-[11.5px] text-default-500 min-w-[130px] max-w-[210px] shrink-0">
                {drafts.length === 0
                  ? t<string>("workflow.editor.canvas.empty")
                  : t<string>("workflow.editor.canvas.end")}
              </div>
            </div>
          </div>

          {/* View toolbar — fixed to the canvas, outside the transformed world. */}
          <div className="bk-page-surface absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-lg border border-default-200 bg-content1/85 backdrop-blur px-1 py-0.5">
            <Button
              iconOnly
              aria-label={t<string>("workflow.editor.canvas.zoomOut")}
              intent="ghost"
              size="sm"
              title={t<string>("workflow.editor.canvas.zoomOut")}
              onPress={canvasView.zoomOut}
            >
              <AiOutlineMinus />
            </Button>
            <Button
              className="min-w-12 px-1 text-xs text-default-500"
              intent="ghost"
              size="sm"
              title={t<string>("workflow.editor.canvas.resetZoom")}
              onPress={canvasView.resetZoom}
            >
              {canvasView.zoomPct}%
            </Button>
            <Button
              iconOnly
              aria-label={t<string>("workflow.editor.canvas.zoomIn")}
              intent="ghost"
              size="sm"
              title={t<string>("workflow.editor.canvas.zoomIn")}
              onPress={canvasView.zoomIn}
            >
              <AiOutlinePlus />
            </Button>
            <Button
              iconOnly
              aria-label={t<string>("workflow.editor.canvas.fit")}
              intent="ghost"
              size="sm"
              title={t<string>("workflow.editor.canvas.fit")}
              onPress={canvasView.fit}
            >
              <AiOutlineExpand />
            </Button>
          </div>

          {/* Remove zone — appears while dragging an existing node; pinned to the canvas. */}
          <div
            data-remove-zone
            className={`absolute bottom-2 left-1/2 -translate-x-1/2 z-10 rounded-lg border-1.5 border-dashed border-danger
              px-5 py-1 text-xs text-danger transition-opacity
              ${drag.dragging && drag.dragging.fromIdx != null ? "opacity-100" : "opacity-0 pointer-events-none"}
              ${drag.overRemove ? "bg-danger/20" : "bg-danger/5"}`}
          >
            {t<string>("workflow.editor.canvas.removeZone")}
          </div>
        </div>

        {/* Inspector */}
        <div className="border-l border-default-200 max-md:border-l-0 max-md:border-t p-3 min-h-0 overflow-y-auto">
          <div className="mb-4 border-b border-default-200 pb-3">
            <WorkflowDiagnostics
              failed={validation.failed}
              loading={validation.loading}
              result={validation.result}
              onCheck={validation.retry}
              onSelectNode={setSelection}
            />
          </div>
          <InspectorPanel
            parameters={parameters}
            descriptors={allDescriptors}
            drafts={drafts}
            filter={filter}
            selection={selection}
            triggerKind={triggerKind}
            triggerLocked={isEditing}
            triggers={supportedTriggers}
            onDraftChange={(idx, next) =>
              setDrafts((arr) => arr.map((a, i) => (i === idx ? next : a)))
            }
            onFilterChange={setFilter}
            onTriggerKindChange={onTriggerKindChange}
          />
        </div>
      </div>

      {workflow && (
        <WorkflowRunsDrawer
          isOpen={runsOpen}
          triggerKind={workflow.triggerKind}
          workflowDefinitionId={workflow.id}
          workflowName={displayName}
          onClose={() => setRunsOpen(false)}
        />
      )}
    </div>
  );
};

/** One insertion point. Zero width until the magnetic search activates it. */
const Slot: React.FC<{ index: number; active: boolean }> = ({ index, active }) => (
  <div
    className={`shrink-0 flex items-center justify-center overflow-visible transition-all duration-150
      ${active ? "w-[112px]" : "w-2"}`}
    data-slot={index}
  >
    <div
      className={`h-[84px] rounded-xl border-2 border-dashed transition-all duration-150
        ${active ? "w-[100px] border-primary bg-primary/10 shadow-[0_0_14px] shadow-primary/40" : "w-0 border-transparent"}`}
    />
  </div>
);

WorkflowCanvasEditor.displayName = "WorkflowCanvasEditor";

export default WorkflowCanvasEditor;
