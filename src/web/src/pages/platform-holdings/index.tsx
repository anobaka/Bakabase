"use client";

import type {
  PlatformHoldingViewModel,
  PluginHoldingColumnSchema,
  PluginHoldingRowActionSchema,
  PluginUiDescriptor,
  ProviderSlotEntry,
} from "@/stores/plugins";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import { Pagination, Spinner } from "@heroui/react";
import {
  AiOutlineDelete,
  AiOutlineEye,
  AiOutlineEyeInvisible,
  AiOutlineFolderOpen,
  AiOutlineImport,
  AiOutlineLink,
  AiOutlineReload,
  AiOutlineSearch,
  AiOutlineSetting,
  AiOutlineStop,
  AiOutlineSync,
} from "react-icons/ai";

import {
  Button,
  Chip,
  Drawer,
  Input,
  Modal,
  PageHeader,
  Progress,
  Switch,
} from "@/components/bakaui-next";
import PlatformLibrary, { hasPlatformLibrary } from "@/components/PlatformLibrary";
import { presentation } from "@/components/PluginHost/contributions";
import BApi from "@/sdk/BApi";
import { BTaskStatus } from "@/sdk/constants";
import { useBTasksStore } from "@/stores/bTasks";
import { PluginCapabilityFlags, ProviderSlotKind, usePluginsStore } from "@/stores/plugins";
import { useIsPureClient } from "@/stores/remoteAccess";

const PluginSettings = lazy(() => import("@/components/ThirdPartyConfig/PluginSettings"));

const SYNC_TASK_PREFIX = "SyncPlatformHoldings_";

interface PlatformSourceTab {
  slotId: number;
  label: string;
  pluginId?: string;
  isActive: boolean;
  descriptor?: PluginUiDescriptor;
}

function parseAttributes(json?: string): Record<string, unknown> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);

    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function formatAttributeCell(value: unknown): string {
  if (value === undefined || value === null || value === "") return "-";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(String).join(", ");
  if (typeof value === "object") return JSON.stringify(value);

  return String(value);
}

