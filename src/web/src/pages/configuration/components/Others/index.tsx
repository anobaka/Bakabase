"use client";

import type { SettingItem } from "@/pages/configuration/components/SettingsSection";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import toast from "react-hot-toast";
import { AiOutlineDelete, AiOutlineEdit, AiOutlineThunderbolt } from "react-icons/ai";

import BApi from "@/sdk/BApi";
import { stopAnalytics } from "@/services/Analytics";
import { Input, Modal } from "@/components/bakaui";
import { Button, Switch } from "@/components/bakaui-next/base";
import { useBakabaseContext } from "@/components/ContextProvider/BakabaseContextProvider";
import { useNetworkOptionsStore, useAppOptionsStore } from "@/stores/options";
import SettingsSection from "@/pages/configuration/components/SettingsSection";
import ProxyTestModal from "@/pages/configuration/components/Others/ProxyTestModal";
import ProxySelector, { ProxyMode } from "@/components/ProxySelector";
import DownloadToolProxies from "./DownloadToolProxies";
import { DownloadToolProxyTargets } from "@/sdk/constants";

const dialogAppearance = {
  classNames: { base: "bk-root bk-settings-dialog" },
  "data-bk-theme": "app",
  "data-bk-density": "standard",
};

interface OthersProps {
  applyPatches: <T>(
    api: (patches: T) => Promise<{ code?: number }>,
    patches: T,
    success?: (rsp: unknown) => void,
  ) => void;
  query?: string;
  group?: "all" | "network" | "advanced";
}

