"use client";

import type { BakabaseAbstractionsModelsDomainPathMark as Mark } from "@/sdk/Api";

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AiOutlineArrowRight, AiOutlineSetting } from "react-icons/ai";

import { fullPathMarkEditor, quickImportPath } from "./routes";

import { Button, Card, CardBody, Spinner } from "@/components/bakaui";
import { HelpCenterButton } from "@/components/HelpCenter";
import { PathMarkSyncStatus, PathMarkType } from "@/sdk/constants";
import BApi from "@/sdk/BApi";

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
  const snapshot = state?.snapshot?.markId === markId ? state.snapshot : undefined;
  const snapshotKnown =
    Number.isInteger(snapshot?.matched) &&
    Number.isInteger(snapshot?.collected) &&
    snapshot.matched >= snapshot.collected &&
    snapshot.collected >= 0;
  const [marks, setMarks] = useState<Mark[]>();
  const [count, setCount] = useState<number>();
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
            { page: 1, pageSize: 1 },
            options,
          );

          if (matched.code || matched.totalCount == null)
            throw new Error(matched.message || t("quickImport.resultUnavailable"));
          if (!controller.signal.aborted) setCount(matched.totalCount);
        } else {
          setCount(undefined);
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

  const resource = marks?.[0];
  const failed = marks?.find((mark) => mark.syncStatus === PathMarkSyncStatus.Failed);
  const done = marks?.every((mark) => mark.syncStatus === PathMarkSyncStatus.Synced);
  const syncing = marks?.some((mark) => mark.syncStatus === PathMarkSyncStatus.Syncing);
  const status = failed ? "failed" : syncing ? "syncing" : done ? "synced" : "pending";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">{t("quickImport.syncResult")}</h2>
          <p className="mt-1 break-all text-sm text-default-500">{resource?.path}</p>
        </div>
        {resource && (
          <Button
            size="sm"
            startContent={<AiOutlineSetting />}
            variant="flat"
            onPress={() => navigate(fullPathMarkEditor(resource.path, markId))}
          >
            {t("quickImport.editRule")}
          </Button>
        )}
      </div>
      <Card shadow="sm">
        <CardBody aria-live="polite" className="gap-3 p-5">
          {marks ? (
            <>
              <h3 className="text-lg font-semibold">{t(`pathMarkConfig.status.${status}`)}</h3>
              <p className="text-sm text-default-500">
                {done
                  ? count === undefined
                    ? t("quickImport.loadingCount")
                    : t("quickImport.resultCount", { count })
                  : failed?.syncError ||
                    t(syncing ? "quickImport.syncingHint" : "quickImport.pendingHint")}
              </p>
              {snapshotKnown && (
                <p className="text-sm text-default-600">
                  {t(
                    snapshot.matched > 0 && snapshot.matched === snapshot.collected
                      ? "quickImport.allAlreadyCollected"
                      : "quickImport.preSaveCount",
                    { matched: snapshot.matched, collected: snapshot.collected },
                  )}
                </p>
              )}
              {done && count === 0 && (
                <div className="flex flex-wrap items-center gap-2 text-sm text-default-500">
                  {t("quickImport.zeroResult")}
                  <HelpCenterButton concept="unit" topic="localResourceHelp" />
                </div>
              )}
              {queueError && !done && (
                <p className="text-sm text-danger" role="alert">
                  {t("quickImport.queueFailed")}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {done && count !== 0 && (
                  <Button
                    color="primary"
                    endContent={<AiOutlineArrowRight />}
                    onPress={() => navigate(`/resource?pathMarkId=${markId}`)}
                  >
                    {t("quickImport.viewResults")}
                  </Button>
                )}
                {done && count === 0 && resource && (
                  <Button
                    color="primary"
                    onPress={() => navigate(fullPathMarkEditor(resource.path, markId))}
                  >
                    {t("quickImport.adjust")}
                  </Button>
                )}
                {!done && !syncing && (
                  <Button color="primary" isLoading={queueing} onPress={() => void start()}>
                    {t("pathMarkConfig.action.syncNow")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            !error && <Spinner size="sm" />
          )}
          {error && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
              {error}
              <Button size="sm" variant="flat" onPress={() => setRefresh((n) => n + 1)}>
                {t("common.action.retry")}
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <div>
        <Button
          size="sm"
          variant="light"
          onPress={() => navigate(quickImportPath({ path: resource?.path }))}
        >
          {t("quickImport.addOther")}
        </Button>
      </div>
    </div>
  );
}
