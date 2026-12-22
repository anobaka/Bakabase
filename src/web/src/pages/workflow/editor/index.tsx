"use client";

import "@/pages/toolPages.css";
import type { EditorSeedLike } from "@/components/Workflow/CanvasEditor/types";
import type { components } from "@/sdk/BApi2";

import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import WorkflowCanvasEditor from "@/components/Workflow/CanvasEditor";
import {
  EDITOR_TEMPLATES,
  seedToDrafts,
  takeStoredSeed,
} from "@/components/Workflow/CanvasEditor/templates";
import BApi from "@/sdk/BApi";
import { usePageLoad } from "@/hooks/usePageLoad";

type WorkflowVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowDefinitionViewModel"];
type TriggerDescriptorVm =
  components["schemas"]["Bakabase.Modules.Workflow.Abstractions.Models.View.WorkflowTriggerDescriptorViewModel"];

/**
 * /workflows/editor — the full-page canvas editor. `?id=` edits an existing definition,
 * `?template=` prefills a fresh one (e.g. fileCleaning), `?seed=1` consumes a one-shot
 * hand-off another page left in sessionStorage (File Name Modifier's "upgrade").
 */
const WorkflowEditorPage: React.FC = () => {
  const [params] = useSearchParams();

  // A different definition needs its own request and editor state, including on failure.
  return <LoadWorkflow key={params.get("id") ?? "new"} params={params} />;
};

function LoadWorkflow({ params }: { params: URLSearchParams }) {
  const id = params.get("id");
  const templateId = params.get("template");
  const hasStoredSeed = params.get("seed") === "1";

  const [workflow, setWorkflow] = useState<WorkflowVm>();
  const [triggers, setTriggers] = useState<TriggerDescriptorVm[]>([]);

  // Resolved once on mount — the stored seed is one-shot and must not be re-read on rerenders.
  const seed = useMemo<EditorSeedLike | undefined>(() => {
    if (id) return undefined;
    const raw = hasStoredSeed ? takeStoredSeed() : templateId ? EDITOR_TEMPLATES[templateId] : null;

    if (!raw) return undefined;

    return {
      name: raw.name,
      nameKey: raw.nameKey,
      descriptionKey: raw.descriptionKey,
      triggerKind: raw.triggerKind,
      drafts: seedToDrafts(raw),
    };
  }, []);

  const initialLoad = usePageLoad(async (signal) => {
    const [trigRsp, wfRsp] = await Promise.all([
      BApi.workflow.getWorkflowTriggers({ signal }),
      id ? BApi.workflow.getWorkflow(parseInt(id, 10), { signal }) : null,
    ]);

    if (signal.aborted) return;
    if (trigRsp.code || wfRsp?.code || (id && !wfRsp?.data)) return false;
    setTriggers((trigRsp.data ?? []) as TriggerDescriptorVm[]);
    setWorkflow((wfRsp?.data ?? undefined) as WorkflowVm | undefined);
  });

  if (initialLoad) return initialLoad;

  return <WorkflowCanvasEditor seed={seed} triggers={triggers} workflow={workflow} />;
}

export default WorkflowEditorPage;
