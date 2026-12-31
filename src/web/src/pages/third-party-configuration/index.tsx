"use client";

import type { AriaTabListProps } from "@react-aria/tabs";
import type { ReactNode } from "react";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { SelectItem } from "@heroui/react";
import { AiOutlineAppstoreAdd, AiOutlineVideoCamera } from "react-icons/ai";

const SELECTED_TAB_STORAGE_KEY = "thirdPartyConfig.selectedTab";
// HeroUI 2.8 styles isVertical but does not forward it to React Aria, while its
// public props omit orientation. Pass the typed Aria option through for arrow keys.
const verticalTabListProps: Pick<AriaTabListProps<object>, "orientation"> = {
  orientation: "vertical",
};

import { PageHeader } from "@/components/bakaui-next/workspace";
import { Button } from "@/components/bakaui-next/base";
import PluginSchemaForm from "@/components/PluginHost/PluginSchemaForm";
import ThirdPartyIcon from "@/components/ThirdPartyIcon";
import {
  isPluginSlotActiveInDescriptors,
  ProviderSlotKind,
  usePluginsStore,
} from "@/stores/plugins";
import { Select, Tab, Tabs } from "@/components/bakaui";
import BaiduNetdiskConfig from "@/components/ThirdPartyConfig/platforms/BaiduNetdiskConfig";
import CloudSourceConfig from "@/components/ThirdPartyConfig/platforms/CloudSourceConfig";
import {
  AvSourcesConfigPanel,
  BangumiConfigPanel,
  BilibiliConfigPanel,
  CienConfigPanel,
  DLsiteConfigPanel,
  ExHentaiConfigPanel,
  FanboxConfigPanel,
  FantiaConfigPanel,
  PatreonConfigPanel,
  PixivConfigPanel,
  SoulPlusConfigPanel,
  SteamConfigPanel,
  TmdbConfigPanel,
} from "@/components/ThirdPartyConfig";
import { CloudDownloadSources, EnhancerId, ThirdPartyId } from "@/sdk/constants";
import { getEnumKey } from "@/i18n";
import { DownloadMethodStatusChip } from "@/components/CloudDownload/DownloadMethodAvailability";

const THIRD_PARTY_TAB_KEY_TO_ID: Record<string, ThirdPartyId> = {
  ...Object.fromEntries(
    CloudDownloadSources.map((source) => [source.providerId, source.thirdPartyId]),
  ),
  baidu: ThirdPartyId.BaiduNetdisk,
  bilibili: ThirdPartyId.Bilibili,
  exhentai: ThirdPartyId.ExHentai,
  steam: ThirdPartyId.Steam,
  pixiv: ThirdPartyId.Pixiv,
  soulplus: ThirdPartyId.SoulPlus,
  bangumi: ThirdPartyId.Bangumi,
  cien: ThirdPartyId.Cien,
  dlsite: ThirdPartyId.DLsite,
  fanbox: ThirdPartyId.Fanbox,
  fantia: ThirdPartyId.Fantia,
  patreon: ThirdPartyId.Patreon,
  tmdb: ThirdPartyId.Tmdb,
};

// Tabs that don't map to a single ThirdPartyId — render with a local icon instead.
const CUSTOM_TAB_ICONS: Record<string, React.ReactNode> = {
  avSources: <AiOutlineVideoCamera className="text-base" />,
};

function SourceIcon({ sourceKey }: { sourceKey: string }) {
  return (
    <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center">
      {THIRD_PARTY_TAB_KEY_TO_ID[sourceKey] !== undefined ? (
        <ThirdPartyIcon size="sm" thirdPartyId={THIRD_PARTY_TAB_KEY_TO_ID[sourceKey]} />
      ) : (
        (CUSTOM_TAB_ICONS[sourceKey] ?? null)
      )}
    </span>
  );
}

type SourceSetting = {
  key: string;
  label: string;
  secondaryLabel?: string;
  tip?: string;
  requiredSlot?: { kind: number; slotId: number };
  content: ReactNode;
};

const sourceText = ({ label, secondaryLabel }: SourceSetting) =>
  secondaryLabel ? `${label} ${secondaryLabel}` : label;

function SourceName({
  label,
  secondaryLabel,
  providerId,
}: Pick<SourceSetting, "label" | "secondaryLabel"> & { providerId: string }) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span className="max-w-full truncate text-sm leading-5">{label}</span>
      {secondaryLabel && (
        <span className="max-w-full truncate text-xs font-normal leading-4 text-default-500">
          {secondaryLabel}
        </span>
      )}
      <DownloadMethodStatusChip providerId={providerId} />
    </span>
  );
}

function ThirdPartyTabTip({ tipKey }: { tipKey?: string }) {
  const { t } = useTranslation();

  if (!tipKey) return null;
  const text = t<string>(tipKey);

  if (!text || text === tipKey) return null;

  return (
    <div className="bk-page-surface flex items-start gap-2 p-3">
      <span className="text-sm leading-relaxed">{text}</span>
    </div>
  );
}

