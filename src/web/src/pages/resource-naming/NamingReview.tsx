import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { namingMessage } from "./namingMessage";
import NamingGroupEditor from "./NamingGroupEditor";
import EpisodeGuideEvidence from "./EpisodeGuideEvidence";
import ExternalLink from "@/components/ExternalLink";
import DiffHighlight from "@/components/FileNameModifier/DiffHighlight";
import {
  Accordion,
  AccordionItem,
  Button,
  Checkbox,
  Chip,
  Input,
  Pagination,
} from "@/components/bakaui";
import { extractErrorMessage } from "@/components/utils";
import BApi from "@/sdk/BApi";
import { openMovePanel } from "@/stores/resourceMovePanel";
import { browserExternalUrl } from "@/utils/openExternalUrl";

export type NamingPlan = NonNullable<
  Awaited<ReturnType<typeof BApi.resourceNaming.previewResourceNaming>>["data"]
>;
type Result = NonNullable<
  Awaited<ReturnType<typeof BApi.resourceNaming.applyResourceNaming>>["data"]
>;

const pageSize = 20;
type NamingRow = NamingPlan["items"][number] & { targetName: string; selected: boolean };

function reviewRows(plan: NamingPlan, previous: NamingRow[] = []): NamingRow[] {
  const byId = new Map(previous.map((row) => [row.id, row]));
  return plan.items.map((item) => {
    const old = byId.get(item.id);
    return {
      ...item,
      targetName: old?.targetName ?? item.suggestedName ?? "",
      selected: Boolean(old?.selected && item.status !== "blocked"),
    };
  });
}

const statusColors = {
  ready: "primary",
  review: "warning",
  conflict: "danger",
  blocked: "danger",
  unchanged: "default",
} as const;

