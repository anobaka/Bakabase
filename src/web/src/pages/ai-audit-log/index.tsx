"use client";

import type { BakabaseModulesAIModelsDbLlmUsageLogDbModel } from "@/sdk/Api";

import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableColumn,
  TableHeader,
  TableRow,
} from "@heroui/react";
import { AiOutlineEye } from "react-icons/ai";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button, Chip, Input } from "@/components/bakaui-next/base";
import { Modal } from "@/components/bakaui";
import BApi from "@/sdk/BApi";
import { usePageLoad } from "@/hooks/usePageLoad";
import Tooltip from "@/components/bakaui/components/Tooltip";
import { LlmCallStatus } from "@/sdk/constants";
import LlmProviderSelector, { useLlmProviders } from "@/components/LlmProviderSelector";

type UsageLog = BakabaseModulesAIModelsDbLlmUsageLogDbModel;

const StatusChip = ({ status }: { status: number }) => {
  const { t } = useTranslation();
  const map: Record<number, { color: "success" | "danger" | "warning" | "neutral"; key: string }> =
    {
      [LlmCallStatus.Success]: { color: "success", key: "success" },
      [LlmCallStatus.Error]: { color: "danger", key: "error" },
      [LlmCallStatus.Timeout]: { color: "warning", key: "timeout" },
      [LlmCallStatus.Cancelled]: { color: "neutral", key: "cancelled" },
    };
  const info = map[status] ?? { color: "neutral" as const, key: "unknown" };

  return <Chip tone={info.color}>{t(`configuration.ai.auditLog.status.${info.key}`)}</Chip>;
};

const PAGE_SIZE = 50;