export default function PlatformHoldingsPage() {
  const { t, i18n } = useTranslation();
  const isPureClient = useIsPureClient();
  const locale = i18n?.language?.startsWith("zh") || i18n?.language === "cn" ? "zh-CN" : "en-US";

  const descriptors = usePluginsStore((s) => s.descriptors);
  const refreshDescriptors = usePluginsStore((s) => s.refreshDescriptors);

  const [sourceSlots, setSourceSlots] = useState<ProviderSlotEntry[]>([]);
  const [library, setLibrary] = useState<string>();
  const [selectedSlotId, setSelectedSlotId] = useState<number | "all">("all");
  const [items, setItems] = useState<PlatformHoldingViewModel[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [loading, setLoading] = useState(true);

  const [keywordDraft, setKeywordDraft] = useState("");
  const [keyword, setKeyword] = useState("");
  const [localOnly, setLocalOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [showCover, setShowCover] = useState(true);
  const [importingLegacy, setImportingLegacy] = useState(false);

  const [configPlugin, setConfigPlugin] = useState<PluginUiDescriptor | null>(null);
  const [bindingItem, setBindingItem] = useState<PlatformHoldingViewModel | null>(null);
  const [bindResourceId, setBindResourceId] = useState("");
  const [bindLocalPath, setBindLocalPath] = useState("");
  const [confirmActionState, setConfirmActionState] = useState<{
    item: PlatformHoldingViewModel;
    action: PluginHoldingRowActionSchema;
  } | null>(null);
  const [deletingItem, setDeletingItem] = useState<PlatformHoldingViewModel | null>(null);
  const [invokingActionKey, setInvokingActionKey] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([
      refreshDescriptors(locale),
      BApi.plugins.getProviderSlots({ kind: ProviderSlotKind.ResourceSource }).then((rsp) => {
        if (!rsp.code) setSourceSlots(rsp.data ?? []);
      }),
    ]);
  }, [locale, refreshDescriptors]);

  const platformTabs = useMemo<PlatformSourceTab[]>(() => {
    const descriptorById = new Map(descriptors.map((d) => [d.id, d]));
    const result: PlatformSourceTab[] = [];

    for (const slot of sourceSlots) {
      const desc = slot.pluginId ? descriptorById.get(slot.pluginId) : undefined;
      const isPlatformPlugin =
        desc !== undefined &&
        ((desc.capabilities & PluginCapabilityFlags.PlatformHoldings) ===
          PluginCapabilityFlags.PlatformHoldings ||
          desc.holdingTableSchema != null);

      if ((isPlatformPlugin && slot.isActive) || slot.hasHistoricalData) {
        result.push({
          slotId: slot.slotId,
          label: desc?.effectiveDisplayName || slot.effectiveDisplayName || slot.displayName,
          pluginId: slot.pluginId,
          isActive: slot.isActive && isPlatformPlugin,
          descriptor: desc,
        });
      }
    }

    return result;
  }, [descriptors, sourceSlots]);

  const activePlatformTab = useMemo(
    () =>
      selectedSlotId === "all"
        ? undefined
        : platformTabs.find((tab) => tab.slotId === selectedSlotId),
    [platformTabs, selectedSlotId],
  );

  const extraColumns = useMemo<PluginHoldingColumnSchema[]>(
    () => activePlatformTab?.descriptor?.holdingTableSchema?.extraColumns ?? [],
    [activePlatformTab],
  );

  const descriptorByPluginId = useMemo(
    () => new Map(descriptors.map((d) => [d.id, d])),
    [descriptors],
  );

  const syncTaskId = selectedSlotId === "all" ? null : `${SYNC_TASK_PREFIX}${selectedSlotId}`;
  const syncTask = useBTasksStore((s) =>
    syncTaskId ? s.tasks.find((task) => task.id === syncTaskId) : undefined,
  );
  const isSyncing = syncTask?.status === BTaskStatus.Running;
  const prevSyncStatusRef = useRef(syncTask?.status);

  const loadHoldings = useCallback(async () => {
    setLoading(true);
    try {
      const rsp = await BApi.platformHoldings.searchPlatformHoldings({
        sourceSlotId: selectedSlotId === "all" ? undefined : selectedSlotId,
        keyword: keyword.trim() || undefined,
        localOnly: localOnly ? true : undefined,
        showHidden,
        pageIndex: page,
        pageSize,
      });

      if (!rsp.code) {
        setItems(rsp.data ?? []);
        setTotalCount(rsp.totalCount ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [keyword, localOnly, page, pageSize, selectedSlotId, showHidden]);

  useEffect(() => {
    void loadHoldings();
  }, [loadHoldings]);

  useEffect(() => {
    if (
      prevSyncStatusRef.current === BTaskStatus.Running &&
      syncTask?.status === BTaskStatus.Completed
    ) {
      void loadHoldings();
    }
    prevSyncStatusRef.current = syncTask?.status;
  }, [loadHoldings, syncTask?.status]);

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const handleSyncSelected = async () => {
    if (selectedSlotId === "all") return;
    const rsp = await BApi.platformHoldings.syncPlatformHoldings(selectedSlotId);

    if (!rsp.code) {
      toast.success(t("platformHoldings.toast.syncStarted"));
    }
  };

  const handleStopSync = async () => {
    if (!syncTaskId) return;
    await BApi.backgroundTask.stopBackgroundTask(syncTaskId);
  };

  const handleImportLegacy = async () => {
    setImportingLegacy(true);
    try {
      const rsp = await BApi.platformHoldings.importLegacyPlatformHoldings();

      if (!rsp.code) {
        toast.success(t("platformHoldings.toast.legacyImported", { count: rsp.data ?? 0 }));
        await loadHoldings();
      }
    } finally {
      setImportingLegacy(false);
    }
  };

  const handleToggleHidden = async (item: PlatformHoldingViewModel) => {
    const rsp = await BApi.platformHoldings.setPlatformHoldingHidden(item.id, {
      isHidden: !item.isHidden,
    });

    if (!rsp.code) {
      toast.success(t("platformHoldings.toast.hiddenUpdated"));
      await loadHoldings();
    }
  };

  const executeRowAction = async (
    item: PlatformHoldingViewModel,
    action: PluginHoldingRowActionSchema,
  ) => {
    const key = `${item.id}:${action.actionId}`;

    setInvokingActionKey(key);
    try {
      const rsp = await BApi.platformHoldings.invokePlatformHoldingAction(
        item.id,
        action.actionId,
        {},
      );

      if (!rsp.code) {
        toast.success(t("platformHoldings.toast.actionSucceeded", { label: action.label }));
        await loadHoldings();
      }
    } finally {
      setInvokingActionKey(null);
    }
  };

  // Closing the panel or losing the provider unmounts its authenticated controls.
  const libraryPlugin = descriptors.find(
    (p) => library && p.id === library && hasPlatformLibrary(p),
  );

  if (libraryPlugin) {
    return (
      <div className="flex min-w-0 flex-col">
        <Button
          className="mx-4 mt-3 self-start"
          intent="secondary"
          size="sm"
          onPress={() => {
            setLibrary(undefined);
            void loadHoldings();
          }}
        >
          {t("platformHoldings.action.return")}
        </Button>
        <PlatformLibrary plugin={libraryPlugin} />
      </div>
    );
  }

  const hasFilter =
    keyword.trim().length > 0 || localOnly || showHidden || selectedSlotId !== "all";

  return (
    <div
      className="bk-page flex w-full min-w-0 flex-col gap-4"
      data-testid="platform-holdings-page"
    >
      <PageHeader
        actions={
          <>
            {selectedSlotId !== "all" &&
              activePlatformTab?.isActive &&
              (isSyncing ? (
                <div className="flex items-center gap-2">
                  <Progress
                    aria-label={t("platformHoldings.action.sync")}
                    className="w-28"
                    value={syncTask?.percentage ?? 0}
                  />
                  <Button
                    intent="danger"
                    size="sm"
                    startContent={<AiOutlineStop />}
                    onPress={() => void handleStopSync()}
                  >
                    {t("platformHoldings.action.stopSync")}
                  </Button>
                </div>
              ) : (
                <Button
                  intent="primary"
                  size="sm"
                  startContent={<AiOutlineSync />}
                  onPress={() => void handleSyncSelected()}
                >
                  {t("platformHoldings.action.sync")}
                </Button>
              ))}

            {activePlatformTab?.descriptor && hasPlatformLibrary(activePlatformTab.descriptor) && (
              <Button
                intent="secondary"
                size="sm"
                onPress={() => setLibrary(activePlatformTab.descriptor!.id)}
              >
                {t("platformHoldings.action.library")}
              </Button>
            )}
            {Boolean(
              presentation(activePlatformTab?.descriptor).editor ||
                activePlatformTab?.descriptor?.configurationSchema?.fields?.length,
            ) && (
              <Button
                intent="secondary"
                size="sm"
                startContent={<AiOutlineSetting />}
                onPress={() => setConfigPlugin(activePlatformTab!.descriptor!)}
              >
                {t("platformHoldings.action.configure")}
              </Button>
            )}

            <Button
              intent="secondary"
              isLoading={importingLegacy}
              size="sm"
              startContent={<AiOutlineImport />}
              onPress={() => void handleImportLegacy()}
            >
              {t("platformHoldings.action.importLegacy")}
            </Button>

            <Button
              intent="secondary"
              isLoading={loading}
              size="sm"
              startContent={<AiOutlineReload />}
              onPress={() => void loadHoldings()}
            >
              {t("platformHoldings.action.refresh")}
            </Button>
          </>
        }
        description={t(
          isPureClient
            ? "platformHoldings.page.descriptionServer"
            : "platformHoldings.page.description",
        )}
        icon="world"
        title={t("platformHoldings.page.title")}
      />

      <div
        aria-label={t("platformHoldings.column.source")}
        className="flex flex-wrap items-center gap-1.5"
        role="group"
      >
        <Button
          aria-pressed={selectedSlotId === "all"}
          intent={selectedSlotId === "all" ? "primary" : "secondary"}
          size="sm"
          onPress={() => {
            setSelectedSlotId("all");
            setPage(1);
          }}
        >
          {t("platformHoldings.filter.allPlatforms")}
        </Button>
        {platformTabs.map((tab) => (
          <Button
            key={tab.slotId}
            aria-pressed={selectedSlotId === tab.slotId}
            intent={selectedSlotId === tab.slotId ? "primary" : "secondary"}
            size="sm"
            onPress={() => {
              setSelectedSlotId(tab.slotId);
              setPage(1);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Input
            isClearable
            aria-label={t("platformHoldings.filter.searchPlaceholder")}
            className="min-w-0 max-w-md flex-1 basis-56"
            placeholder={t("platformHoldings.filter.searchPlaceholder")}
            startContent={<AiOutlineSearch aria-hidden />}
            value={keywordDraft}
            onClear={() => {
              setKeywordDraft("");
              setKeyword("");
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setKeyword(keywordDraft);
                setPage(1);
              }
            }}
            onValueChange={setKeywordDraft}
          />
          <Chip tone="neutral">{t("platformHoldings.filter.total", { total: totalCount })}</Chip>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <Switch
            isSelected={localOnly}
            onValueChange={(v) => {
              setLocalOnly(v);
              setPage(1);
            }}
          >
            <span className="text-xs text-default-500">
              {t("platformHoldings.filter.localOnly")}
            </span>
          </Switch>
          <Switch
            isSelected={showHidden}
            onValueChange={(v) => {
              setShowHidden(v);
              setPage(1);
            }}
          >
            <span className="text-xs text-default-500">
              {t("platformHoldings.filter.showHidden")}
            </span>
          </Switch>
          <Switch isSelected={showCover} onValueChange={setShowCover}>
            <span className="text-xs text-default-500">
              {t("platformHoldings.filter.showCover")}
            </span>
          </Switch>
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner size="lg" />
        </div>
      ) : items.length === 0 ? (
        <div className="bk-page-surface flex flex-col items-center justify-center gap-3 p-10 text-center">
          <p className="text-sm text-default-500">
            {t(
              hasFilter ? "platformHoldings.empty.noMatches" : "platformHoldings.empty.noHoldings",
            )}
          </p>
          {!hasFilter && (
            <Button
              intent="secondary"
              isLoading={importingLegacy}
              size="sm"
              startContent={<AiOutlineImport />}
              onPress={() => void handleImportLegacy()}
            >
              {t("platformHoldings.action.importLegacy")}
            </Button>
          )}
        </div>
      ) : (
        <div className="bk-page-surface overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-default-200 text-xs text-default-500">
                {showCover && (
                  <th className="w-20 px-3 py-2.5 font-medium">
                    {t("platformHoldings.column.cover")}
                  </th>
                )}
                {selectedSlotId === "all" && (
                  <th className="px-3 py-2.5 font-medium">{t("platformHoldings.column.source")}</th>
                )}
                <th className="px-3 py-2.5 font-medium">{t("platformHoldings.column.item")}</th>
                <th className="px-3 py-2.5 font-medium">{t("platformHoldings.column.account")}</th>
                <th className="px-3 py-2.5 font-medium">
                  {t("platformHoldings.column.localStatus")}
                </th>
                {extraColumns.map((col) => (
                  <th key={col.key} className="px-3 py-2.5 font-medium">
                    {col.label}
                  </th>
                ))}
                <th className="px-3 py-2.5 font-medium">
                  {t("platformHoldings.column.acquiredAt")}
                </th>
                <th className="px-3 py-2.5 text-right font-medium">
                  {t("platformHoldings.column.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-default-100">
              {items.map((item) => {
                const attrs = extraColumns.length > 0 ? parseAttributes(item.attributesJson) : {};
                const rowDescriptor = item.pluginId
                  ? descriptorByPluginId.get(item.pluginId)
                  : activePlatformTab?.descriptor;
                const rowActions = rowDescriptor?.holdingTableSchema?.rowActions ?? [];

                return (
                  <tr
                    key={item.id}
                    className={item.isHidden ? "opacity-60" : undefined}
                    data-testid={`holding-row-${item.id}`}
                  >
                    {showCover && (
                      <td className="px-3 py-2.5">
                        {item.coverUrl ? (
                          <img
                            alt=""
                            className="h-12 w-16 rounded object-cover"
                            loading="lazy"
                            src={item.coverUrl}
                          />
                        ) : (
                          <div className="flex h-12 w-16 items-center justify-center rounded bg-default-100 text-xs text-default-400">
                            -
                          </div>
                        )}
                      </td>
                    )}

                    {selectedSlotId === "all" && (
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <Chip tone="neutral">{item.sourceDisplayName}</Chip>
                      </td>
                    )}

                    <td className="max-w-md px-3 py-2.5">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">{item.title || item.sourceKey}</span>
                          {item.isHidden && (
                            <Chip tone="warning">{t("platformHoldings.status.hidden")}</Chip>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-default-400">
                          <span className="font-mono">{item.sourceKey}</span>
                          {item.subtitle && <span>· {item.subtitle}</span>}
                          {item.category && <span>· {item.category}</span>}
                        </div>
                      </div>
                    </td>

                    <td className="px-3 py-2.5 text-xs text-default-500">{item.account || "-"}</td>

                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip tone={item.isLocalAvailable ? "success" : "neutral"}>
                            {t(
                              item.isLocalAvailable
                                ? "platformHoldings.status.localReady"
                                : "platformHoldings.status.notDownloaded",
                            )}
                          </Chip>
                          {item.resourceId != null && (
                            <Chip tone="accent">
                              {t("platformHoldings.status.boundResource", {
                                id: item.resourceId,
                              })}
                            </Chip>
                          )}
                        </div>
                        {item.localPath && (
                          <span
                            className="max-w-[220px] truncate font-mono text-xs text-default-400"
                            title={item.localPath}
                          >
                            {item.localPath}
                          </span>
                        )}
                      </div>
                    </td>

                    {extraColumns.map((col) => (
                      <td key={col.key} className="px-3 py-2.5 text-xs tabular-nums">
                        {formatAttributeCell(attrs[col.key])}
                      </td>
                    ))}

                    <td className="px-3 py-2.5 whitespace-nowrap text-xs tabular-nums text-default-500">
                      {item.acquiredAtUtc ? new Date(item.acquiredAtUtc).toLocaleDateString() : "-"}
                    </td>

                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {rowActions.map((act) => {
                          const actionKey = `${item.id}:${act.actionId}`;

                          return (
                            <Button
                              key={act.actionId}
                              intent="secondary"
                              isLoading={invokingActionKey === actionKey}
                              size="sm"
                              onPress={() => {
                                if (act.requiresConfirmation) {
                                  setConfirmActionState({ item, action: act });
                                } else {
                                  void executeRowAction(item, act);
                                }
                              }}
                            >
                              {act.label}
                            </Button>
                          );
                        })}

                        {item.localPath && (
                          <Button
                            iconOnly
                            aria-label={t("platformHoldings.action.openFolder")}
                            intent="ghost"
                            size="sm"
                            title={t("platformHoldings.action.openFolder")}
                            onPress={() =>
                              void BApi.tool.openFileOrDirectory({
                                path: item.localPath!,
                                openInDirectory: false,
                              })
                            }
                          >
                            <AiOutlineFolderOpen />
                          </Button>
                        )}

                        <Button
                          iconOnly
                          aria-label={t("platformHoldings.action.bindResource")}
                          intent="ghost"
                          size="sm"
                          title={t("platformHoldings.action.bindResource")}
                          onPress={() => {
                            setBindingItem(item);
                            setBindResourceId(
                              item.resourceId != null ? String(item.resourceId) : "",
                            );
                            setBindLocalPath(item.localPath ?? "");
                          }}
                        >
                          <AiOutlineLink />
                        </Button>

                        <Button
                          iconOnly
                          aria-label={t(
                            item.isHidden
                              ? "platformHoldings.action.unhide"
                              : "platformHoldings.action.hide",
                          )}
                          intent="ghost"
                          size="sm"
                          title={t(
                            item.isHidden
                              ? "platformHoldings.action.unhide"
                              : "platformHoldings.action.hide",
                          )}
                          onPress={() => void handleToggleHidden(item)}
                        >
                          {item.isHidden ? <AiOutlineEye /> : <AiOutlineEyeInvisible />}
                        </Button>

                        <Button
                          iconOnly
                          aria-label={t("platformHoldings.action.delete")}
                          intent="danger"
                          size="sm"
                          title={t("platformHoldings.action.delete")}
                          onPress={() => setDeletingItem(item)}
                        >
                          <AiOutlineDelete />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex max-w-full justify-start overflow-x-auto py-1 sm:justify-center">
          <Pagination page={page} total={totalPages} onChange={setPage} />
        </div>
      )}

      <Drawer
        description={configPlugin?.id}
        isOpen={Boolean(configPlugin)}
        size="lg"
        title={t("plugins.configDrawer.title", {
          name: configPlugin?.effectiveDisplayName ?? "",
        })}
        onClose={() => setConfigPlugin(null)}
      >
        {configPlugin && (
          <Suspense fallback={null}>
            <PluginSettings plugin={configPlugin} />
          </Suspense>
        )}
      </Drawer>

      <Modal
        confirmIntent="primary"
        confirmLabel={t("common.action.save")}
        isOpen={Boolean(bindingItem)}
        title={t("platformHoldings.bindModal.title", {
          title: bindingItem?.title || bindingItem?.sourceKey || "",
        })}
        onClose={() => setBindingItem(null)}
        onConfirm={async () => {
          if (!bindingItem) return false;
          const parsedResId =
            bindResourceId.trim() === "" ? undefined : Number(bindResourceId.trim());

          if (parsedResId !== undefined && (!Number.isInteger(parsedResId) || parsedResId <= 0)) {
            return false;
          }
          const rsp = await BApi.platformHoldings.bindPlatformHoldingResource(bindingItem.id, {
            resourceId: parsedResId,
            localPath: bindLocalPath.trim() || undefined,
          });

          if (rsp.code) return false;
          toast.success(t("platformHoldings.toast.resourceBound"));
          await loadHoldings();

          return true;
        }}
      >
        <div className="flex flex-col gap-3">
          <Input
            label={t("platformHoldings.bindModal.resourceIdLabel")}
            type="number"
            value={bindResourceId}
            onValueChange={setBindResourceId}
          />
          <Input
            label={t("platformHoldings.bindModal.localPathLabel")}
            value={bindLocalPath}
            onValueChange={setBindLocalPath}
          />
        </div>
      </Modal>

      <Modal
        confirmIntent="primary"
        isOpen={Boolean(confirmActionState)}
        title={t("platformHoldings.confirmAction.title", {
          label: confirmActionState?.action.label ?? "",
        })}
        onClose={() => setConfirmActionState(null)}
        onConfirm={async () => {
          if (!confirmActionState) return false;
          await executeRowAction(confirmActionState.item, confirmActionState.action);

          return true;
        }}
      >
        <p className="text-sm text-default-600">
          {t("platformHoldings.confirmAction.description", {
            title: confirmActionState?.item.title || confirmActionState?.item.sourceKey || "",
            sourceKey: confirmActionState?.item.sourceKey ?? "",
            label: confirmActionState?.action.label ?? "",
          })}
        </p>
      </Modal>

      <Modal
        confirmIntent="danger"
        confirmLabel={t("common.action.delete")}
        isOpen={Boolean(deletingItem)}
        title={t("platformHoldings.deleteModal.title")}
        onClose={() => setDeletingItem(null)}
        onConfirm={async () => {
          if (!deletingItem) return false;
          const rsp = await BApi.platformHoldings.deletePlatformHolding(deletingItem.id);

          if (rsp.code) return false;
          toast.success(t("platformHoldings.toast.deleted"));
          await loadHoldings();

          return true;
        }}
      >
        <p className="text-sm text-default-600">
          {t("platformHoldings.deleteModal.description", {
            title: deletingItem?.title || deletingItem?.sourceKey || "",
          })}
        </p>
      </Modal>
    </div>
  );
}
