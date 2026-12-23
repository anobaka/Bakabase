"use client";

import type {
  BakabaseAbstractionsModelsDomainPathMark as Mark,
  BakabaseServiceModelsViewResourceViewModel as MatchedResource,
} from "@/sdk/Api";

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AiOutlineAppstore,
  AiOutlineArrowRight,
  AiOutlineFile,
  AiOutlineFolderOpen,
  AiOutlineSetting,
} from "react-icons/ai";
import { LuAlertTriangle, LuCheckCircle2, LuClock3, LuRefreshCw } from "react-icons/lu";

import { fullPathMarkEditor, quickImportPath } from "./routes";

import { Card, CardBody, Spinner } from "@/components/bakaui";
import { Button } from "@/components/bakaui-next/base";
import { HelpCenterButton } from "@/components/HelpCenter";
import { dashboardResourceSearch } from "@/pages/dashboard/dashboardSearch";
import BApi from "@/sdk/BApi";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";
import { usePendingSearchStore } from "@/stores/pendingSearch";

const statusIcons = {
  failed: LuAlertTriangle,
  syncing: LuRefreshCw,
  synced: LuCheckCircle2,
  pending: LuClock3,
};

export default function QuickImportResult({
  markId,
  libraryMarkId,
}: {
  markId: number;
  libraryMarkId?: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useLocation();
  const setPendingSearch = usePendingSearchStore((s) => s.setPendingSearch);
  const snapshot = state?.snapshot?.markId === markId ? state.snapshot : undefined;
  const targetLibraryId: number | undefined =
    typeof state?.libraryId === "number" && state.libraryId > 0 ? state.libraryId : undefined;
  const snapshotKnown =
    Number.isInteger(snapshot?.matched) &&
    Number.isInteger(snapshot?.collected) &&
    snapshot.matched >= snapshot.collected &&
    snapshot.collected >= 0;
  const [marks, setMarks] = useState<Mark[]>();
  const [count, setCount] = useState<number>();
  const [previewItems, setPreviewItems] = useState<MatchedResource[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [queueError, setQueueError] = useState(state?.queueFailed === true);
  const [queueing, setQueueing] = useState(false);
  const ids = libraryMarkId ? [markId, libraryMarkId] : [markId];

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const options = { signal: controller.signal, showErrorToast: false };
        const expected = libraryMarkId ? [markId, libraryMarkId] : [markId];
        const responses = await Promise.all(
          expected.map((id) => BApi.pathMark.getPathMark(id, options)),
        );
        const latest = responses.map((response, index) => {
          if (
            response.code ||
            !response.data ||
            response.data.isDeleted ||
            response.data.type !== (index === 0 ? PathMarkType.Resource : PathMarkType.MediaLibrary)
          )
            throw new Error(response.message || t("quickImport.markUnavailable"));

          return response.data;
        });

        if (latest[1] && latest[1].path !== latest[0].path)
          throw new Error(t("quickImport.markUnavailable"));
        if (controller.signal.aborted) return;
        setError("");
        setMarks(latest);
        if (latest.every((mark) => mark.syncStatus === PathMarkSyncStatus.Synced)) {
          const matched = await BApi.pathMark.getPathMarkResources(
            markId,
            { page: 1, pageSize: 6 },
            options,
          );

          if (matched.code || matched.totalCount == null)
            throw new Error(matched.message || t("quickImport.resultUnavailable"));
          if (!controller.signal.aborted) {
            setCount(matched.totalCount);
            setPreviewItems(Array.isArray(matched.data) ? matched.data.slice(0, 6) : []);
          }
        } else {
          setCount(undefined);
          setPreviewItems([]);
          if (!latest.some((mark) => mark.syncStatus === PathMarkSyncStatus.Failed))
            timer = setTimeout(poll, 2500);
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : t("quickImport.resultUnavailable"));
      }
    };

    void poll();

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [markId, libraryMarkId, refresh, t]);

  const start = async () => {
    if (queueing) return;
    setQueueing(true);
    try {
      const response = await BApi.pathMark.startPathMarkSync(ids);

      setQueueError(!!response.code);
      setRefresh((n) => n + 1);
    } catch {
      setQueueError(true);
    } finally {
      setQueueing(false);
    }
  };

  const browseVisually = () => {
    setPendingSearch(dashboardResourceSearch(targetLibraryId ? { libraryId: targetLibraryId } : {}));
    navigate("/resource");
  };

  const resource = marks?.[0];
  const failed = marks?.find((mark) => mark.syncStatus === PathMarkSyncStatus.Failed);
  const done = marks?.every((mark) => mark.syncStatus === PathMarkSyncStatus.Synced);
  const syncing = marks?.some((mark) => mark.syncStatus === PathMarkSyncStatus.Syncing);
  const status = failed ? "failed" : syncing ? "syncing" : done ? "synced" : "pending";
  const StatusIcon = statusIcons[status];

  return (
    <div className="bk-quick-import mx-auto flex w-full max-w-4xl flex-col gap-4 overflow-y-auto p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="bk-quick-heading">{t("quickImport.syncResult")}</h2>
          <p className="mt-1 break-all text-sm bk-quick-help">{resource?.path}</p>
        </div>
        {resource && (
          <Button size="sm" onPress={() => navigate(fullPathMarkEditor(resource.path, markId))}>
            <AiOutlineSetting aria-hidden />
            {t("quickImport.editRule")}
          </Button>
        )}
      </div>
      <Card className="bk-quick-panel" shadow="none">
        <CardBody aria-live="polite" className="gap-3 p-5">
          {marks ? (
            <>
              <h3 className="bk-quick-status" data-state={status}>
                <StatusIcon aria-hidden />
                {t(`pathMarkConfig.status.${status}`)}
              </h3>
              <p className="text-sm bk-quick-help">
                {done
                  ? count === undefined
                    ? t("quickImport.loadingCount")
                    : t("quickImport.resultCount", { count })
                  : failed?.syncError ||
                    t(syncing ? "quickImport.syncingHint" : "quickImport.pendingHint")}
              </p>
              {snapshotKnown && (
                <p className="text-sm bk-quick-note">
                  {t(
                    snapshot.matched > 0 && snapshot.matched === snapshot.collected
                      ? "quickImport.allAlreadyCollected"
                      : "quickImport.preSaveCount",
                    { matched: snapshot.matched, collected: snapshot.collected },
                  )}
                </p>
              )}
              {done && previewItems.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {previewItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-2.5 rounded-[var(--bk-radius-sm)] border border-[var(--bk-line)] bg-[var(--bk-raised)] px-3 py-2 text-xs"
                    >
                      {item.isFile ? (
                        <AiOutlineFile aria-hidden className="shrink-0 text-base text-default-400" />
                      ) : (
                        <AiOutlineFolderOpen
                          aria-hidden
                          className="shrink-0 text-base text-primary"
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium text-[var(--bk-ink)]">
                        {item.displayName || item.fileName || item.path}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {done && count === 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm bk-quick-help">
                  {t("quickImport.zeroResult")}
                  <HelpCenterButton concept="unit" topic="localResourceHelp" />
                </div>
              )}
              {queueError && !done && (
                <p className="text-sm bk-quick-error" role="alert">
                  {t("quickImport.queueFailed")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {done && count !== 0 && (
                  <>
                    <Button
                      intent="primary"
                      startContent={<AiOutlineAppstore />}
                      onPress={browseVisually}
                    >
                      {t("quickImport.browseInLibrary")}
                      <AiOutlineArrowRight aria-hidden />
                    </Button>
                    <Button onPress={() => navigate(`/resource?pathMarkId=${markId}`)}>
                      {t("quickImport.viewResults")}
                    </Button>
                  </>
                )}
                {done && count === 0 && resource && (
                  <Button
                    intent="primary"
                    onPress={() => navigate(fullPathMarkEditor(resource.path, markId))}
                  >
                    {t("quickImport.adjust")}
                  </Button>
                )}
                {!done && !syncing && (
                  <Button intent="primary" isLoading={queueing} onPress={() => void start()}>
                    {t("pathMarkConfig.action.syncNow")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            !error && <Spinner size="sm" />
          )}
          {error && (
            <div className="flex flex-wrap items-center gap-2 text-sm bk-quick-error" role="alert">
              {error}
              <Button size="sm" onPress={() => setRefresh((n) => n + 1)}>
                {t("common.action.retry")}
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <div>
        <Button
          intent="ghost"
          size="sm"
          onPress={() => navigate(quickImportPath({ path: resource?.path }))}
        >
          {t("quickImport.addOther")}
        </Button>
      </div>
    </div>
  );
}
