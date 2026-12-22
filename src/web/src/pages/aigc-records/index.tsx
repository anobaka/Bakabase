"use client";

import type {
  BakabaseModulesAIModelsDbAigcArtifactDbModel,
  BakabaseModulesAIModelsDbAigcGenerationRunDbModel,
  BakabaseModulesAIModelsDbAigcGeneratorDbModel,
  BakabaseModulesAIModelsDomainAigcGeneratorView,
} from "@/sdk/Api";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Accordion,
  AccordionItem,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { AiOutlineDelete, AiOutlineFolderOpen, AiOutlineStop } from "react-icons/ai";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button, Chip } from "@/components/bakaui-next/base";
import { toast } from "@/components/bakaui";
import { Select } from "@/components/bakaui-next/advanced/Select";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import ConfirmModal from "@/components/ConfirmModal";
import { selectTasks, useBTasksStore } from "@/stores/bTasks";
import BApi from "@/sdk/BApi";
import { usePageLoad } from "@/hooks/usePageLoad";

type Run = BakabaseModulesAIModelsDbAigcGenerationRunDbModel;
type Artifact = BakabaseModulesAIModelsDbAigcArtifactDbModel;
type Generator = BakabaseModulesAIModelsDbAigcGeneratorDbModel;

const STATUS_TONES: Record<number, "neutral" | "accent" | "success" | "danger" | "warning"> = {
  1: "neutral", // Pending
  2: "accent", // Running
  3: "success", // Succeeded
  4: "danger", // Failed
  5: "warning", // Imported
  6: "neutral", // Cancelled
};

const RUN_STATUS_PENDING = 1;
const RUN_STATUS_RUNNING = 2;
const isStoppable = (status: number) =>
  status === RUN_STATUS_PENDING || status === RUN_STATUS_RUNNING;

const AIGC_RUN_BTASK_PREFIX = "AigcGenerationRun:";