const AiAuditLogPage = () => {
  const { t } = useTranslation();
  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [selectedProviderId, setSelectedProviderId] = useState<number | undefined>(undefined);
  const [detailLog, setDetailLog] = useState<UsageLog | null>(null);
  const { getProviderLabel } = useLlmProviders();

  const initialLoad = usePageLoad(
    async (signal) => {
      setLoading(true);
      try {
        const r = await BApi.ai.searchLlmUsage({
          pageIndex: page - 1,
          pageSize: PAGE_SIZE,
          modelId: searchKeyword || undefined,
          providerConfigId: selectedProviderId,
        });

        if (signal.aborted) return;
        if (r.code) return false;
        if (r.data) {
          setLogs(r.data);
          setHasMore(r.data.length >= PAGE_SIZE);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [page, searchKeyword, selectedProviderId],
  );

  const handleSearch = () => {
    setPage(1);
    setSearchKeyword(keyword);
  };

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;

    return `${(ms / 1000).toFixed(1)}s`;
  };

  const formatTime = (iso: string) => {
    return new Date(iso).toLocaleString();
  };

  const totalPages = hasMore ? page + 1 : page;

  return (
    <div className="bk-page flex min-w-0 flex-col gap-4">
      <PageHeader icon="ai" title={t("configuration.ai.auditLog.title")} />
      <div className="bk-page-toolbar">
        <form
          className="flex min-w-0 flex-[2_1_18rem] items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            handleSearch();
          }}
        >
          <Input
            label={t<string>("configuration.ai.auditLog.model")}
            placeholder={t<string>("configuration.ai.auditLog.searchPlaceholder")}
            type="search"
            value={keyword}
            onValueChange={setKeyword}
          />
          <Button type="submit">{t("common.action.search")}</Button>
        </form>
        <LlmProviderSelector
          aria-label={t<string>("configuration.ai.auditLog.filterProvider")}
          className="min-w-0 flex-[1_1_14rem]"
          placeholder={t<string>("configuration.ai.auditLog.allProviders")}
          value={selectedProviderId}
          onChange={(id) => {
            setSelectedProviderId(id);
            setPage(1);
          }}
        />
      </div>

      <Table
        removeWrapper
        aria-busy={loading}
        aria-label="audit log"
        classNames={{
          base: "bk-page-surface min-w-0 overflow-x-auto",
          emptyWrapper: initialLoad ? "h-[50vh]" : undefined,
          table: "max-sm:table-fixed",
          thead: "max-sm:sr-only",
          tr: "max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:border-b max-sm:border-[var(--bk-line)] max-sm:p-2",
          td: "max-sm:min-w-0 max-sm:break-words max-sm:px-1 max-sm:py-1",
        }}
      >
        <TableHeader>
          <TableColumn>{t("configuration.ai.auditLog.provider")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.model")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.feature")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.tokens")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.duration")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.status")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.time")}</TableColumn>
          <TableColumn width={60}> </TableColumn>
        </TableHeader>
        <TableBody emptyContent={initialLoad ?? t<string>("configuration.ai.auditLog.noLogs")}>
          {logs.map((log) => (
            <TableRow key={log.id}>
              <TableCell>
                <span className="text-sm">{getProviderLabel(log.providerConfigId)}</span>
              </TableCell>
              <TableCell>
                <span className="font-mono">{log.modelId}</span>
              </TableCell>
              <TableCell>
                {log.feature && (
                  <Chip>{t(`configuration.ai.feature.${log.feature}`, log.feature)}</Chip>
                )}
              </TableCell>
              <TableCell>
                <Tooltip
                  content={
                    <div className="text-xs">
                      <div>Input: {log.inputTokens.toLocaleString()}</div>
                      <div>Output: {log.outputTokens.toLocaleString()}</div>
                      <div>Total: {log.totalTokens.toLocaleString()}</div>
                    </div>
                  }
                >
                  <span className="cursor-default">
                    <span className="sm:hidden">{t("configuration.ai.auditLog.tokens")} </span>
                    {t("configuration.ai.auditLog.inputOutput", {
                      input: log.inputTokens.toLocaleString(),
                      output: log.outputTokens.toLocaleString(),
                    })}
                  </span>
                </Tooltip>
              </TableCell>
              <TableCell>{formatDuration(log.durationMs)}</TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-1">
                  <StatusChip status={log.status} />
                  {log.cacheHit && (
                    <Chip tone="accent">{t("configuration.ai.auditLog.cacheHit")}</Chip>
                  )}
                </div>
                {log.errorMessage && (
                  <Tooltip content={log.errorMessage}>
                    <span className="text-xs text-danger cursor-default truncate max-w-full sm:max-w-[200px] block">
                      {log.errorMessage}
                    </span>
                  </Tooltip>
                )}
              </TableCell>
              <TableCell>
                <span className="text-[var(--bk-muted)]">{formatTime(log.createdAt)}</span>
              </TableCell>
              <TableCell>
                <Button
                  iconOnly
                  aria-label={t<string>("configuration.ai.auditLog.detail")}
                  intent="ghost"
                  size="sm"
                  onPress={() => setDetailLog(log)}
                >
                  <AiOutlineEye className="text-lg" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {(totalPages > 1 || logs.length > 0) && (
        <div className="flex justify-center">
          <Pagination page={page} total={totalPages} onChange={setPage} />
        </div>
      )}

      {/* Detail Modal */}
      <Modal
        footer={<Button onPress={() => setDetailLog(null)}>{t("common.action.close")}</Button>}
        size="lg"
        title={t("configuration.ai.auditLog.detail")}
        visible={!!detailLog}
        onClose={() => setDetailLog(null)}
      >
        {detailLog && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip status={detailLog.status} />
              {detailLog.cacheHit && (
                <Chip tone="accent">{t("configuration.ai.auditLog.cacheHit")}</Chip>
              )}
            </div>
            {/* Basic info */}
            <div className="grid grid-cols-1 gap-2 break-words text-sm sm:grid-cols-2">
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.provider")}:{" "}
                </span>
                {getProviderLabel(detailLog.providerConfigId)}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.model")}:{" "}
                </span>
                <span className="font-mono">{detailLog.modelId}</span>
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.feature")}:{" "}
                </span>
                {detailLog.feature
                  ? t(`configuration.ai.feature.${detailLog.feature}`, detailLog.feature)
                  : "-"}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.duration")}:{" "}
                </span>
                {formatDuration(detailLog.durationMs)}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.tokens")}:{" "}
                </span>
                {`${detailLog.inputTokens} / ${detailLog.outputTokens} (${detailLog.totalTokens})`}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.time")}:{" "}
                </span>
                {formatTime(detailLog.createdAt)}
              </div>
            </div>

            {/* Request */}
            <div>
              <div className="text-sm font-medium mb-1">
                {t("configuration.ai.auditLog.request")}
              </div>
              <pre className="whitespace-pre-wrap break-all text-sm bg-[var(--bk-raised)] text-[var(--bk-ink)] rounded-lg p-3 max-h-[300px] overflow-auto">
                {detailLog.requestSummary || t<string>("configuration.ai.auditLog.noContent")}
              </pre>
            </div>

            {/* Response */}
            <div>
              <div className="text-sm font-medium mb-1">
                {t("configuration.ai.auditLog.response")}
              </div>
              <pre className="whitespace-pre-wrap break-all text-sm bg-[var(--bk-raised)] text-[var(--bk-ink)] rounded-lg p-3 max-h-[300px] overflow-auto">
                {detailLog.responseSummary || t<string>("configuration.ai.auditLog.noContent")}
              </pre>
            </div>

            {/* Error */}
            {detailLog.errorMessage && (
              <div>
                <div className="text-sm font-medium mb-1 text-danger">
                  {t("configuration.ai.auditLog.error")}
                </div>
                <pre className="whitespace-pre-wrap break-all text-sm bg-danger-50 rounded-lg p-3 max-h-[200px] overflow-auto">
                  {detailLog.errorMessage}
                </pre>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

AiAuditLogPage.displayName = "AiAuditLogPage";

export default AiAuditLogPage;
