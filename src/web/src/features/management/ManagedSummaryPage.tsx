import type { ReactNode } from "react";
import type { ManagementSource, SummaryOperation } from "./api";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import DeviceDot from "./DeviceDot";
import { ownerClient, sourceKey } from "./api";
import { canReadSourceMetadata } from "./metadata";
import { useManagementSources } from "./useManagementSources";

import { Button, Pagination, Select, Spinner } from "@/components/bakaui";
import { parseServerTime } from "@/core/serverTime";

export interface SummaryPage<T> {
  data: T[];
  totalCount: number;
  settings?: { startAt?: string; reverse: boolean };
}

interface Props<T> {
  operation: SummaryOperation;
  titleKey: string;
  readOnlyKey: string;
  emptyKey: string;
  children: ReactNode;
  renderPage: (response: SummaryPage<T>, owner: ManagementSource) => ReactNode;
}

const localKey = "local";

function SyncedEntries<T>({
  owner,
  operation,
  emptyKey,
  renderPage,
}: Pick<Props<T>, "operation" | "emptyKey" | "renderPage"> & { owner: ManagementSource }) {
  const { t } = useTranslation();
  const [pageIndex, setPageIndex] = useState(1);
  const [pageSize, setPageSize] = useState(24);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<
    ({ page: SummaryPage<T> } | { errorKey: string }) & { key: string }
  >();
  const ownerRef = useRef(owner);

  ownerRef.current = owner;
  const key = JSON.stringify([
    sourceKey(owner),
    operation,
    pageIndex,
    pageSize,
    owner.metadata?.data.activeGeneration,
    owner.metadata?.data.activeSequence,
    owner.metadata?.data.checkpoint?.catalogRevision,
    retry,
  ]);

  useEffect(() => {
    const controller = new AbortController();

    void ownerClient(ownerRef.current)<T[]>(
      operation,
      { query: { pageIndex: [String(pageIndex)], pageSize: [String(pageSize)] } },
      controller.signal,
    )
      .then((response) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(response.data) || typeof response.totalCount !== "number")
          throw new Error("Invalid synced page");
        const lastPage = Math.max(1, Math.ceil(response.totalCount / pageSize));

        if (pageIndex > lastPage) setPageIndex(lastPage);
        else
          setResult({
            key,
            page: { ...response, data: response.data, totalCount: response.totalCount },
          });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error?.code === "MetadataQueryTooLarge" && pageSize > 1) {
          const size = Math.max(1, Math.floor(pageSize / 2));
          setPageIndex(Math.floor(((pageIndex - 1) * pageSize) / size) + 1);
          setPageSize(size);
          return;
        }
        const errorKey =
          error?.code === "MetadataQueryTooLarge"
            ? "managedSummary.tooLarge"
            : error?.code === "MetadataSummaryUnsupported"
              ? "managedSummary.updateRequired"
              : "managedSummary.loadFailed";
        setResult({ key, errorKey });
      });

    return () => controller.abort();
  }, [key, operation, pageIndex, pageSize]);

  if (result?.key !== key)
    return <Spinner aria-label={t("management.catalog.loading")} size="sm" />;
  if ("errorKey" in result)
    return (
      <div className="flex items-center gap-2 text-sm text-warning" role="alert">
        {t(result.errorKey, { device: owner.name || owner.serverId })}
        {result.errorKey === "managedSummary.tooLarge" && (
          <>
            <Button
              size="sm"
              variant="flat"
              isDisabled={pageIndex === 1}
              onPress={() => setPageIndex(pageIndex - 1)}
            >
              {t("common.action.previous")}
            </Button>
            <Button size="sm" variant="flat" onPress={() => setPageIndex(pageIndex + 1)}>
              {t("common.action.next")}
            </Button>
          </>
        )}
        <Button size="sm" variant="flat" onPress={() => setRetry((n) => n + 1)}>
          {t("common.action.retry")}
        </Button>
      </div>
    );
  const pages = Math.ceil(result.page.totalCount / pageSize);

  return (
    <>
      {result.page.data.length ? (
        renderPage(result.page, owner)
      ) : (
        <p className="py-6 text-sm text-default-500">{t(emptyKey)}</p>
      )}
      {pages > 1 && <Pagination page={pageIndex} total={pages} onChange={setPageIndex} />}
    </>
  );
}

/** Only the local branch mounts the ordinary page and its task, bulk and editor hooks. */
export default function ManagedSummaryPage<T>(props: Props<T>) {
  const { t, i18n } = useTranslation();
  const { sources, error, refresh, loading } = useManagementSources();
  const [params, setParams] = useSearchParams();
  const serverId = params.get("serverId");
  const epoch = params.get("libraryEpoch");
  const scoped = serverId != null || epoch != null;
  const remote = sources.filter((s) => !s.isLocal && !s.metadata?.denied);
  const matches = (s: ManagementSource) =>
    !!serverId && !!epoch && s.serverId === serverId && s.libraryEpoch === epoch;
  const owner = remote.find(matches);
  const local = !scoped || sources.some((s) => s.isLocal && matches(s));
  const selected = local ? localKey : JSON.stringify([serverId, epoch]);
  const lastSync = parseServerTime(owner?.metadata?.sync.lastSyncedAtUtc);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {(remote.length > 0 || !local) && (
        <Select
          disallowEmptySelection
          className="w-full max-w-xs"
          dataSource={[
            { value: localKey, label: t("federation.thisDevice") },
            ...remote.map((s) => ({ value: sourceKey(s), label: s.name || s.serverId })),
            ...(!local && !owner
              ? [{ value: selected, label: t("management.sourceUnavailable") }]
              : []),
          ]}
          aria-label={t("managedSummary.source")}
          label={t("managedSummary.source")}
          selectedKeys={[selected]}
          size="sm"
          onSelectionChange={(keys) => {
            const next = Array.from(keys)[0];
            if (next === selected) return;
            const source = remote.find((s) => sourceKey(s) === next);
            // A task ID in the previous owner's URL must never open an unrelated local task.
            if (source)
              setParams({ serverId: source.serverId, libraryEpoch: source.libraryEpoch ?? "" });
            else if (next === localKey) setParams({});
          }}
        />
      )}
      {error && (
        <div className="flex items-center gap-2 text-xs text-warning" role="status">
          {t("managedSummary.sourcesFailed")}
          <Button size="sm" variant="light" onPress={refresh}>
            {t("common.action.retry")}
          </Button>
        </div>
      )}
      {local ? (
        props.children
      ) : (
        <section className="flex flex-col gap-3">
          <h1 className="text-xl font-semibold">{t(props.titleKey)}</h1>
          {owner && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-default-600">
              <DeviceDot isSource name={owner.name} serverId={owner.serverId} />
              <span>{owner.name || owner.serverId}</span>
              <span>{t(props.readOnlyKey)}</span>
              {(!owner.available || owner.metadata?.sync.isOffline) && (
                <span>{t("management.metadata.offline")}</span>
              )}
              {lastSync && (
                <span>
                  {t("management.metadata.lastSync", {
                    time: lastSync.toLocaleString(i18n.language === "cn" ? "zh-CN" : i18n.language),
                  })}
                </span>
              )}
            </div>
          )}
          {loading && !owner ? (
            <Spinner aria-label={t("management.catalog.loading")} size="sm" />
          ) : owner && canReadSourceMetadata(owner) ? (
            <SyncedEntries key={selected} {...props} owner={owner} />
          ) : (
            <p className="text-sm text-warning" role="status">
              {t(owner ? "managedSummary.notReady" : "management.sourceUnavailable")}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
