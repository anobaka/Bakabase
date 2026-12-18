"use client";

import { useMemo, type FC } from "react";
import { useTranslation } from "react-i18next";
import { Select, SelectItem } from "@heroui/react";

import AccountsPanel, { type AccountField } from "../base/AccountsPanel";
import ConfigurableThirdPartyPanel, {
  type ConfigFieldTab,
} from "../base/ConfigurableThirdPartyPanel";
import MetadataMappingPanel from "../base/MetadataMappingPanel";
import AutoSyncPanel from "../base/AutoSyncPanel";
import ThirdPartyConfigModal from "../base/ThirdPartyConfigModal";

import { menuPopover } from "@/components/bakaui/menuSlots";
import ExternalLink from "@/components/ExternalLink";
import { ResourceSource } from "@/sdk/constants";
import { useSteamOptionsStore } from "@/stores/options";
import { toast } from "@/components/bakaui";

const steamLanguageOptions = [
  { value: "english", label: "English" },
  { value: "schinese", label: "简体中文" },
  { value: "tchinese", label: "繁體中文" },
  { value: "japanese", label: "日本語" },
  { value: "korean", label: "한국어" },
  { value: "french", label: "Français" },
  { value: "german", label: "Deutsch" },
  { value: "spanish", label: "Español" },
  { value: "latam", label: "Español (Latinoamérica)" },
  { value: "italian", label: "Italiano" },
  { value: "portuguese", label: "Português" },
  { value: "brazilian", label: "Português (Brasil)" },
  { value: "russian", label: "Русский" },
  { value: "thai", label: "ไทย" },
  { value: "vietnamese", label: "Tiếng Việt" },
];

export enum SteamConfigField {
  General = "general",
  Accounts = "accounts",
  MetadataSync = "metadataSync",
  AutoSync = "autoSync",
}

export interface SteamConfigPanelProps {
  fields?: SteamConfigField[] | "all";
}

export const SteamConfigPanel: FC<SteamConfigPanelProps> = ({ fields = "all" }) => {
  const { t } = useTranslation();
  const steamOptions = useSteamOptionsStore((s) => s.data);
  const patch = useSteamOptionsStore((s) => s.patch);

  const accountFields: AccountField[] = useMemo(
    () => [
      {
        key: "apiKey",
        label: t("resourceSource.accounts.apiKey"),
        placeholder: t("resourceSource.accounts.apiKeyPlaceholder"),
        type: "password" as const,
        description: (
          <ExternalLink href="https://steamcommunity.com/dev/apikey" size="sm">
            {t("resourceSource.steam.config.getApiKey")}
          </ExternalLink>
        ),
      },
      {
        key: "steamId",
        label: t("resourceSource.accounts.steamId"),
        placeholder: t("resourceSource.accounts.steamIdPlaceholder"),
      },
    ],
    [t],
  );

  const handleSave = async (accounts: any[]) => {
    await patch({ accounts });
    toast.success(t("thirdPartyConfig.success.saved"));
  };

  const tabs: ConfigFieldTab<SteamConfigField>[] = useMemo(() => {
    const allTabs: ConfigFieldTab<SteamConfigField>[] = [
      {
        field: SteamConfigField.General,
        key: "general",
        title: t("resourceSource.config.tab.general"),
        content: (
          <Select
            popoverProps={menuPopover()}
            className="max-w-xs"
            description={t("thirdPartyConfig.steam.language.description")}
            label={t("thirdPartyConfig.steam.language.label")}
            placeholder={t("thirdPartyConfig.steam.language.auto")}
            selectedKeys={steamOptions?.language ? [steamOptions.language] : []}
            onSelectionChange={async (keys) => {
              const selected = Array.from(keys)[0] as string | undefined;

              // Empty string, not null: the patch ignores absent values, so null could never
              // clear the language back to following the app's.
              await patch({ language: selected ?? "" });
              toast.success(t("thirdPartyConfig.success.saved"));
            }}
          >
            {steamLanguageOptions.map((opt) => (
              <SelectItem key={opt.value}>{opt.label}</SelectItem>
            ))}
          </Select>
        ),
      },
      {
        field: SteamConfigField.Accounts,
        key: "accounts",
        title: t("resourceSource.config.tab.accounts"),
        content: (
          <AccountsPanel
            accounts={steamOptions?.accounts || []}
            fields={accountFields}
            onSave={handleSave}
          />
        ),
      },
      {
        field: SteamConfigField.MetadataSync,
        key: "metadata",
        title: t("resourceSource.config.tab.metadataSync"),
        content: <MetadataMappingPanel source={ResourceSource.Steam} />,
      },
      {
        field: SteamConfigField.AutoSync,
        key: "autoSync",
        title: t("thirdPartyConfig.autoSync.tabTitle"),
        content: (
          <AutoSyncPanel
            autoSyncIntervalMinutes={steamOptions?.autoSyncIntervalMinutes}
            // The patch applies only values that are present, so clearing has to be sent as 0
            // rather than null — which the backend already treats as disabled.
            onSave={(v) => patch({ autoSyncIntervalMinutes: v ?? 0 })}
          />
        ),
      },
    ];

    return allTabs;
  }, [steamOptions, accountFields, t, patch]);

  return <ConfigurableThirdPartyPanel fields={fields} tabs={tabs} />;
};

export interface SteamConfigModalProps {
  onDestroyed?: () => void;
  onClose?: () => void;
  isOpen?: boolean;
  fields?: SteamConfigField[] | "all";
}

export const SteamConfigModal: FC<SteamConfigModalProps> = ({
  onDestroyed,
  onClose,
  isOpen,
  fields,
}) => {
  const { t } = useTranslation();
  const handleClose = onClose ?? onDestroyed;

  return (
    <ThirdPartyConfigModal
      isOpen={isOpen}
      title={t("resourceSource.steam.title")}
      onClose={handleClose}
    >
      <SteamConfigPanel fields={fields} />
    </ThirdPartyConfigModal>
  );
};

/** Modal wrapper; same as SteamConfigModal (legacy name). */
const SteamConfig = SteamConfigModal;

export default SteamConfig;
