"use client";

import type { ChangeEvent } from "react";
import type {
  PluginFeedIndex,
  PluginFeedSource,
  PluginStatusSummary,
  PluginUiDescriptor,
  ProviderSlotEntry,
} from "@/stores/plugins";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import {
  AiOutlineCloudDownload,
  AiOutlineDelete,
  AiOutlinePlus,
  AiOutlineReload,
  AiOutlineSafetyCertificate,
  AiOutlineSearch,
  AiOutlineSetting,
  AiOutlineUpload,
} from "react-icons/ai";

import {
  Button,
  Checkbox,
  Chip,
  Drawer,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  Switch,
} from "@/components/bakaui-next";
import InstanceValueScopesPanel from "@/components/PluginHost/InstanceValueScopesPanel";
import PluginSchemaForm from "@/components/PluginHost/PluginSchemaForm";
import BApi from "@/sdk/BApi";
import {
  PluginCapabilityFlags,
  PluginLoadState,
  PluginRuntimeKind,
  ProviderSlotKind,
  usePluginsStore,
} from "@/stores/plugins";

type PluginsTab = "installed" | "feeds" | "scopes";
type PluginFilter = "all" | "active" | "builtIn" | "external" | "failed";

const CAPABILITY_LABELS: readonly { flag: number; key: string }[] = [
  { flag: PluginCapabilityFlags.AuthHttp, key: "plugins.capability.authHttp" },
  { flag: PluginCapabilityFlags.Enhancer, key: "plugins.capability.enhancer" },
  { flag: PluginCapabilityFlags.PlatformHoldings, key: "plugins.capability.platformHoldings" },
  { flag: PluginCapabilityFlags.Downloader, key: "plugins.capability.downloader" },
  { flag: PluginCapabilityFlags.Subscription, key: "plugins.capability.subscription" },
  { flag: PluginCapabilityFlags.PostParser, key: "plugins.capability.postParser" },
  { flag: PluginCapabilityFlags.Userscript, key: "plugins.capability.userscript" },
  { flag: PluginCapabilityFlags.Actions, key: "plugins.capability.actions" },
  { flag: PluginCapabilityFlags.IdentityLookup, key: "plugins.capability.identityLookup" },
  { flag: PluginCapabilityFlags.Workflow, key: "plugins.capability.workflow" },
];

const SLOT_KIND_NAME: Record<number, string> = {
  [ProviderSlotKind.PropertyValueScope]: "Scope",
  [ProviderSlotKind.Enhancer]: "Enhancer",
  [ProviderSlotKind.ResourceSource]: "Source",
  [ProviderSlotKind.ThirdParty]: "ThirdParty",
};

function stateMeta(state: number): {
  key: string;
  tone: "success" | "neutral" | "danger" | "accent" | "warning";
} {
  switch (state) {
    case PluginLoadState.Loaded:
      return { key: "plugins.state.loaded", tone: "success" };
    case PluginLoadState.Disabled:
      return { key: "plugins.state.disabled", tone: "neutral" };
    case PluginLoadState.Failed:
      return { key: "plugins.state.failed", tone: "danger" };
    case PluginLoadState.StagedForInstall:
      return { key: "plugins.state.stagedInstall", tone: "accent" };
    case PluginLoadState.StagedForUninstall:
      return { key: "plugins.state.stagedUninstall", tone: "warning" };
    default:
      return { key: "plugins.state.disabled", tone: "neutral" };
  }
}