function PluginsShortcutButton() {
  const { t } = useTranslation();
  const inRouter = useInRouterContext();

  if (!inRouter) {
    return (
      <Button
        intent="secondary"
        size="sm"
        startContent={<AiOutlineAppstoreAdd />}
        onPress={() => {
          if (typeof window !== "undefined") window.location.hash = "#/plugins";
        }}
      >
        {t("menu.plugins")}
      </Button>
    );
  }

  return <RouterPluginsShortcutButton />;
}

function RouterPluginsShortcutButton() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <Button
      intent="secondary"
      size="sm"
      startContent={<AiOutlineAppstoreAdd />}
      onPress={() => navigate("/plugins")}
    >
      {t("menu.plugins")}
    </Button>
  );
}

export default function ThirdPartyConfigurationPage() {
  const { t, i18n } = useTranslation();
  const descriptors = usePluginsStore((s) => s.descriptors);
  const descriptorsLoaded = usePluginsStore((s) => s.descriptorsLoaded);
  const ensureDescriptorsLoaded = usePluginsStore((s) => s.ensureDescriptorsLoaded);

  useEffect(() => {
    const locale = i18n?.language?.startsWith("zh") || i18n?.language === "cn" ? "zh-CN" : "en-US";

    ensureDescriptorsLoaded(locale);
  }, [ensureDescriptorsLoaded, i18n?.language]);

  const [selectedTab, setSelectedTab] = useState<string>(() => {
    if (typeof window === "undefined") return "bilibili";

    try {
      return localStorage.getItem(SELECTED_TAB_STORAGE_KEY) || "bilibili";
    } catch {
      return "bilibili";
    }
  });
  const thirdPartySettings = useMemo<SourceSetting[]>(() => {
    const baseSettings: SourceSetting[] = [
      {
        key: "bilibili",
        label: "Bilibili",
        tip: "thirdPartyConfig.tip.bilibili",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Bilibili },
        content: <BilibiliConfigPanel fields="all" />,
      },
      {
        key: "exhentai",
        label: "ExHentai",
        tip: "thirdPartyConfig.tip.exhentai",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.ExHentai },
        content: <ExHentaiConfigPanel fields="all" />,
      },
      {
        key: "steam",
        label: "Steam",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Steam },
        content: <SteamConfigPanel fields="all" />,
      },
      {
        key: "pixiv",
        label: "Pixiv",
        tip: "thirdPartyConfig.tip.pixiv",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Pixiv },
        content: <PixivConfigPanel fields="all" />,
      },
      {
        key: "soulplus",
        label: "SoulPlus",
        tip: "thirdPartyConfig.tip.soulplus",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.SoulPlus },
        content: <SoulPlusConfigPanel fields="all" />,
      },
      {
        key: "bangumi",
        label: "Bangumi",
        tip: "thirdPartyConfig.tip.bangumi",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Bangumi },
        content: <BangumiConfigPanel fields="all" />,
      },
      {
        key: "cien",
        label: "Cien",
        tip: "thirdPartyConfig.tip.cien",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Cien },
        content: <CienConfigPanel fields="all" />,
      },
      {
        key: "dlsite",
        label: "DLsite",
        tip: "thirdPartyConfig.tip.dlsite",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.DLsite },
        content: <DLsiteConfigPanel fields="all" />,
      },
      {
        key: "fanbox",
        label: "Fanbox",
        tip: "thirdPartyConfig.tip.fanbox",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Fanbox },
        content: <FanboxConfigPanel fields="all" />,
      },
      {
        key: "fantia",
        label: "Fantia",
        tip: "thirdPartyConfig.tip.fantia",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Fantia },
        content: <FantiaConfigPanel fields="all" />,
      },
      {
        key: "patreon",
        label: "Patreon",
        tip: "thirdPartyConfig.tip.patreon",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Patreon },
        content: <PatreonConfigPanel fields="all" />,
      },
      {
        key: "tmdb",
        label: "TMDB",
        tip: "thirdPartyConfig.tip.tmdb",
        requiredSlot: { kind: ProviderSlotKind.ThirdParty, slotId: ThirdPartyId.Tmdb },
        content: <TmdbConfigPanel fields="all" />,
      },
      {
        key: "avSources",
        label: t("avSources.tab.label", "AV Sources"),
        requiredSlot: { kind: ProviderSlotKind.Enhancer, slotId: EnhancerId.Av },
        content: <AvSourcesConfigPanel />,
      },
      {
        key: "baidu",
        label: t(getEnumKey("ThirdPartyId", "BaiduNetdisk")),
        secondaryLabel: "BaiduPCS-Go",
        content: <BaiduNetdiskConfig />,
      },
      ...CloudDownloadSources.filter((source) => source.providerId !== "baidu").map((source) => ({
        key: source.providerId,
        label:
          source.providerId === "oneDrive"
            ? "OneDrive"
            : t(getEnumKey("ThirdPartyId", ThirdPartyId[source.thirdPartyId])),
        secondaryLabel:
          source.providerId === "oneDrive"
            ? "SharePoint"
            : source.providerId === "pikpak"
              ? "PikPak CLI · rclone"
              : source.providerId === "mega"
                ? "MEGAcmd"
                : source.providerId === "terabox"
                  ? "TeraBox CLI"
                  : undefined,
        content: <CloudSourceConfig providerId={source.providerId} />,
      })),
    ];

    const coveredSlotKeys = new Set(
      baseSettings
        .filter((s) => s.requiredSlot != null)
        .map((s) => `${s.requiredSlot!.kind}:${s.requiredSlot!.slotId}`),
    );

    const visibleBase = baseSettings.filter(
      (s) =>
        !s.requiredSlot ||
        isPluginSlotActiveInDescriptors(
          descriptors,
          descriptorsLoaded,
          s.requiredSlot.kind,
          s.requiredSlot.slotId,
        ),
    );

    const dynamicPluginTabs: SourceSetting[] = descriptors
      .filter(
        (d) =>
          !d.isBuiltIn &&
          Boolean(d.configurationSchema?.fields?.length) &&
          !d.slotBindings.some((b) => coveredSlotKeys.has(`${b.kind}:${b.slotId}`)),
      )
      .map((d) => ({
        key: `plugin:${d.id}`,
        label: d.effectiveDisplayName,
        secondaryLabel: d.id,
        content: (
          <div className="bk-page-surface p-4">
            <PluginSchemaForm
              cookieCaptureStartUrl={d.cookieCaptureStartUrl}
              pluginId={d.id}
              schema={d.configurationSchema}
            />
          </div>
        ),
      }));

    return [...visibleBase, ...dynamicPluginTabs];
  }, [descriptors, descriptorsLoaded, t]);
  const activeSetting =
    thirdPartySettings.find((s) => s.key === selectedTab) ?? thirdPartySettings[0];
  const selectSource = (key: string) => {
    if (!thirdPartySettings.some((s) => s.key === key)) return;
    setSelectedTab(key);
    try {
      localStorage.setItem(SELECTED_TAB_STORAGE_KEY, key);
    } catch {
      // The selection still works when browser storage is unavailable.
    }
  };

  return (
    <div className="bk-page flex min-w-0 flex-col gap-4">
      <PageHeader
        actions={<PluginsShortcutButton />}
        icon="settings"
        title={t("menu.thirdParty")}
      />
      <Select
        disallowEmptySelection
        aria-label={t("thirdPartyConfig.navigation.source.label")}
        className="md:hidden"
        classNames={{ trigger: "bk-page-surface h-auto min-h-11 py-2 shadow-none" }}
        label={t("thirdPartyConfig.navigation.source.label")}
        labelPlacement="outside"
        renderValue={() => (
          <div className="flex min-w-0 items-center gap-2.5">
            <SourceIcon sourceKey={activeSetting.key} />
            <SourceName
              label={activeSetting.label}
              providerId={activeSetting.key}
              secondaryLabel={activeSetting.secondaryLabel}
            />
          </div>
        )}
        selectedKeys={[activeSetting.key]}
        onSelectionChange={(keys) => {
          const key = Array.from(keys)[0];

          if (key !== undefined) selectSource(String(key));
        }}
      >
        {thirdPartySettings.map((s) => (
          <SelectItem
            key={s.key}
            description={s.secondaryLabel}
            endContent={<DownloadMethodStatusChip providerId={s.key} />}
            startContent={<SourceIcon sourceKey={s.key} />}
            textValue={sourceText(s)}
          >
            {s.label}
          </SelectItem>
        ))}
      </Select>
      <Tabs
        {...verticalTabListProps}
        disableCursorAnimation
        isVertical
        aria-label={t("thirdPartyConfig.navigation.source.label")}
        classNames={{
          base: "hidden min-h-0 w-44 shrink-0 md:flex",
          tabList:
            "max-h-[calc(100dvh-6rem)] w-full gap-1 overflow-x-hidden overflow-y-auto overscroll-contain rounded-none bg-transparent p-0",
          tab: "h-auto min-h-10 shrink-0 justify-start rounded-lg px-3 py-2 data-[selected=true]:bg-[var(--bk-selected)] data-[hover-unselected=true]:bg-[var(--bk-raised)] data-[hover-unselected=true]:opacity-100",
          tabContent:
            "w-full text-left text-[var(--bk-text)] group-data-[selected=true]:font-semibold group-data-[selected=true]:text-[var(--bk-accent)]",
          tabWrapper: "w-full min-w-0 items-start gap-4",
          panel: "min-w-0 flex-1 px-0 py-0",
        }}
        selectedKey={activeSetting.key}
        variant="light"
        onSelectionChange={(key) => selectSource(String(key))}
      >
        {thirdPartySettings.map((s) => (
          <Tab
            key={s.key}
            aria-label={sourceText(s)}
            textValue={sourceText(s)}
            title={
              <div className="flex w-full items-center gap-2.5">
                <SourceIcon sourceKey={s.key} />
                <SourceName label={s.label} providerId={s.key} secondaryLabel={s.secondaryLabel} />
              </div>
            }
          >
            <div className="min-w-0 space-y-4">
              <ThirdPartyTabTip tipKey={s.tip} />
              {s.content}
            </div>
          </Tab>
        ))}
      </Tabs>
    </div>
  );
}