const Others: React.FC<OthersProps> = ({ applyPatches, query, group = "all" }) => {
  const { t } = useTranslation();
  const { createPortal } = useBakabaseContext();

  const appOptions = useAppOptionsStore((state) => state.data);
  const networkOptions = useNetworkOptionsStore((state) => state.data);
  const [parallelismDraft, setParallelismDraft] = useState<string>(
    appOptions.maxParallelism !== undefined && appOptions.maxParallelism !== null
      ? String(appOptions.maxParallelism)
      : "",
  );

  useEffect(() => {
    setParallelismDraft(
      appOptions.maxParallelism !== undefined && appOptions.maxParallelism !== null
        ? String(appOptions.maxParallelism)
        : "",
    );
  }, [appOptions.maxParallelism]);

  const commitParallelism = () => {
    const trimmed = parallelismDraft.trim();
    const nextValue = trimmed === "" ? undefined : parseInt(trimmed, 10);

    if (nextValue !== undefined && (Number.isNaN(nextValue) || nextValue < 1)) {
      setParallelismDraft(
        appOptions.maxParallelism !== undefined && appOptions.maxParallelism !== null
          ? String(appOptions.maxParallelism)
          : "",
      );

      return;
    }

    const currentValue = appOptions.maxParallelism ?? undefined;

    if (nextValue === currentValue) return;
    applyPatches(BApi.options.patchAppOptions, { maxParallelism: nextValue });
  };

  const selectedCustomProxy =
    networkOptions?.proxy?.mode === ProxyMode.UseCustom
      ? networkOptions.customProxies?.find((c) => c.id === networkOptions.proxy?.customProxyId)
      : undefined;

  type CustomProxy = NonNullable<typeof networkOptions.customProxies>[number];

  /** Add when called with nothing, edit in place when given an existing proxy. */
  const openProxyEditor = (existing?: CustomProxy) => {
    let name = existing?.name ?? "";
    let address = existing?.address ?? "";

    createPortal(Modal, {
      ...dialogAppearance,
      defaultVisible: true,
      size: "lg",
      title: t(
        existing
          ? "configuration.others.proxy.editModal.title"
          : "configuration.others.proxy.addModal.title",
      ),
      children: (
        <div className="flex flex-col gap-3">
          <Input
            defaultValue={name}
            label={t("configuration.others.proxy.name")}
            placeholder={t("configuration.others.proxy.name.placeholder")}
            onValueChange={(v) => (name = v)}
          />
          <Input
            isRequired
            defaultValue={address}
            label={t("configuration.others.proxy.address")}
            placeholder={t("configuration.others.proxy.tip")}
            onValueChange={(v) => (address = v)}
          />
        </div>
      ),
      onOk: async () => {
        if (!address?.length) {
          toast.error(t("common.error.invalidData"));
          throw new Error("Invalid data");
        }

        const trimmedName = name.trim() || undefined;
        const existingProxies = networkOptions.customProxies ?? [];
        const customProxies = existing
          ? existingProxies.map((c) =>
              c.id === existing.id ? { ...c, name: trimmedName, address } : c,
            )
          : [...existingProxies, { name: trimmedName, address }];

        await BApi.options.patchNetworkOptions({ customProxies });
        toast.success(t("common.success.saved"));
      },
    });
  };

  const otherSettings: SettingItem[] = [
    {
      id: "proxy",
      label: t("configuration.others.proxy"),
      tip: t("configuration.others.proxy.tip"),
      keywords: ["network", "socks", "http proxy", "代理", "网络"],
      render: () => {
        return (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <div className="w-full min-w-0 sm:max-w-[300px]">
              <ProxySelector
                customProxies={networkOptions.customProxies}
                value={networkOptions?.proxy}
                onChange={(proxy) => {
                  if (!proxy) return;
                  BApi.options.patchNetworkOptions({ proxy }).then((response) => {
                    if (!response.code) toast.success(t("common.success.saved"));
                  });
                }}
              />
            </div>

            <Button intent="primary" size="sm" onPress={() => openProxyEditor()}>
              {t("common.action.add")}
            </Button>

            {/* Testing is offered for whatever is selected, including "do not use" —
                comparing a proxy against a direct connection is how you tell a broken
                proxy apart from a broken network. */}
            <Button
              size="sm"
              onPress={() =>
                createPortal(ProxyTestModal, {
                  customProxyId: selectedCustomProxy?.id,
                  useSystemProxy: networkOptions?.proxy?.mode === ProxyMode.UseSystem,
                  proxyLabel: selectedCustomProxy
                    ? (selectedCustomProxy.name ?? selectedCustomProxy.address!)
                    : networkOptions?.proxy?.mode === ProxyMode.UseSystem
                      ? t("configuration.others.proxy.useSystem")
                      : t("configuration.others.proxy.test.directConnection"),
                  initialPresetIds: networkOptions.selectedPresetTestSiteIds ?? undefined,
                  initialCustomSites: networkOptions.customTestSites ?? undefined,
                  onSelectionPersist: (presetSiteIds, customTestSites) => {
                    BApi.options.patchNetworkOptions({
                      selectedPresetTestSiteIds: presetSiteIds,
                      customTestSites,
                    });
                  },
                })
              }
            >
              <AiOutlineThunderbolt className="text-base" />
              {t("configuration.others.proxy.test")}
            </Button>

            {selectedCustomProxy && (
              <>
                <Button
                  iconOnly
                  aria-label={t("common.action.edit")}
                  intent="ghost"
                  size="sm"
                  onPress={() => openProxyEditor(selectedCustomProxy)}
                >
                  <AiOutlineEdit className="text-lg" />
                </Button>
                <Button
                  iconOnly
                  aria-label={t("common.action.delete")}
                  intent="danger"
                  size="sm"
                  onPress={() => {
                    const proxyLabel =
                      selectedCustomProxy.name || selectedCustomProxy.address || "";
                    const toolOverrides = networkOptions.downloadToolProxies ?? {};
                    const affectedToolNames = Object.entries(toolOverrides)
                      .filter(
                        ([, proxy]) =>
                          proxy?.mode === ProxyMode.UseCustom &&
                          proxy.customProxyId === selectedCustomProxy.id,
                      )
                      .map(
                        ([key]) =>
                          DownloadToolProxyTargets.find((target) => target.key === key)?.name ??
                          key,
                      );

                    createPortal(Modal, {
                      ...dialogAppearance,
                      defaultVisible: true,
                      useNextActions: true,
                      title: t("configuration.others.proxy.deleteModal.title", {
                        name: proxyLabel,
                      }),
                      children: (
                        <div className="flex flex-col gap-2 text-sm text-default-600">
                          <p>
                            {t("configuration.others.proxy.deleteModal.description", {
                              name: proxyLabel,
                            })}
                          </p>
                          {affectedToolNames.length > 0 && (
                            <div className="rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning-700 dark:text-warning">
                              {t("configuration.others.proxy.deleteModal.affectedTools", {
                                tools: affectedToolNames.join("、"),
                              })}
                            </div>
                          )}
                        </div>
                      ),
                      footer: {
                        actions: ["ok", "cancel"],
                        okProps: {
                          color: "danger",
                          children: t("common.action.delete"),
                        },
                      },
                      onOk: async () => {
                        const remaining = (networkOptions.customProxies ?? []).filter(
                          (c) => c.id !== selectedCustomProxy.id,
                        );
                        const downloadToolProxies = Object.fromEntries(
                          Object.entries(toolOverrides).filter(
                            ([, proxy]) =>
                              proxy?.mode !== ProxyMode.UseCustom ||
                              proxy.customProxyId !== selectedCustomProxy.id,
                          ),
                        );

                        await BApi.options.patchNetworkOptions({
                          customProxies: remaining,
                          proxy: { mode: ProxyMode.DoNotUse, customProxyId: undefined },
                          ...(Object.keys(downloadToolProxies).length !==
                          Object.keys(toolOverrides).length
                            ? { downloadToolProxies }
                            : {}),
                        });
                        toast.success(t("common.success.saved"));
                      },
                    });
                  }}
                >
                  <AiOutlineDelete className="text-lg" />
                </Button>
              </>
            )}
          </div>
        );
      },
    },
    {
      id: "downloadToolProxies",
      label: t("configuration.downloadTools.proxy.label"),
      tip: t("configuration.downloadTools.proxy.description"),
      keywords: [
        "download tools",
        "proxy",
        "下载工具",
        "代理",
        ...DownloadToolProxyTargets.map((target) => target.name),
      ],
      render: () => <DownloadToolProxies />,
    },
    {
      id: "enableTracking",
      label: t("configuration.others.enableTracking"),
      tip: t("configuration.others.enableTracking.tip"),
      keywords: ["telemetry", "analytics", "privacy", "统计", "隐私"],
      render: () => {
        return (
          <Switch
            aria-label={t("configuration.others.enableTracking")}
            isSelected={appOptions.enableAnonymousDataTracking}
            onValueChange={(checked) => {
              if (!checked) stopAnalytics();
              applyPatches(BApi.options.patchAppOptions, { enableAnonymousDataTracking: checked });
            }}
          />
        );
      },
    },
    {
      id: "maxParallelism",
      label: t("configuration.others.maxParallelism"),
      tip: t("configuration.others.maxParallelism.tip"),
      keywords: ["concurrency", "threads", "performance", "并发", "性能"],
      render: () => {
        return (
          <Input
            aria-label={t("configuration.others.maxParallelism")}
            className="w-24"
            min={1}
            placeholder={String(appOptions.effectiveMaxParallelism)}
            size="sm"
            type="number"
            value={parallelismDraft}
            onBlur={commitParallelism}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitParallelism();
              }
            }}
            onValueChange={setParallelismDraft}
          />
        );
      },
    },
  ];

  return (
    <>
      <SettingsSection
        items={otherSettings.filter(
          (item) =>
            group === "all" ||
            (group === "network"
              ? item.id === "proxy" || item.id === "downloadToolProxies"
              : item.id !== "proxy" && item.id !== "downloadToolProxies"),
        )}
        keywords={
          group === "network"
            ? ["network", "proxy", "代理", "网络"]
            : group === "advanced"
              ? ["advanced", "高级"]
              : ["misc", "miscellaneous", "其他"]
        }
        query={query}
        title={t(
          group === "network"
            ? "configuration.others.networkTitle"
            : group === "advanced"
              ? "configuration.others.advancedTitle"
              : "configuration.others.title",
        )}
      />
    </>
  );
};

Others.displayName = "Others";

export default Others;
