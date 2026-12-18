"use client";

import type { BakabaseModulesAIModelsDbLlmCallCacheEntryDbModel } from "@/sdk/Api";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { AiOutlineDelete, AiOutlineEye } from "react-icons/ai";

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Modal, toast } from "@/components/bakaui";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { Button, Chip, Input } from "@/components/bakaui-next/base";
import BApi from "@/sdk/BApi";
import LlmProviderSelector, { useLlmProviders } from "@/components/LlmProviderSelector";
import { millisecondsUntil, parseServerTime } from "@/core/serverTime";

type CacheEntry = BakabaseModulesAIModelsDbLlmCallCacheEntryDbModel;

const PAGE_SIZE = 20;

const AiCachePage = () => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();
  const [allEntries, setAllEntries] = useState<CacheEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [selectedProviderId, setSelectedProviderId] = useState<number | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [detailEntry, setDetailEntry] = useState<CacheEntry | null>(null);
  const { getProviderLabel } = useLlmProviders();

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const r = await BApi.ai.getAllLlmCacheEntries();

      if (!r.code && r.data) {
        setAllEntries(r.data);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEntries();
  }, []);

  const filteredEntries = useMemo(() => {
    let result = allEntries;

    if (selectedProviderId !== undefined) {
      result = result.filter((e) => e.providerConfigId === selectedProviderId);
    }
    if (keyword) {
      const kw = keyword.toLowerCase();

      result = result.filter(
        (e) => e.modelId.toLowerCase().includes(kw) || e.cacheKey.toLowerCase().includes(kw),
      );
    }

    return result;
  }, [allEntries, keyword, selectedProviderId]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
  const pagedEntries = filteredEntries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Reset page when filters change
  useEffect(() => {
    setPage(1);
  }, [keyword, selectedProviderId]);

  const handleDelete = async (id: number) => {
    const r = await BApi.ai.deleteLlmCacheEntry(id);

    if (!r.code) {
      setAllEntries((prev) => prev.filter((e) => e.id !== id));
    }
  };

  const handleClearAll = () => {
    createPortal(Modal, {
      defaultVisible: true,
      useNextActions: true,
      okProps: { color: "danger" },
      title: t<string>("configuration.ai.cache.clearAll"),
      children: t<string>("configuration.ai.cache.clearConfirm"),
      onOk: async () => {
        const r = await BApi.ai.clearAllLlmCache();

        if (!r.code) {
          setAllEntries([]);
          toast.success(t<string>("common.success.saved"));
        }
      },
    });
  };

  const isExpired = (entry: CacheEntry) => {
    if (!entry.expiresAt) return false;

    // Through parseServerTime: the server's timestamps carry no zone, and reading them
    // as local time marked every entry expired hours early east of Greenwich.
    return millisecondsUntil(entry.expiresAt) <= 0;
  };

  const formatTime = (serverTime?: string) => {
    const at = parseServerTime(serverTime);

    return at == null ? "-" : at.toLocaleString();
  };

  const formatJson = (json: string) => {
    try {
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  };

  return (
    <div className="bk-page flex min-w-0 flex-col gap-4">
      <PageHeader icon="ai" title={t("configuration.ai.cache.title")} />
      {/* Search & actions */}
      <div className="bk-page-toolbar">
        <Input
          className="flex-[2_1_16rem]"
          label={t<string>("common.action.search")}
          placeholder={t<string>("configuration.ai.cache.searchPlaceholder")}
          type="search"
          value={keyword}
          onValueChange={setKeyword}
        />
        <LlmProviderSelector
          aria-label={t<string>("configuration.ai.cache.filterProvider")}
          className="min-w-0 flex-[1_1_14rem]"
          placeholder={t<string>("configuration.ai.cache.allProviders")}
          value={selectedProviderId}
          onChange={setSelectedProviderId}
        />
        <div className="flex min-h-[var(--bk-height)] items-center gap-2 self-end">
          <Chip>{t("configuration.ai.cache.totalEntries", { count: filteredEntries.length })}</Chip>
          {allEntries.length > 0 && (
            <Button intent="danger" size="sm" onPress={handleClearAll}>
              {t("configuration.ai.cache.clearAll")}
            </Button>
          )}
        </div>
      </div>

      {/* Cache entries table */}
      <Table
        removeWrapper
        aria-busy={loading}
        aria-label="cache entries"
        classNames={{
          base: "bk-page-surface min-w-0 overflow-x-auto",
          table: "max-sm:table-fixed",
          thead: "max-sm:sr-only",
          tr: "max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:border-b max-sm:border-[var(--bk-line)] max-sm:p-2",
          td: "max-sm:min-w-0 max-sm:break-words max-sm:px-1 max-sm:py-1",
        }}
      >
        <TableHeader>
          <TableColumn>{t("configuration.ai.auditLog.provider")}</TableColumn>
          <TableColumn>{t("configuration.ai.auditLog.model")}</TableColumn>
          <TableColumn>{t("configuration.ai.usage.cacheHits")}</TableColumn>
          <TableColumn>{t("common.label.createdAt")}</TableColumn>
          <TableColumn>{t("configuration.ai.cache.expiresAt")}</TableColumn>
          <TableColumn width={80}> </TableColumn>
        </TableHeader>
        <TableBody emptyContent={t<string>("configuration.ai.cache.noEntries")}>
          {pagedEntries.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell>
                <span className="text-sm">{getProviderLabel(entry.providerConfigId)}</span>
              </TableCell>
              <TableCell>
                <span className="font-mono">{entry.modelId}</span>
              </TableCell>
              <TableCell className="max-sm:col-span-2">
                <span className="sm:hidden">{t("configuration.ai.usage.cacheHits")} </span>
                {entry.hitCount}
              </TableCell>
              <TableCell className="max-sm:col-span-2">
                <span className="sm:hidden">{t("common.label.createdAt")} </span>
                <span className="text-[var(--bk-muted)]">{formatTime(entry.createdAt)}</span>
              </TableCell>
              <TableCell className="max-sm:col-span-2">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="sm:hidden">{t("configuration.ai.cache.expiresAt")}</span>
                  <span className="text-[var(--bk-muted)]">{formatTime(entry.expiresAt)}</span>
                  {isExpired(entry) && (
                    <Chip tone="warning">{t("configuration.ai.cache.expired")}</Chip>
                  )}
                </div>
              </TableCell>
              <TableCell className="max-sm:col-span-2">
                <div className="flex items-center gap-0.5 max-sm:justify-end">
                  <Button
                    iconOnly
                    aria-label={t<string>("configuration.ai.cache.detail")}
                    intent="ghost"
                    size="sm"
                    onPress={() => setDetailEntry(entry)}
                  >
                    <AiOutlineEye className="text-lg" />
                  </Button>
                  <Button
                    iconOnly
                    aria-label={t<string>("common.action.delete")}
                    intent="danger"
                    size="sm"
                    onPress={() => handleDelete(entry.id)}
                  >
                    <AiOutlineDelete className="text-lg" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {totalPages > 1 && (
        <div className="flex justify-center">
          <Pagination page={page} total={totalPages} onChange={setPage} />
        </div>
      )}

      {/* Detail Modal */}
      <Modal
        footer={<Button onPress={() => setDetailEntry(null)}>{t("common.action.close")}</Button>}
        size="lg"
        title={t("configuration.ai.cache.detail")}
        visible={!!detailEntry}
        onClose={() => setDetailEntry(null)}
      >
        {detailEntry && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-2">
              <Chip tone="violet">
                {t("configuration.ai.cache.hitCount", { count: detailEntry.hitCount })}
              </Chip>
              {isExpired(detailEntry) && (
                <Chip tone="warning">{t("configuration.ai.cache.expired")}</Chip>
              )}
            </div>
            {/* Basic info */}
            <div className="grid grid-cols-1 gap-2 break-words text-sm sm:grid-cols-2">
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.provider")}:{" "}
                </span>
                {getProviderLabel(detailEntry.providerConfigId)}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.auditLog.model")}:{" "}
                </span>
                <span className="font-mono">{detailEntry.modelId}</span>
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">{t("common.label.createdAt")}: </span>
                {formatTime(detailEntry.createdAt)}
              </div>
              <div>
                <span className="text-[var(--bk-muted)]">
                  {t("configuration.ai.cache.expiresAt")}:{" "}
                </span>
                {formatTime(detailEntry.expiresAt)}
              </div>
            </div>

            {/* Cache Key */}
            <div>
              <div className="text-sm font-medium mb-1">{t("configuration.ai.cache.cacheKey")}</div>
              <pre className="whitespace-pre-wrap break-all text-sm bg-[var(--bk-raised)] text-[var(--bk-ink)] rounded-lg p-3 max-h-[150px] overflow-auto">
                {detailEntry.cacheKey}
              </pre>
            </div>

            {/* Response Content */}
            <div>
              <div className="text-sm font-medium mb-1">
                {t("configuration.ai.cache.responseContent")}
              </div>
              <pre className="whitespace-pre-wrap break-all text-sm bg-[var(--bk-raised)] text-[var(--bk-ink)] rounded-lg p-3 max-h-[400px] overflow-auto">
                {formatJson(detailEntry.responseJson)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

AiCachePage.displayName = "AiCachePage";

export default AiCachePage;