export default function NamingReview({
  plan: initialPlan,
  onApplying,
}: {
  plan: NamingPlan;
  onApplying: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  const [plan, setPlan] = useState(initialPlan);
  const [rows, setRows] = useState(() => reviewRows(initialPlan));
  const [editingGroups, setEditingGroups] = useState<{ initialGroupId?: string }>();
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<Result>();
  const [error, setError] = useState<string>();
  const [applying, setApplying] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const inFlight = useRef(false);
  const consumed = !!results || uncertain;
  const locked = applying || consumed || !!editingGroups;
  const selected = rows.filter((row) => row.selected);
  const isNoOp = (row: (typeof rows)[number]) =>
    (row.status === "unchanged" && row.suggestedName?.normalize() === row.targetName.normalize()) ||
    (row.isDirectoryRename && row.sources[0]?.normalize() === row.targetName.normalize());
  const ready = rows.filter(
    (row) => row.status === "ready" && !isNoOp(row) && row.targetName.trim(),
  );
  const readyIds = new Set(ready.map((row) => row.id));
  const valid = selected.length > 0 && selected.every((row) => row.targetName.trim().length > 0);

  const replacePlan = (next: NamingPlan) => {
    setPlan(next);
    setRows((current) => reviewRows(next, current));
    setPage((current) => Math.min(current, Math.max(1, Math.ceil(next.items.length / pageSize))));
    setError(undefined);
    setEditingGroups(undefined);
  };

  const update = (id: string, values: { selected?: boolean; targetName?: string }) => {
    setRows((current) =>
      current.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...values };
        if (isNoOp(next)) next.selected = false;
        return next;
      }),
    );
  };
  const apply = async () => {
    if (locked || inFlight.current || !valid) return;
    inFlight.current = true;
    setApplying(true);
    onApplying(true);
    setError(undefined);
    try {
      const response = await BApi.resourceNaming.applyResourceNaming(
        {
          rootPath: plan.rootPath,
          planId: plan.planId,
          items: selected.map(({ id, targetName }) => ({ id, targetName })),
        },
        { sensitiveResponse: true, showErrorToast: false },
      );
      // Validation errors leave the preview editable, e.g. to fix a duplicate target.
      if (response.code) {
        setError(response.message || t("resourceNaming.applyFailed"));
        return;
      }
      if (!response.data?.items) throw new Error(t("resourceNaming.applyFailed"));
      setResults(response.data);
      setPage(1);
    } catch (failure) {
      // After a lost response the filesystem may already have changed.
      setUncertain(true);
      setError(extractErrorMessage(failure));
    } finally {
      inFlight.current = false;
      setApplying(false);
      onApplying(false);
    }
  };

  const resultById = new Map(results?.items.map((result) => [result.id, result]));
  const queuedCount = results?.items.filter((item) => item.message === "RN_QUEUED").length ?? 0;
  const visibleRows = consumed ? selected : rows;
  const pageCount = Math.ceil(visibleRows.length / pageSize);
  return (
    <section className="space-y-3" aria-label={t("resourceNaming.review")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {t(consumed ? "resourceNaming.results" : "resourceNaming.review")}
        </h2>
        {!consumed && !!rows.length && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="flat"
              isDisabled={locked || !rows.some((row) => row.canRegroup)}
              onPress={() => setEditingGroups({})}
            >
              {t("resourceNaming.editGroups")}
            </Button>
            <Button
              size="sm"
              variant="light"
              isDisabled={locked || !ready.length}
              onPress={() =>
                setRows((current) =>
                  current.map((row) => ({
                    ...row,
                    selected: readyIds.has(row.id) || row.selected,
                  })),
                )
              }
            >
              {t("resourceNaming.selectReady", { count: ready.length })}
            </Button>
            <Button
              size="sm"
              variant="light"
              isDisabled={locked || !selected.length}
              onPress={() =>
                setRows((current) => current.map((row) => ({ ...row, selected: false })))
              }
            >
              {t("resourceNaming.clear")}
            </Button>
            <Button
              size="sm"
              color="primary"
              isLoading={applying}
              isDisabled={locked || !valid}
              onPress={apply}
            >
              {t("resourceNaming.apply", { count: selected.length })}
            </Button>
          </div>
        )}
      </div>
      {!rows.length && <p className="text-sm text-default-500">{t("resourceNaming.empty")}</p>}
      {!!rows.length && !consumed && (
        <p className="text-sm text-default-600">
          {t("resourceNaming.reviewHint", { count: rows.length })}
        </p>
      )}
      {results && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-sm">
            {t("resourceNaming.resultCount", {
              success: results.items.filter((item) => item.success).length - queuedCount,
              queued: queuedCount,
              total: selected.length,
            })}
          </p>
          {queuedCount > 0 && (
            <Button size="sm" variant="flat" onPress={() => openMovePanel()}>
              {t("resourceNaming.moveTasks")}
            </Button>
          )}
        </div>
      )}
      {uncertain && (
        <p role="alert" className="text-sm text-warning">
          {t("resourceNaming.uncertain")}
        </p>
      )}
      {error && (
        <p role="alert" className="break-words text-sm text-danger">
          {namingMessage(error, t)}
        </p>
      )}
      {visibleRows.slice((page - 1) * pageSize, page * pageSize).map((row) => {
        const editable = ["ready", "review", "conflict", "unchanged"].includes(row.status);
        const result = resultById.get(row.id);
        const outcome = !result
          ? { label: "resourceNaming.unconfirmed", color: "warning" as const }
          : result.message === "RN_QUEUED"
            ? { label: "resourceNaming.queued", color: "primary" as const }
            : result.success
              ? { label: "resourceNaming.applied", color: "success" as const }
              : { label: "resourceNaming.failed", color: "danger" as const };
        const url = row.evidenceUrl && browserExternalUrl(row.evidenceUrl);
        const firstPath = row.sources[0];
        const showDiff = row.isDirectoryRename && row.targetName && firstPath !== row.targetName;
        return (
          <article
            key={row.id}
            className="grid min-w-0 gap-3 rounded-lg border border-default-200 p-3 md:grid-cols-2"
          >
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                {!consumed && (
                  <Checkbox
                    size="sm"
                    aria-label={t("resourceNaming.selectWork", { path: firstPath })}
                    isDisabled={locked || !editable || !!isNoOp(row)}
                    isSelected={row.selected}
                    onValueChange={(selected) => update(row.id, { selected })}
                  />
                )}
                {consumed ? (
                  <Chip size="sm" variant="flat" color={outcome.color}>
                    {t(outcome.label)}
                  </Chip>
                ) : (
                  <Chip
                    size="sm"
                    variant="flat"
                    color={statusColors[row.status as keyof typeof statusColors] ?? "default"}
                  >
                    {t(`resourceNaming.status.${row.status}`, { defaultValue: row.status })}
                  </Chip>
                )}
                {url &&
                  (consumed ||
                    !row.episodeGuide?.episodes.some(
                      (episode) => browserExternalUrl(episode.evidenceUrl) === url,
                    )) && (
                    <ExternalLink href={url} size="sm">
                      {t("resourceNaming.sourceRecord")}
                    </ExternalLink>
                  )}
              </div>
              <div className="text-xs text-default-500">{t("resourceNaming.sourcePaths")}</div>
              <p className="break-all text-sm" dir="auto">
                {showDiff ? (
                  <DiffHighlight original={firstPath} modified={row.targetName} mode="original" />
                ) : (
                  firstPath
                )}
              </p>
              {row.sources.length > 1 && (
                <Accordion
                  isCompact
                  className="px-0"
                  itemClasses={{ title: "text-xs", trigger: "py-1" }}
                >
                  <AccordionItem
                    key="more"
                    title={t("resourceNaming.moreSources", { count: row.sources.length - 1 })}
                  >
                    <ul className="space-y-1 break-all text-xs text-default-600">
                      {row.sources.slice(1).map((path) => (
                        <li key={path} dir="auto">
                          {path}
                        </li>
                      ))}
                    </ul>
                  </AccordionItem>
                </Accordion>
              )}
            </div>
            <div className="min-w-0 space-y-1 self-center">
              {editable && !consumed ? (
                <>
                  <Input
                    size="sm"
                    label={t("resourceNaming.target")}
                    value={row.targetName}
                    isDisabled={locked}
                    isInvalid={row.selected && !row.targetName.trim()}
                    errorMessage={t("resourceNaming.missingName")}
                    onValueChange={(targetName) => update(row.id, { targetName })}
                  />
                  {row.targetName !== (row.suggestedName ?? "") && (
                    <Button
                      size="sm"
                      variant="light"
                      isDisabled={locked}
                      onPress={() => update(row.id, { targetName: row.suggestedName ?? "" })}
                    >
                      {t("resourceNaming.restore")}
                    </Button>
                  )}
                </>
              ) : (
                row.targetName && (
                  <p className="break-all text-sm font-medium" dir="auto">
                    {row.targetName}
                  </p>
                )
              )}
              {editable && row.targetName && !consumed && (showDiff || !row.isDirectoryRename) && (
                <div className="break-all text-sm" dir="auto">
                  <span className="mr-1 text-xs text-default-500">{t("resourceNaming.after")}</span>
                  {showDiff ? (
                    <DiffHighlight original={firstPath} modified={row.targetName} mode="modified" />
                  ) : (
                    <span>{row.targetName}</span>
                  )}
                </div>
              )}
              {row.note && !consumed && (
                <p className="break-words text-xs text-default-600">{namingMessage(row.note, t)}</p>
              )}
              {result?.batchId && (
                <p className="break-all text-xs text-default-600">
                  {t("resourceNaming.batch", { id: result.batchId })}
                </p>
              )}
              {result?.message && result.message !== "RN_QUEUED" && (
                <p className="break-words text-xs text-default-600">
                  {namingMessage(result.message, t)}
                </p>
              )}
            </div>
            {row.episodeGuide && !consumed && (
              <EpisodeGuideEvidence
                guide={row.episodeGuide}
                disabled={locked}
                onEdit={
                  row.canRegroup ? () => setEditingGroups({ initialGroupId: row.id }) : undefined
                }
              />
            )}
          </article>
        );
      })}
      {pageCount > 1 && (
        <Pagination page={page} total={pageCount} onChange={setPage} showControls size="sm" />
      )}
      {editingGroups && !consumed && (
        <NamingGroupEditor
          plan={plan}
          rows={rows}
          initialGroupId={editingGroups.initialGroupId}
          onClose={() => setEditingGroups(undefined)}
          onRegrouped={replacePlan}
        />
      )}
    </section>
  );
}