const AigcRecordsPage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [runs, setRuns] = useState<Run[]>([]);
  const [artifactsByRun, setArtifactsByRun] = useState<Record<number, Artifact[]>>({});
  const [generators, setGenerators] = useState<Generator[]>([]);
  const [filterGeneratorId, setFilterGeneratorId] = useState<number | null>(null);

  const load = useCallback(async () => {
    const [rr, gr] = await Promise.all([
      BApi.aigc.getAigcRuns({ generatorId: filterGeneratorId ?? undefined } as any),
      BApi.aigc.getAllAigcGenerators(),
    ]);

    if (rr.code) return false;
    if (rr.data) setRuns(rr.data);
    if (!gr.code && gr.data) {
      setGenerators(
        gr.data.map((v: BakabaseModulesAIModelsDomainAigcGeneratorView) => v.generator),
      );
    }
  }, [filterGeneratorId]);

  const initialLoad = usePageLoad(load, [load]);

  // Real-time refresh hook: every AigcGenerationRun has a 1:1 BTask
  // (id = "AigcGenerationRun:<runId>") whose state is pushed via WebGuiHub SignalR
  // into the BTasks store. We watch the set + statuses of those tasks; whenever the
  // fingerprint changes (new run appears, status transitions Pending→Running→…), we
  // reload. Percentage ticks don't change the fingerprint, so we don't re-fetch on
  // every progress update.
  const bTasks = useBTasksStore(selectTasks);
  const aigcBTaskFingerprint = useMemo(
    () =>
      bTasks
        .filter((t) => typeof t.id === "string" && t.id.startsWith(AIGC_RUN_BTASK_PREFIX))
        .map((t) => `${t.id}:${t.status}`)
        .sort()
        .join("|"),
    [bTasks],
  );

  useEffect(() => {
    // Skip the initial-empty render so we don't double-fire alongside the mount load above.
    if (!aigcBTaskFingerprint) return;
    load();
  }, [aigcBTaskFingerprint, load]);

  if (initialLoad) return initialLoad;

  const loadArtifacts = async (runId: number) => {
    if (artifactsByRun[runId]) return;
    const r = await BApi.aigc.getAigcArtifacts({ runId } as any);

    if (!r.code && r.data) {
      setArtifactsByRun((prev) => ({ ...prev, [runId]: r.data! }));
    }
  };

  const generatorName = (id: number) => generators.find((g) => g.id === id)?.name ?? `#${id}`;
  const tStatus = (n: number) => t<string>(`aigc.runStatus.${n}`);

  const handleDeleteRun = async (id: number) => {
    const r = await BApi.aigc.deleteAigcRun(id);

    if (!r.code) {
      toast.success(t<string>("common.success.saved"));
      setArtifactsByRun((prev) => {
        const n = { ...prev };

        delete n[id];

        return n;
      });
      await load();
    } else {
      toast.danger(r.message || t<string>("aigc.records.deleteFailed"));
    }
  };

  const handleStopRun = async (id: number) => {
    const r = await BApi.aigc.stopAigcRun(id);

    if (!r.code) {
      toast.success(t<string>("aigc.records.stopRequested"));
      await load();
    } else {
      toast.danger(r.message || t<string>("aigc.records.stopFailed"));
    }
  };

  const handleDeleteArtifact = (runId: number, artifactId: number) => {
    createPortal(ConfirmModal, {
      title: t<string>("common.action.delete"),
      message: t<string>("aigc.records.confirmDeleteArtifact"),
      destructive: true,
      onConfirm: async () => {
        const r = await BApi.aigc.deleteAigcArtifact(artifactId);

        if (!r.code) {
          toast.success(t<string>("common.success.saved"));
          setArtifactsByRun((prev) => {
            const n = { ...prev };

            delete n[runId];

            return n;
          });
          await load();
        } else {
          toast.danger(r.message || t<string>("aigc.records.deleteFailed"));
        }
      },
    });
  };

  return (
    <div className="bk-page flex min-w-0 flex-col gap-4">
      <PageHeader
        actions={
          <div className="w-64 max-w-full min-w-0">
            <Select
              clearable
              label={t<string>("aigc.records.filterByConfig")}
              options={[
                { label: t<string>("aigc.records.allConfigs"), value: "all" },
                ...generators.map((g) => ({ label: g.name, value: String(g.id) })),
              ]}
              placeholder={t<string>("aigc.records.allConfigs")}
              value={filterGeneratorId != null ? String(filterGeneratorId) : ""}
              onValueChange={(v) => {
                setFilterGeneratorId(v && v !== "all" ? Number(v) : null);
              }}
            />
          </div>
        }
        icon="ai"
        title={t<string>("aigc.records.title")}
      />

      <Accordion
        className="px-0"
        itemClasses={{
          base: "bk-page-surface min-w-0 shadow-none",
          titleWrapper: "min-w-0",
          content: "min-w-0",
        }}
        variant="splitted"
        onSelectionChange={(keys) => {
          if (keys === "all") return;
          const set = keys as Set<string>;

          set.forEach((k) => loadArtifacts(Number(k)));
        }}
      >
        {runs.map((r) => {
          const arts = artifactsByRun[r.id] ?? [];

          return (
            <AccordionItem
              key={r.id}
              aria-label={`Run ${r.id}`}
              title={
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-mono">#{r.id}</span>
                  {/* Inline actions. Wrapper stops propagation so clicks don't toggle the accordion. */}
                  <div
                    className="flex items-center gap-1"
                    role="button"
                    tabIndex={0}
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.stopPropagation();
                      }
                    }}
                  >
                    {isStoppable(r.status) && (
                      <Button
                        iconOnly
                        aria-label={t<string>("aigc.records.stopRun")}
                        intent="ghost"
                        size="sm"
                        title={t<string>("aigc.records.stopRun")}
                        onPress={() => handleStopRun(r.id)}
                      >
                        <AiOutlineStop className="text-lg text-[var(--bk-warning)]" />
                      </Button>
                    )}
                    <Button
                      iconOnly
                      aria-label={t<string>("aigc.records.deleteRun")}
                      intent="danger"
                      size="sm"
                      title={t<string>("aigc.records.deleteRun")}
                      onPress={() => handleDeleteRun(r.id)}
                    >
                      <AiOutlineDelete className="text-lg" />
                    </Button>
                  </div>
                  <Chip tone={STATUS_TONES[r.status] ?? "neutral"}>{tStatus(r.status)}</Chip>
                  <span className="text-sm text-default-500">{generatorName(r.generatorId)}</span>
                  {r.createdAt && (
                    <span className="text-xs text-default-400">
                      {new Date(r.createdAt).toLocaleString()}
                    </span>
                  )}
                  {r.errorMessage && (
                    <span className="text-xs text-danger truncate min-w-0 max-w-md">
                      {r.errorMessage}
                    </span>
                  )}
                </div>
              }
            >
              <div className="flex min-w-0 flex-col gap-3">
                {r.prompt && (
                  <div>
                    <div className="text-xs text-default-400">
                      {t<string>("aigc.records.prompt")}
                    </div>
                    <div className="text-sm whitespace-pre-wrap break-words">{r.prompt}</div>
                  </div>
                )}
                <Table
                  removeWrapper
                  aria-label={`artifacts for run ${r.id}`}
                  classNames={{
                    base: "min-w-0 overflow-x-auto",
                    thead: "max-sm:sr-only",
                    tr: "max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)] max-sm:items-center",
                    td: "max-sm:px-1",
                  }}
                >
                  <TableHeader>
                    <TableColumn>#</TableColumn>
                    <TableColumn>{t<string>("aigc.records.path")}</TableColumn>
                    <TableColumn>{t<string>("aigc.records.resource")}</TableColumn>
                    <TableColumn>&nbsp;</TableColumn>
                  </TableHeader>
                  <TableBody emptyContent={t<string>("common.empty")}>
                    {arts.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell>{a.ordinalInRun}</TableCell>
                        <TableCell>
                          <div className="flex min-w-0 items-center gap-1 sm:min-w-48">
                            <Button
                              iconOnly
                              aria-label={t<string>("aigc.records.openArtifact")}
                              intent="ghost"
                              size="sm"
                              title={t<string>("aigc.records.openArtifact")}
                              onPress={async () => {
                                const rsp = await BApi.aigc.openAigcArtifact(a.id);

                                if (rsp.code) toast.danger(rsp.message || String(rsp.code));
                              }}
                            >
                              <AiOutlineFolderOpen className="text-base" />
                            </Button>
                            <span className="font-mono text-xs break-all">{a.relativePath}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="sm:hidden">{t<string>("aigc.records.resource")} </span>
                          {a.resourceId ? `#${a.resourceId}` : "-"}
                        </TableCell>
                        <TableCell>
                          <Button
                            intent="danger"
                            size="sm"
                            startContent={<AiOutlineDelete />}
                            onPress={() => handleDeleteArtifact(r.id, a.id)}
                          >
                            {t<string>("common.action.delete")}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </AccordionItem>
          );
        })}
      </Accordion>
    </div>
  );
};

export default AigcRecordsPage;