export default function PluginsPage() {
  const { t, i18n } = useTranslation();
  const locale = i18n?.language?.startsWith("zh") || i18n?.language === "cn" ? "zh-CN" : "en-US";
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const descriptors = usePluginsStore((s) => s.descriptors);
  const refreshDescriptors = usePluginsStore((s) => s.refreshDescriptors);
  const refreshValueScopes = usePluginsStore((s) => s.refreshValueScopes);

  const [activeTab, setActiveTab] = useState<PluginsTab>("installed");
  const [plugins, setPlugins] = useState<PluginStatusSummary[]>([]);
  const [allSlots, setAllSlots] = useState<ProviderSlotEntry[]>([]);
  const [feeds, setFeeds] = useState<PluginFeedSource[]>([]);
  const [catalogs, setCatalogs] = useState<Record<string, PluginFeedIndex>>({});
  const [loadingCatalogId, setLoadingCatalogId] = useState<string | null>(null);
  const [installingKey, setInstallingKey] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [filter, setFilter] = useState<PluginFilter>("all");

  const [configTarget, setConfigTarget] = useState<PluginUiDescriptor | null>(null);
  const [uninstallTarget, setUninstallTarget] = useState<PluginStatusSummary | null>(null);
  const [deletePluginData, setDeletePluginData] = useState(false);

  const [feedUrl, setFeedUrl] = useState("");
  const [feedName, setFeedName] = useState("");
  const [addingFeed, setAddingFeed] = useState(false);
  const [rebindSelection, setRebindSelection] = useState<Record<string, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [pluginsRsp, slotsRsp, feedsRsp] = await Promise.all([
        BApi.plugins.getAllPlugins({ locale }),
        BApi.plugins.getProviderSlots(),
        BApi.plugins.getPluginFeeds(),
        refreshDescriptors(locale),
        refreshValueScopes(),
      ]);

      if (!pluginsRsp.code) setPlugins(pluginsRsp.data ?? []);
      if (!slotsRsp.code) setAllSlots(slotsRsp.data ?? []);
      if (!feedsRsp.code) setFeeds(feedsRsp.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [locale, refreshDescriptors, refreshValueScopes]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const descriptorById = useMemo(() => new Map(descriptors.map((d) => [d.id, d])), [descriptors]);

  const anyPendingRestart = useMemo(() => plugins.some((p) => p.pendingRestart), [plugins]);

  const filteredPlugins = useMemo(() => {
    const q = keyword.trim().toLowerCase();

    return plugins.filter((p) => {
      if (filter === "active" && (p.state !== PluginLoadState.Loaded || !p.enabled)) return false;
      if (filter === "builtIn" && !p.isBuiltIn) return false;
      if (filter === "external" && p.isBuiltIn) return false;
      if (filter === "failed" && p.state !== PluginLoadState.Failed) return false;

      if (!q) return true;

      return (
        p.effectiveDisplayName.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.publisher.toLowerCase().includes(q) ||
        (p.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [filter, keyword, plugins]);

  const unboundLegacySlots = useMemo(
    () => allSlots.filter((s) => s.isUnboundLegacy && s.isLegacySlot),
    [allSlots],
  );

  const handleUploadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];

    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const rsp = await BApi.plugins.uploadPluginPackage({ file });

      if (!rsp.code && rsp.data) {
        toast.success(
          t("plugins.toast.packageStaged", {
            name: rsp.data.effectiveDisplayName || rsp.data.id,
          }),
        );
        await loadAll();
      }
    } finally {
      setUploading(false);
    }
  };

  const handleTogglePlugin = async (plugin: PluginStatusSummary, enabled: boolean) => {
    const rsp = await BApi.plugins.setPluginEnabled(plugin.id, { enabled });

    if (!rsp.code) {
      toast.success(t("plugins.toast.enabledChanged"));
      await loadAll();
    }
  };

  const handleAddFeed = async () => {
    const url = feedUrl.trim();

    if (!url) return;
    setAddingFeed(true);
    try {
      const rsp = await BApi.plugins.addPluginFeed({
        url,
        name: feedName.trim() || undefined,
      });

      if (!rsp.code && rsp.data) {
        setFeedUrl("");
        setFeedName("");
        toast.success(t("plugins.feeds.toastAdded"));
        await loadAll();
      }
    } finally {
      setAddingFeed(false);
    }
  };

  const handleRemoveFeed = async (feedId: string) => {
    const rsp = await BApi.plugins.removePluginFeed(feedId);

    if (!rsp.code) {
      toast.success(t("plugins.feeds.toastRemoved"));
      setCatalogs((prev) => {
        const copy = { ...prev };

        delete copy[feedId];

        return copy;
      });
      await loadAll();
    }
  };

  const handleBrowseCatalog = async (feedId: string) => {
    setLoadingCatalogId(feedId);
    try {
      const rsp = await BApi.plugins.getPluginFeedCatalog(feedId);

      if (!rsp.code && rsp.data) {
        setCatalogs((prev) => ({ ...prev, [feedId]: rsp.data! }));
      }
    } finally {
      setLoadingCatalogId(null);
    }
  };

  const handleInstallFromFeed = async (feedId: string, pluginId: string, name: string) => {
    const key = `${feedId}:${pluginId}`;

    setInstallingKey(key);
    try {
      const rsp = await BApi.plugins.installPluginFromFeed({ feedId, pluginId });

      if (!rsp.code) {
        toast.success(t("plugins.feeds.toastInstalled", { name }));
        await loadAll();
      }
    } finally {
      setInstallingKey(null);
    }
  };

  const handleRebindSlot = async (slot: ProviderSlotEntry) => {
    const rowKey = `${slot.kind}:${slot.slotId}`;
    const targetPluginId = rebindSelection[rowKey];

    if (!targetPluginId) return;
    const rsp = await BApi.plugins.rebindLegacyProviderSlot({
      kind: slot.kind,
      legacySlotId: slot.slotId,
      targetPluginId,
    });

    if (!rsp.code) {
      toast.success(
        t("plugins.rebind.toastSuccess", {
          slotId: slot.slotId,
          pluginId: targetPluginId,
        }),
      );
      await loadAll();
    }
  };

  return (
    <div className="bk-page flex max-w-[1600px] min-w-0 flex-col gap-4">
      <input
        ref={fileInputRef}
        accept=".bkp,.zip"
        className="hidden"
        data-testid="plugin-package-input"
        type="file"
        onChange={(e) => void handleUploadFile(e)}
      />

      <PageHeader
        actions={
          <>
            <Button
              intent="secondary"
              isLoading={loading}
              size="sm"
              startContent={<AiOutlineReload />}
              onPress={() => void loadAll()}
            >
              {t("plugins.action.refresh")}
            </Button>
            <Button
              intent="primary"
              isLoading={uploading}
              size="sm"
              startContent={<AiOutlineUpload />}
              onPress={() => fileInputRef.current?.click()}
            >
              {t(uploading ? "plugins.action.uploading" : "plugins.action.uploadPackage")}
            </Button>
          </>
        }
        description={t("plugins.page.description")}
        icon="tools"
        title={t("plugins.page.title")}
      />

      {anyPendingRestart && (
        <div className="bk-page-surface border-l-4 border-warning px-4 py-3 text-sm" role="status">
          {t("plugins.page.pendingRestartBanner")}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<PluginsTab>
          label={t("plugins.page.title")}
          options={[
            {
              value: "installed",
              label: `${t("plugins.tab.installed")} (${plugins.length})`,
            },
            {
              value: "feeds",
              label: `${t("plugins.tab.feeds")} (${feeds.length})`,
            },
            {
              value: "scopes",
              label: t("plugins.tab.scopes"),
            },
          ]}
          value={activeTab}
          onValueChange={setActiveTab}
        />
      </div>

      {activeTab === "installed" && (
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              isClearable
              aria-label={t("plugins.filter.searchPlaceholder")}
              className="min-w-0 max-w-md flex-1 basis-56"
              placeholder={t("plugins.filter.searchPlaceholder")}
              startContent={<AiOutlineSearch aria-hidden />}
              value={keyword}
              onValueChange={setKeyword}
            />
            <SegmentedControl<PluginFilter>
              label={t("plugins.filter.searchPlaceholder")}
              options={[
                { value: "all", label: t("plugins.filter.all") },
                { value: "active", label: t("plugins.filter.active") },
                { value: "builtIn", label: t("plugins.filter.builtIn") },
                { value: "external", label: t("plugins.filter.external") },
                { value: "failed", label: t("plugins.filter.failed") },
              ]}
              value={filter}
              onValueChange={setFilter}
            />
          </div>

          {filteredPlugins.length === 0 ? (
            <div className="bk-page-surface flex flex-col items-center justify-center gap-2 p-10 text-center">
              <p className="text-sm text-default-500">
                {t(plugins.length === 0 ? "plugins.empty.noPlugins" : "plugins.empty.noMatches")}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {filteredPlugins.map((plugin) => {
                const descriptor = descriptorById.get(plugin.id);
                const hasConfig = Boolean(descriptor?.configurationSchema?.fields?.length);
                const status = stateMeta(plugin.state);
                const activeCaps = CAPABILITY_LABELS.filter(
                  (c) => (plugin.capabilities & c.flag) === c.flag,
                );

                return (
                  <article
                    key={plugin.id}
                    className="bk-page-surface flex min-w-0 flex-col justify-between gap-3 p-4"
                    data-testid={`plugin-card-${plugin.id}`}
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {plugin.hasIcon && (
                            <img
                              alt=""
                              className="h-7 w-7 shrink-0 rounded object-contain"
                              src={`/plugins/${encodeURIComponent(plugin.id)}/icon`}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h2 className="truncate text-base font-semibold">
                                {plugin.effectiveDisplayName}
                              </h2>
                              <span className="font-mono text-xs text-default-400">
                                v{plugin.version}
                              </span>
                            </div>
                            <div className="font-mono text-xs text-default-500">
                              {plugin.id} ·{" "}
                              {t("plugins.card.publisher", { publisher: plugin.publisher })}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {hasConfig && descriptor && (
                            <Button
                              intent="secondary"
                              size="sm"
                              startContent={<AiOutlineSetting />}
                              onPress={() => setConfigTarget(descriptor)}
                            >
                              {t("plugins.action.configure")}
                            </Button>
                          )}
                          {!plugin.isBuiltIn && (
                            <Button
                              intent="danger"
                              size="sm"
                              startContent={<AiOutlineDelete />}
                              onPress={() => {
                                setDeletePluginData(false);
                                setUninstallTarget(plugin);
                              }}
                            >
                              {t("plugins.action.uninstall")}
                            </Button>
                          )}
                          <Switch
                            aria-label={plugin.effectiveDisplayName}
                            isDisabled={plugin.state === PluginLoadState.StagedForUninstall}
                            isSelected={plugin.enabled}
                            onValueChange={(checked) => void handleTogglePlugin(plugin, checked)}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Chip tone={status.tone}>{t(status.key)}</Chip>
                        <Chip tone={plugin.isBuiltIn ? "violet" : "neutral"}>
                          {t(plugin.isBuiltIn ? "plugins.card.builtIn" : "plugins.card.external")}
                        </Chip>
                        <Chip tone="neutral">
                          {t(
                            plugin.runtimeKind === PluginRuntimeKind.JavaScriptRule
                              ? "plugins.runtime.jsRule"
                              : "plugins.runtime.dotNet",
                          )}
                        </Chip>
                        {plugin.stagedVersion && (
                          <Chip tone="accent">
                            {t("plugins.card.stagedVersion", { version: plugin.stagedVersion })}
                          </Chip>
                        )}
                        {plugin.pendingRestart && (
                          <Chip tone="warning">{t("plugins.card.pendingRestart")}</Chip>
                        )}
                        {plugin.hasPinnedPublicKey && (
                          <Chip tone="success">
                            <span className="inline-flex items-center gap-1">
                              <AiOutlineSafetyCertificate aria-hidden />
                              {t("plugins.card.pinnedKey")}
                            </span>
                          </Chip>
                        )}
                      </div>

                      {plugin.description && (
                        <p className="text-xs leading-relaxed text-default-500">
                          {plugin.description}
                        </p>
                      )}

                      {plugin.errorMessage && (
                        <div
                          className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
                          role="alert"
                        >
                          {plugin.errorMessage}
                        </div>
                      )}

                      {activeCaps.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {activeCaps.map((cap) => (
                            <Chip key={cap.flag} tone="neutral">
                              {t(cap.key)}
                            </Chip>
                          ))}
                        </div>
                      )}

                      {plugin.slotBindings.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-default-400">
                          <span>{t("plugins.card.slotsLabel")}:</span>
                          {plugin.slotBindings.map((b) => (
                            <span
                              key={`${b.kind}:${b.slotId}`}
                              className="rounded bg-default-100 px-1.5 py-0.5 font-mono"
                            >
                              {SLOT_KIND_NAME[b.kind] ?? b.kind} #{b.slotId}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "feeds" && (
        <div className="flex min-w-0 flex-col gap-4">
          <div className="bk-page-surface flex flex-col gap-3 p-4">
            <div>
              <h2 className="text-sm font-semibold">{t("plugins.feeds.title")}</h2>
              <p className="mt-1 text-xs leading-relaxed text-default-500">
                {t("plugins.feeds.description")}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
              <Input
                label={t("plugins.feeds.urlLabel")}
                placeholder={t("plugins.feeds.urlPlaceholder")}
                type="url"
                value={feedUrl}
                onValueChange={setFeedUrl}
              />
              <Input
                label={t("plugins.feeds.nameLabel")}
                placeholder={t("plugins.feeds.namePlaceholder")}
                value={feedName}
                onValueChange={setFeedName}
              />
              <Button
                intent="primary"
                isDisabled={!feedUrl.trim()}
                isLoading={addingFeed}
                size="sm"
                startContent={<AiOutlinePlus />}
                onPress={() => void handleAddFeed()}
              >
                {t("plugins.feeds.addAction")}
              </Button>
            </div>
          </div>

          {feeds.length === 0 ? (
            <div className="bk-page-surface p-8 text-center text-sm text-default-500">
              {t("plugins.feeds.empty")}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {feeds.map((feed) => {
                const catalog = catalogs[feed.id];

                return (
                  <div key={feed.id} className="bk-page-surface flex flex-col gap-3 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{feed.name || feed.url}</div>
                        <div className="truncate font-mono text-xs text-default-400">
                          {feed.url}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          intent="secondary"
                          isLoading={loadingCatalogId === feed.id}
                          size="sm"
                          startContent={<AiOutlineReload />}
                          onPress={() => void handleBrowseCatalog(feed.id)}
                        >
                          {t("plugins.feeds.browseAction")}
                        </Button>
                        <Button
                          intent="danger"
                          size="sm"
                          startContent={<AiOutlineDelete />}
                          onPress={() => void handleRemoveFeed(feed.id)}
                        >
                          {t("plugins.feeds.removeAction")}
                        </Button>
                      </div>
                    </div>

                    {catalog && (
                      <div className="border-t border-default-100 pt-3">
                        {catalog.packages.length === 0 ? (
                          <p className="text-xs text-default-500">
                            {t("plugins.feeds.catalogEmpty")}
                          </p>
                        ) : (
                          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                            {catalog.packages.map((pkg) => {
                              const installed = plugins.find((p) => p.id === pkg.id);
                              const isSameVersion = installed?.version === pkg.version;
                              const key = `${feed.id}:${pkg.id}`;

                              return (
                                <div
                                  key={pkg.id}
                                  className="flex items-start justify-between gap-3 rounded-lg border border-default-200 p-3"
                                >
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-sm font-medium">{pkg.name}</span>
                                      <span className="font-mono text-xs text-default-400">
                                        v{pkg.version}
                                      </span>
                                    </div>
                                    <div className="font-mono text-xs text-default-500">
                                      {pkg.id}
                                    </div>
                                    {pkg.description && (
                                      <p className="mt-1 text-xs text-default-500">
                                        {pkg.description}
                                      </p>
                                    )}
                                  </div>
                                  {isSameVersion ? (
                                    <Chip tone="success">
                                      {t("plugins.feeds.installedBadge", {
                                        version: installed.version,
                                      })}
                                    </Chip>
                                  ) : (
                                    <Button
                                      intent="primary"
                                      isLoading={installingKey === key}
                                      size="sm"
                                      startContent={<AiOutlineCloudDownload />}
                                      onPress={() =>
                                        void handleInstallFromFeed(feed.id, pkg.id, pkg.name)
                                      }
                                    >
                                      {t("plugins.feeds.installAction", { version: pkg.version })}
                                    </Button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === "scopes" && (
        <div className="flex min-w-0 flex-col gap-4">
          <InstanceValueScopesPanel onChanged={() => void loadAll()} />

          <div className="bk-page-surface flex flex-col gap-3 p-4">
            <div>
              <h3 className="text-sm font-semibold">{t("plugins.rebind.title")}</h3>
              <p className="mt-1 text-xs leading-relaxed text-default-500">
                {t("plugins.rebind.description")}
              </p>
            </div>

            {unboundLegacySlots.length === 0 ? (
              <p className="text-xs text-default-400">{t("plugins.rebind.empty")}</p>
            ) : (
              <div className="divide-y divide-default-100">
                {unboundLegacySlots.map((slot) => {
                  const rowKey = `${slot.kind}:${slot.slotId}`;

                  return (
                    <div
                      key={rowKey}
                      className="flex flex-wrap items-end justify-between gap-3 py-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium">
                          {SLOT_KIND_NAME[slot.kind] ?? slot.kind} #{slot.slotId} ·{" "}
                          {slot.effectiveDisplayName || slot.displayName}
                        </div>
                        {slot.pluginId && (
                          <div className="font-mono text-xs text-default-400">{slot.pluginId}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="w-64">
                          <Select
                            label={t("plugins.rebind.targetLabel")}
                            options={plugins.map((p) => ({
                              value: p.id,
                              label: `${p.effectiveDisplayName} (${p.id})`,
                            }))}
                            value={rebindSelection[rowKey] ?? ""}
                            onValueChange={(val) =>
                              setRebindSelection((prev) => ({ ...prev, [rowKey]: val }))
                            }
                          />
                        </div>
                        <Button
                          intent="primary"
                          isDisabled={!rebindSelection[rowKey]}
                          size="sm"
                          onPress={() => void handleRebindSlot(slot)}
                        >
                          {t("plugins.rebind.action")}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      <Drawer
        description={configTarget?.id}
        isOpen={Boolean(configTarget)}
        size="lg"
        title={t("plugins.configDrawer.title", {
          name: configTarget?.effectiveDisplayName ?? "",
        })}
        onClose={() => setConfigTarget(null)}
      >
        {configTarget && (
          <PluginSchemaForm
            cookieCaptureStartUrl={configTarget.cookieCaptureStartUrl}
            pluginId={configTarget.id}
            schema={configTarget.configurationSchema}
          />
        )}
      </Drawer>

      <Modal
        confirmIntent="danger"
        confirmLabel={t("plugins.action.uninstall")}
        isOpen={Boolean(uninstallTarget)}
        title={t("plugins.uninstall.title", {
          name: uninstallTarget?.effectiveDisplayName ?? "",
        })}
        onClose={() => setUninstallTarget(null)}
        onConfirm={async () => {
          if (!uninstallTarget) return false;
          const rsp = await BApi.plugins.uninstallPlugin(uninstallTarget.id, {
            deleteData: deletePluginData,
          });

          if (rsp.code) return false;
          toast.success(t("plugins.toast.uninstallStaged"));
          await loadAll();

          return true;
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-default-600">{t("plugins.uninstall.description")}</p>
          <Checkbox isSelected={deletePluginData} onValueChange={setDeletePluginData}>
            <span className="text-xs">
              {t("plugins.uninstall.deleteData", { id: uninstallTarget?.id ?? "" })}
            </span>
          </Checkbox>
        </div>
      </Modal>
    </div>
  );
}
